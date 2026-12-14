import { coerceCellInput, parseTsvToMatrix, resolveSelectionBounds } from './clipboard';
import { computeColumnSummary, recalculateGridRows, toNumeric } from './formula';
import { GridCommandSchema } from './schema';
import type {
  EditableGridState,
  GridAiRowDiff,
  GridAiSnapshot,
  GridCellCoord,
  GridColumnDef,
  GridCommand,
  GridHistorySnapshot,
  GridRowData,
} from './types';

const MAX_HISTORY_FRAMES = 50;

function cloneRow(row: GridRowData): GridRowData {
  return {
    ...row,
    values: { ...row.values },
    ...(row.formulas ? { formulas: { ...row.formulas } } : {}),
    ...(row.meta ? { meta: { ...row.meta } } : {}),
  };
}

function cloneColumns(columns: readonly GridColumnDef[]): GridColumnDef[] {
  return columns.map((c) => ({
    ...c,
    ...(c.options ? { options: [...c.options] } : {}),
  }));
}

function cloneAiDiffs(aiDiffs: Record<string, GridAiRowDiff>): Record<string, GridAiRowDiff> {
  const out: Record<string, GridAiRowDiff> = {};
  for (const [k, diff] of Object.entries(aiDiffs)) {
    out[k] = {
      ...diff,
      ...(diff.previousRow ? { previousRow: cloneRow(diff.previousRow) } : {}),
      ...(diff.cellDiffs ? { cellDiffs: { ...diff.cellDiffs } } : {}),
    };
  }
  return out;
}

function captureSnapshot(state: EditableGridState): GridHistorySnapshot {
  return {
    columns: cloneColumns(state.columns),
    rows: state.rows.map(cloneRow),
    dirtyRowIds: [...state.dirtyRowIds],
    deletedRowIds: [...state.deletedRowIds],
    aiDiffs: cloneAiDiffs(state.aiDiffs),
  };
}

export function getPendingDeletedRowIds(
  aiDiffs: Record<string, GridAiRowDiff>
): Set<string> {
  const deleted = new Set<string>();
  for (const diff of Object.values(aiDiffs)) {
    if (diff.status === 'deleted') {
      deleted.add(diff.rowId);
    }
  }
  return deleted;
}

export interface CreateGridStateInit {
  columns: readonly GridColumnDef[];
  rows?: readonly GridRowData[];
  collapsedGroupIds?: readonly string[];
}

export function createGridState(init: CreateGridStateInit): EditableGridState {
  const columns = cloneColumns(init.columns);
  const rawRows = (init.rows ?? []).map((r) => {
    const formulas: Record<string, string> = { ...(r.formulas ?? {}) };
    const values: Record<string, unknown> = { ...r.values };
    for (const col of columns) {
      const val = values[col.key];
      if (typeof val === 'string' && val.trim().startsWith('=')) {
        formulas[col.key] = val.trim();
      }
    }
    return {
      ...r,
      values,
      ...(Object.keys(formulas).length > 0 ? { formulas } : {}),
    };
  });

  const rows = recalculateGridRows(rawRows, columns);

  return {
    columns,
    rows,
    selection:
      rows.length > 0 && columns.length > 0
        ? {
            anchor: { rowId: rows[0].id, colKey: columns[0].key },
            focus: { rowId: rows[0].id, colKey: columns[0].key },
          }
        : null,
    collapsedGroupIds: [...(init.collapsedGroupIds ?? [])],
    dirtyRowIds: [],
    deletedRowIds: [],
    aiDiffs: {},
    history: {
      past: [],
      future: [],
    },
  };
}

export interface ApplyGridCommandsOptions {
  /**
   * Origin of the command batch. When `'ai'`, the entire batch executes as a single atomic
   * undo frame and records cell/row visual diffs (`added`, `modified`, `deleted`) for review.
   */
  source?: 'user' | 'ai';
}

function collectDescendantIds(rows: readonly GridRowData[], rootIds: ReadonlySet<string>): Set<string> {
  const all = new Set<string>(rootIds);
  let added = true;
  while (added) {
    added = false;
    for (const row of rows) {
      if (row.parentId && all.has(row.parentId) && !all.has(row.id)) {
        all.add(row.id);
        added = true;
      }
    }
  }
  return all;
}

export function applyGridCommands(
  state: EditableGridState,
  rawCommands: GridCommand | readonly GridCommand[],
  options?: ApplyGridCommandsOptions
): EditableGridState {
  const commandList = Array.isArray(rawCommands) ? rawCommands : [rawCommands as GridCommand];
  if (commandList.length === 0) return state;

  const parsedCommands = commandList.map((cmd) => GridCommandSchema.parse(cmd));
  const isAi = options?.source === 'ai';

  // Handle single undo / redo directly
  if (parsedCommands.length === 1 && parsedCommands[0].type === 'undo') {
    const past = state.history.past;
    if (past.length === 0) return state;
    const prev = past[past.length - 1];
    const currentSnap = captureSnapshot(state);
    return {
      ...state,
      columns: prev.columns,
      rows: prev.rows,
      dirtyRowIds: prev.dirtyRowIds,
      deletedRowIds: prev.deletedRowIds,
      aiDiffs: prev.aiDiffs,
      history: {
        past: past.slice(0, -1),
        future: [currentSnap, ...state.history.future].slice(0, MAX_HISTORY_FRAMES),
      },
    };
  }

  if (parsedCommands.length === 1 && parsedCommands[0].type === 'redo') {
    const future = state.history.future;
    if (future.length === 0) return state;
    const [nextSnap, ...restFuture] = future;
    const currentSnap = captureSnapshot(state);
    return {
      ...state,
      columns: nextSnap.columns,
      rows: nextSnap.rows,
      dirtyRowIds: nextSnap.dirtyRowIds,
      deletedRowIds: nextSnap.deletedRowIds,
      aiDiffs: nextSnap.aiDiffs,
      history: {
        past: [...state.history.past, currentSnap].slice(-MAX_HISTORY_FRAMES),
        future: restFuture,
      },
    };
  }

  const preBatchSnapshot = captureSnapshot(state);

  let columns = cloneColumns(state.columns);
  let rows = state.rows.map(cloneRow);
  const dirtySet = new Set<string>(state.dirtyRowIds);
  const deletedSet = new Set<string>(state.deletedRowIds);
  let aiDiffs = cloneAiDiffs(state.aiDiffs);
  let mutated = false;

  const recordAiCellModification = (
    beforeRow: GridRowData,
    colKey: string,
    previousValue: unknown,
    nextValue: unknown
  ) => {
    if (!isAi || Object.is(previousValue, nextValue)) return;
    const existing = aiDiffs[beforeRow.id];
    if (existing?.status === 'added') {
      return;
    }
    const prevSnapshot = existing?.previousRow ?? cloneRow(beforeRow);
    const cellDiffs = { ...(existing?.cellDiffs ?? {}) };
    const baselinePrev =
      colKey in cellDiffs ? cellDiffs[colKey].previousValue : previousValue;
    if (Object.is(baselinePrev, nextValue)) {
      delete cellDiffs[colKey];
    } else {
      cellDiffs[colKey] = { previousValue: baselinePrev, nextValue };
    }
    aiDiffs[beforeRow.id] = {
      rowId: beforeRow.id,
      status: 'modified',
      previousRow: prevSnapshot,
      cellDiffs,
    };
  };

  for (const cmd of parsedCommands) {
    switch (cmd.type) {
      case 'upsertRows': {
        let insertIdx = rows.length;
        if (cmd.insertAfterRowId) {
          const idx = rows.findIndex((r) => r.id === cmd.insertAfterRowId);
          if (idx >= 0) insertIdx = idx + 1;
        }

        for (const incoming of cmd.rows) {
          const existingIdx = rows.findIndex((r) => r.id === incoming.id);
          if (existingIdx >= 0) {
            const existingRow = rows[existingIdx];
            const beforeRow = cloneRow(existingRow);
            const nextValues = { ...existingRow.values };
            const nextFormulas = { ...(existingRow.formulas ?? {}), ...(incoming.formulas ?? {}) };

            for (const [colKey, rawVal] of Object.entries(incoming.values)) {
              const colDef = columns.find((c) => c.key === colKey);
              const coerced = colDef
                ? coerceCellInput(rawVal, colDef)
                : { value: rawVal, formula: null };
              const prevVal = existingRow.values[colKey];
              nextValues[colKey] = coerced.value;
              if (coerced.formula) {
                nextFormulas[colKey] = coerced.formula;
              }
              recordAiCellModification(beforeRow, colKey, prevVal, coerced.value);
            }

            rows[existingIdx] = {
              ...existingRow,
              ...(incoming.parentId !== undefined ? { parentId: incoming.parentId } : {}),
              ...(incoming.isGroup !== undefined ? { isGroup: incoming.isGroup } : {}),
              values: nextValues,
              ...(Object.keys(nextFormulas).length > 0 ? { formulas: nextFormulas } : {}),
              ...(incoming.meta ? { meta: { ...existingRow.meta, ...incoming.meta } } : {}),
            };
            dirtySet.add(incoming.id);
            deletedSet.delete(incoming.id);
            mutated = true;
          } else {
            const nextValues: Record<string, unknown> = {};
            const nextFormulas: Record<string, string> = { ...(incoming.formulas ?? {}) };
            for (const col of columns) {
              if (col.key in incoming.values) {
                const coerced = coerceCellInput(incoming.values[col.key], col);
                nextValues[col.key] = coerced.value;
                if (coerced.formula) {
                  nextFormulas[col.key] = coerced.formula;
                }
              } else {
                nextValues[col.key] = col.type === 'checkbox' ? false : '';
              }
            }
            for (const [extraKey, extraVal] of Object.entries(incoming.values)) {
              if (!(extraKey in nextValues)) {
                nextValues[extraKey] = extraVal;
              }
            }

            const newRow: GridRowData = {
              id: incoming.id,
              ...(incoming.parentId !== undefined ? { parentId: incoming.parentId } : {}),
              ...(incoming.isGroup !== undefined ? { isGroup: incoming.isGroup } : {}),
              values: nextValues,
              ...(Object.keys(nextFormulas).length > 0 ? { formulas: nextFormulas } : {}),
              ...(incoming.meta ? { meta: { ...incoming.meta } } : {}),
            };

            rows.splice(insertIdx, 0, newRow);
            insertIdx += 1;
            dirtySet.add(newRow.id);
            deletedSet.delete(newRow.id);
            if (isAi) {
              aiDiffs[newRow.id] = {
                rowId: newRow.id,
                status: 'added',
              };
            }
            mutated = true;
          }
        }
        break;
      }

      case 'patchCells': {
        const colMap = new Map(columns.map((c) => [c.key, c]));
        for (const patch of cmd.patches) {
          const rowIdx = rows.findIndex((r) => r.id === patch.rowId);
          if (rowIdx < 0) continue;
          const row = rows[rowIdx];
          const beforeRow = cloneRow(row);
          const col = colMap.get(patch.colKey);
          if (col && col.editable === false && !isAi) continue;

          const prevVal = row.values[patch.colKey];
          const nextFormulas = { ...(row.formulas ?? {}) };
          let nextVal = prevVal;

          if (patch.formula !== undefined) {
            if (patch.formula === null || patch.formula === '') {
              delete nextFormulas[patch.colKey];
              if (patch.value !== undefined) {
                nextVal = col ? coerceCellInput(patch.value, col).value : patch.value;
              }
            } else {
              nextFormulas[patch.colKey] = patch.formula.trim().startsWith('=')
                ? patch.formula.trim()
                : `=${patch.formula.trim()}`;
            }
          } else if (patch.value !== undefined) {
            if (col) {
              const coerced = coerceCellInput(patch.value, col);
              nextVal = coerced.value;
              if (coerced.formula) {
                nextFormulas[patch.colKey] = coerced.formula;
              } else {
                delete nextFormulas[patch.colKey];
              }
            } else {
              nextVal = patch.value;
            }
          }

          const updatedValues = { ...row.values, [patch.colKey]: nextVal };
          rows[rowIdx] = {
            ...row,
            values: updatedValues,
            formulas: Object.keys(nextFormulas).length > 0 ? nextFormulas : undefined,
          };
          dirtySet.add(row.id);
          recordAiCellModification(beforeRow, patch.colKey, prevVal, nextVal);
          mutated = true;
        }
        break;
      }

      case 'deleteRows': {
        const targetIds = collectDescendantIds(rows, new Set(cmd.rowIds));
        if (targetIds.size === 0) break;

        if (isAi) {
          const removeImmediately = new Set<string>();
          for (const row of rows) {
            if (!targetIds.has(row.id)) continue;
            const existingDiff = aiDiffs[row.id];
            if (existingDiff?.status === 'added') {
              // Deleting an unaccepted AI-added row simply removes it
              removeImmediately.add(row.id);
              delete aiDiffs[row.id];
              dirtySet.delete(row.id);
            } else {
              aiDiffs[row.id] = {
                rowId: row.id,
                status: 'deleted',
                previousRow: existingDiff?.previousRow ?? cloneRow(row),
              };
            }
            mutated = true;
          }
          if (removeImmediately.size > 0) {
            rows = rows.filter((r) => !removeImmediately.has(r.id));
          }
        } else {
          const beforeLen = rows.length;
          for (const id of targetIds) {
            const wasUnsavedAiAdd = aiDiffs[id]?.status === 'added';
            delete aiDiffs[id];
            dirtySet.delete(id);
            if (!wasUnsavedAiAdd) {
              deletedSet.add(id);
            }
          }
          rows = rows.filter((r) => !targetIds.has(r.id));
          if (rows.length !== beforeLen) {
            mutated = true;
          }
        }
        break;
      }

      case 'bulkAdjust': {
        const col = columns.find((c) => c.key === cmd.colKey);
        if (!col) break;

        const parentIds = new Set<string>();
        for (const r of rows) {
          if (r.parentId) parentIds.add(r.parentId);
        }

        const filterIds = cmd.rowIds ? new Set(cmd.rowIds) : null;
        const precision = cmd.precision ?? 2;
        const factor = 10 ** precision;

        for (let i = 0; i < rows.length; i += 1) {
          const row = rows[i];
          if (aiDiffs[row.id]?.status === 'deleted') continue;
          if (row.isGroup || parentIds.has(row.id)) continue;
          if (filterIds && !filterIds.has(row.id)) continue;

          const beforeRow = cloneRow(row);
          const currentNum = toNumeric(row.values[cmd.colKey]);
          let adjusted = currentNum;
          if (cmd.mode === 'percent') {
            adjusted = currentNum * (1 + cmd.amount / 100);
          } else if (cmd.mode === 'delta') {
            adjusted = currentNum + cmd.amount;
          } else {
            adjusted = cmd.amount;
          }
          const rounded = Math.round((adjusted + Number.EPSILON) * factor) / factor;

          const nextFormulas = { ...(row.formulas ?? {}) };
          delete nextFormulas[cmd.colKey];

          rows[i] = {
            ...row,
            values: { ...row.values, [cmd.colKey]: rounded },
            formulas: Object.keys(nextFormulas).length > 0 ? nextFormulas : undefined,
          };
          dirtySet.add(row.id);
          recordAiCellModification(beforeRow, cmd.colKey, row.values[cmd.colKey], rounded);
          mutated = true;
        }
        break;
      }

      case 'reorderRow': {
        const fromIdx = rows.findIndex((r) => r.id === cmd.rowId);
        if (fromIdx < 0) break;
        const [moved] = rows.splice(fromIdx, 1);
        let destIdx = rows.length;

        if (cmd.targetRowId) {
          const targetIdx = rows.findIndex((r) => r.id === cmd.targetRowId);
          if (targetIdx >= 0) {
            destIdx = cmd.position === 'before' ? targetIdx : targetIdx + 1;
          }
        } else if (cmd.toIndex !== undefined) {
          destIdx = Math.max(0, Math.min(rows.length, cmd.toIndex));
        }

        rows.splice(destIdx, 0, moved);
        dirtySet.add(moved.id);
        mutated = true;
        break;
      }

      case 'setColumnFormula': {
        const colIdx = columns.findIndex((c) => c.key === cmd.colKey);
        if (colIdx < 0) break;
        const normalizedFormula =
          cmd.formula && cmd.formula.trim().length > 0
            ? cmd.formula.trim().startsWith('=')
              ? cmd.formula.trim()
              : `=${cmd.formula.trim()}`
            : undefined;
        columns[colIdx] = {
          ...columns[colIdx],
          formula: normalizedFormula,
        };
        for (const r of rows) {
          if (aiDiffs[r.id]?.status !== 'deleted') {
            dirtySet.add(r.id);
          }
        }
        mutated = true;
        break;
      }

      case 'acceptAiChanges': {
        const diffEntries = Object.values(aiDiffs);
        if (diffEntries.length === 0) break;
        const finalizeDeleted = new Set<string>();
        for (const diff of diffEntries) {
          if (diff.status === 'deleted') {
            finalizeDeleted.add(diff.rowId);
            dirtySet.delete(diff.rowId);
            deletedSet.add(diff.rowId);
          } else {
            dirtySet.add(diff.rowId);
          }
        }
        if (finalizeDeleted.size > 0) {
          rows = rows.filter((r) => !finalizeDeleted.has(r.id));
        }
        aiDiffs = {};
        mutated = true;
        break;
      }

      case 'revertAiChanges': {
        const diffEntries = Object.values(aiDiffs);
        if (diffEntries.length === 0) break;
        const addedIds = new Set<string>();
        for (const diff of diffEntries) {
          if (diff.status === 'added') {
            addedIds.add(diff.rowId);
            dirtySet.delete(diff.rowId);
          } else if (diff.previousRow) {
            const idx = rows.findIndex((r) => r.id === diff.rowId);
            if (idx >= 0) {
              rows[idx] = cloneRow(diff.previousRow);
            } else {
              rows.push(cloneRow(diff.previousRow));
            }
          }
        }
        if (addedIds.size > 0) {
          rows = rows.filter((r) => !addedIds.has(r.id));
        }
        aiDiffs = {};
        mutated = true;
        break;
      }

      case 'undo':
      case 'redo':
        break;
    }
  }

  if (!mutated) return state;

  const pendingDeleted = getPendingDeletedRowIds(aiDiffs);
  const recalculatedRows = recalculateGridRows(rows, columns, pendingDeleted);

  // If AI patches also triggered formula value changes in the same row, record those cell diffs too
  if (isAi) {
    const prevRowById = new Map(preBatchSnapshot.rows.map((r) => [r.id, r]));
    for (const row of recalculatedRows) {
      const diff = aiDiffs[row.id];
      if (!diff || diff.status !== 'modified') continue;
      const baselineRow = diff.previousRow ?? prevRowById.get(row.id);
      if (!baselineRow) continue;
      const nextCellDiffs = { ...(diff.cellDiffs ?? {}) };
      for (const col of columns) {
        const prevVal = baselineRow.values[col.key];
        const nextVal = row.values[col.key];
        if (!Object.is(prevVal, nextVal)) {
          nextCellDiffs[col.key] = { previousValue: prevVal, nextValue: nextVal };
        }
      }
      aiDiffs[row.id] = {
        ...diff,
        cellDiffs: nextCellDiffs,
      };
    }
  }

  // Ensure selection remains valid
  let nextSelection = state.selection;
  if (nextSelection) {
    const rowExists = recalculatedRows.some((r) => r.id === nextSelection!.focus.rowId);
    const colExists = columns.some((c) => c.key === nextSelection!.focus.colKey);
    if (!rowExists || !colExists) {
      nextSelection =
        recalculatedRows.length > 0 && columns.length > 0
          ? {
              anchor: { rowId: recalculatedRows[0].id, colKey: columns[0].key },
              focus: { rowId: recalculatedRows[0].id, colKey: columns[0].key },
            }
          : null;
    }
  } else if (recalculatedRows.length > 0 && columns.length > 0) {
    nextSelection = {
      anchor: { rowId: recalculatedRows[0].id, colKey: columns[0].key },
      focus: { rowId: recalculatedRows[0].id, colKey: columns[0].key },
    };
  }

  return {
    ...state,
    columns,
    rows: recalculatedRows,
    selection: nextSelection,
    dirtyRowIds: Array.from(dirtySet),
    deletedRowIds: Array.from(deletedSet),
    aiDiffs,
    history: {
      past: [...state.history.past, preBatchSnapshot].slice(-MAX_HISTORY_FRAMES),
      future: [],
    },
  };
}

/** Pastes a TSV string into `state` starting at `startCoord` (or current selection anchor), auto-expanding rows. */
export function pasteTsvIntoGrid(
  state: EditableGridState,
  tsv: string,
  startCoord?: GridCellCoord
): EditableGridState {
  const matrix = parseTsvToMatrix(tsv);
  if (matrix.length === 0 || state.columns.length === 0) return state;

  const bounds = resolveSelectionBounds(state.rows, state.columns, state.selection);
  const startRowIdx = startCoord
    ? Math.max(0, state.rows.findIndex((r) => r.id === startCoord.rowId))
    : bounds
      ? bounds.minRow
      : 0;
  const startColIdx = startCoord
    ? Math.max(0, state.columns.findIndex((c) => c.key === startCoord.colKey))
    : bounds
      ? bounds.minCol
      : 0;

  const patches: Array<{ rowId: string; colKey: string; value?: unknown; formula?: string | null }> = [];
  const newRows: GridRowData[] = [];
  let generatedCounter = state.rows.length + 1;

  for (let rOffset = 0; rOffset < matrix.length; rOffset += 1) {
    const matrixRow = matrix[rOffset];
    const targetRowIdx = startRowIdx + rOffset;

    if (targetRowIdx < state.rows.length) {
      const targetRow = state.rows[targetRowIdx];
      if (targetRow.isGroup) continue;
      for (let cOffset = 0; cOffset < matrixRow.length; cOffset += 1) {
        const col = state.columns[startColIdx + cOffset];
        if (!col || col.editable === false || col.type === 'formula') continue;
        patches.push({
          rowId: targetRow.id,
          colKey: col.key,
          value: matrixRow[cOffset],
        });
      }
    } else {
      let rowId = `row-${Date.now()}-${generatedCounter++}`;
      while (state.rows.some((r) => r.id === rowId) || newRows.some((r) => r.id === rowId)) {
        rowId = `row-${Date.now()}-${generatedCounter++}`;
      }
      const values: Record<string, unknown> = {};
      for (let cOffset = 0; cOffset < matrixRow.length; cOffset += 1) {
        const col = state.columns[startColIdx + cOffset];
        if (!col || col.editable === false || col.type === 'formula') continue;
        values[col.key] = matrixRow[cOffset];
      }
      newRows.push({ id: rowId, values });
    }
  }

  const commands: GridCommand[] = [];
  if (patches.length > 0) {
    commands.push({ type: 'patchCells', patches });
  }
  if (newRows.length > 0) {
    commands.push({ type: 'upsertRows', rows: newRows });
  }

  return commands.length > 0 ? applyGridCommands(state, commands, { source: 'user' }) : state;
}

/** Copies the top selected row's values/formulas down across all rows in the rectangular selection (`⌘D`). */
export function fillDownGridSelection(state: EditableGridState): EditableGridState {
  const bounds = resolveSelectionBounds(state.rows, state.columns, state.selection);
  if (!bounds || bounds.maxRow <= bounds.minRow) return state;

  const sourceRow = state.rows[bounds.minRow];
  const patches: Array<{ rowId: string; colKey: string; value?: unknown; formula?: string | null }> = [];

  for (let r = bounds.minRow + 1; r <= bounds.maxRow; r += 1) {
    const targetRow = state.rows[r];
    if (targetRow.isGroup) continue;
    for (let c = bounds.minCol; c <= bounds.maxCol; c += 1) {
      const col = state.columns[c];
      if (!col || col.editable === false || col.type === 'formula') continue;
      const srcFormula = sourceRow.formulas?.[col.key];
      if (srcFormula) {
        patches.push({ rowId: targetRow.id, colKey: col.key, formula: srcFormula });
      } else {
        patches.push({
          rowId: targetRow.id,
          colKey: col.key,
          value: sourceRow.values[col.key],
          formula: null,
        });
      }
    }
  }

  return patches.length > 0
    ? applyGridCommands(state, [{ type: 'patchCells', patches }], { source: 'user' })
    : state;
}

/** Builds a compact, token-efficient summary snapshot of the active grid for `AIPageContext`. */
export function buildGridAiSnapshot(state: EditableGridState): GridAiSnapshot {
  const pendingDeleted = getPendingDeletedRowIds(state.aiDiffs);
  const activeRows = state.rows.filter((r) => !pendingDeleted.has(r.id));

  const bounds = resolveSelectionBounds(state.rows, state.columns, state.selection);
  const selectedRowIds: string[] = [];
  if (bounds) {
    for (let r = bounds.minRow; r <= bounds.maxRow; r += 1) {
      const row = state.rows[r];
      if (row && !pendingDeleted.has(row.id)) {
        selectedRowIds.push(row.id);
      }
    }
  }

  const totals: Record<string, number> = {};
  for (const col of state.columns) {
    if (
      col.summary ||
      col.type === 'number' ||
      col.type === 'currency' ||
      col.type === 'formula'
    ) {
      const effectiveCol: GridColumnDef = col.summary ? col : { ...col, summary: 'sum' };
      const val = computeColumnSummary(state.rows, effectiveCol, pendingDeleted);
      if (typeof val === 'number' && Number.isFinite(val)) {
        totals[col.key] = Math.round((val + Number.EPSILON) * 100) / 100;
      }
    }
  }

  return {
    columns: state.columns.map((c) => ({
      key: c.key,
      label: c.label,
      type: c.type,
      ...(c.formula ? { formula: c.formula } : {}),
      ...(c.summary ? { summary: c.summary } : {}),
    })),
    rowCount: activeRows.length,
    selectedRowIds,
    totals,
    dirtyCount: state.dirtyRowIds.length + state.deletedRowIds.length,
    pendingAiDiffCount: Object.keys(state.aiDiffs).length,
  };
}
