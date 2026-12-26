import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardCopy,
  ExternalLink,
  Loader2,
  Plus,
  Redo2,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Undo2,
} from 'lucide-react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { AiRegistry } from '../../../core/registry/AiRegistry';
import { cn } from '../../../lib/utils';
import { Badge } from '../badge';
import { Button } from '../button';
import { Checkbox } from '../checkbox';
import { Input } from '../input';
import { resolveSelectionBounds, serializeRangeToTsv } from './clipboard';
import { computeColumnSummary } from './formula';
import { GridCommandBatchSchema, GridCommandSchema } from './schema';
import {
  applyGridCommands,
  buildGridAiSnapshot,
  createGridState,
  fillDownGridSelection,
  getPendingDeletedRowIds,
  pasteTsvIntoGrid,
} from './state';
import type {
  EditableGridState,
  GridCellCoord,
  GridColumnDef,
  GridCommand,
  GridDataAdapter,
  GridLinkOption,
  GridRowData,
  GridValidationIssue,
} from './types';

export interface EditableGridProps {
  /** Column schema definitions (optional when controlled via `state` or loaded via `adapter.load`). */
  columns?: readonly GridColumnDef[];
  /** Initial or externally synced rows (optional when controlled via `state` or loaded via `adapter.load`). */
  rows?: readonly GridRowData[];
  /** Controlled state override. When supplied, pair with `onStateChange`. */
  state?: EditableGridState;
  /** Controlled state update callback. */
  onStateChange?: (nextState: EditableGridState) => void;
  /** Fires whenever active rows change due to user edits, paste, or AI commands. */
  onRowsChange?: (rows: GridRowData[], state: EditableGridState) => void;
  /** Pluggable backend adapter for loading, saving, validation, and Link field search. */
  adapter?: GridDataAdapter;
  /** Disables mutations while preserving keyboard navigation, selection, and TSV copy. */
  readOnly?: boolean;
  /** Optional grid title shown in the toolbar. */
  title?: string;
  /** Show or hide the built-in action toolbar (defaults to `true`). */
  showToolbar?: boolean;
  /** Publish live compact grid snapshot into `AIPageContext` via `AiRegistry` (defaults to `true`). */
  publishAiContext?: boolean;
  /** Listen for `grid.applyCommands` actions via `AiRegistry.onAction` (defaults to `true`). */
  listenAiCommands?: boolean;
  /** Optional callback to open a record detail view (e.g. `SmartList` split-view Sheet). */
  onRowOpen?: (row: GridRowData) => void;
  /** Maximum scroll container height utility class (defaults to `'max-h-[600px]'`). */
  maxHeightClassName?: string;
  className?: string;
}

interface VisibleRowItem {
  row: GridRowData;
  depth: number;
  hasChildren: boolean;
}

function computeVisibleTreeRows(
  rows: readonly GridRowData[],
  collapsedIds: ReadonlySet<string>
): { items: VisibleRowItem[]; isHierarchical: boolean } {
  const rowIds = new Set(rows.map((r) => r.id));
  const childrenByParent = new Map<string, GridRowData[]>();
  let isHierarchical = false;

  for (const row of rows) {
    if (row.isGroup) isHierarchical = true;
    if (row.parentId && rowIds.has(row.parentId)) {
      isHierarchical = true;
      const list = childrenByParent.get(row.parentId) ?? [];
      list.push(row);
      childrenByParent.set(row.parentId, list);
    }
  }

  if (!isHierarchical) {
    return {
      isHierarchical: false,
      items: rows.map((row) => ({ row, depth: 0, hasChildren: false })),
    };
  }

  const items: VisibleRowItem[] = [];
  const visited = new Set<string>();

  const walk = (row: GridRowData, depth: number) => {
    if (visited.has(row.id)) return;
    visited.add(row.id);
    const children = childrenByParent.get(row.id) ?? [];
    const hasChildren = Boolean(row.isGroup || children.length > 0);
    items.push({ row, depth, hasChildren });
    if (hasChildren && !collapsedIds.has(row.id)) {
      for (const child of children) {
        walk(child, depth + 1);
      }
    }
  };

  for (const row of rows) {
    if (!row.parentId || !rowIds.has(row.parentId)) {
      walk(row, 0);
    }
  }

  // Append any remaining unvisited rows (defensive cycle guard)
  for (const row of rows) {
    if (!visited.has(row.id)) {
      walk(row, 0);
    }
  }

  return { isHierarchical: true, items };
}

function formatGridDisplayValue(val: unknown, col: GridColumnDef): string {
  if (val === null || val === undefined || val === '') return '';
  if (col.type === 'checkbox') return val ? 'Yes' : 'No';
  if (typeof val === 'number' && Number.isFinite(val)) {
    if (col.type === 'currency') {
      return val.toLocaleString(undefined, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
    }
    if (col.type === 'percent') {
      return `${val.toLocaleString(undefined, { maximumFractionDigits: 2 })}%`;
    }
    if (col.type === 'number' || col.type === 'formula') {
      return val.toLocaleString(undefined, { maximumFractionDigits: 4 });
    }
  }
  return String(val);
}

const NUMERIC_TYPES = new Set<GridColumnDef['type']>([
  'number',
  'currency',
  'percent',
  'formula',
]);

export const EditableGrid: React.FC<EditableGridProps> = ({
  columns: columnsProp,
  rows: rowsProp,
  state: controlledState,
  onStateChange,
  onRowsChange,
  adapter,
  readOnly = false,
  title,
  showToolbar = true,
  publishAiContext = true,
  listenAiCommands = true,
  onRowOpen,
  maxHeightClassName = 'max-h-[600px]',
  className,
}) => {
  const [internalState, setInternalState] = useState<EditableGridState>(() =>
    createGridState({
      columns: columnsProp ?? [],
      rows: rowsProp ?? [],
    })
  );

  const isControlled = controlledState !== undefined;
  const gridState = isControlled ? controlledState : internalState;
  const stateRef = useRef(gridState);
  stateRef.current = gridState;

  const lastEmittedRowsRef = useRef<readonly GridRowData[] | undefined>(rowsProp);

  // Sync external uncontrolled `columns` / `rows` prop updates (e.g. Form child table or filter reload)
  useEffect(() => {
    if (isControlled) return;
    if (!columnsProp && !rowsProp) return;
    if (rowsProp === lastEmittedRowsRef.current && !columnsProp) return;

    const nextCols = columnsProp ?? stateRef.current.columns;
    const nextRows = rowsProp ?? stateRef.current.rows;

    const colsChanged =
      columnsProp !== undefined &&
      (nextCols.length !== stateRef.current.columns.length ||
        nextCols.some((c, i) => c.key !== stateRef.current.columns[i]?.key || c.formula !== stateRef.current.columns[i]?.formula));

    const rowsChanged = rowsProp !== undefined && rowsProp !== lastEmittedRowsRef.current;

    if (colsChanged || rowsChanged) {
      lastEmittedRowsRef.current = rowsProp;
      setInternalState(
        createGridState({
          columns: nextCols,
          rows: nextRows,
          collapsedGroupIds: stateRef.current.collapsedGroupIds,
        })
      );
    }
  }, [columnsProp, rowsProp, isControlled]);

  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [validationIssues, setValidationIssues] = useState<GridValidationIssue[]>([]);

  const [editingCell, setEditingCell] = useState<GridCellCoord | null>(null);
  const [draftInput, setDraftInput] = useState<string>('');
  const [linkOptions, setLinkOptions] = useState<GridLinkOption[]>([]);
  const [linkHighlightIdx, setLinkHighlightIdx] = useState<number>(0);
  const [linkLoading, setLinkLoading] = useState(false);

  const isPointerSelectingRef = useRef(false);
  const isFillDraggingRef = useRef(false);
  const cellRefs = useRef<Map<string, HTMLTableCellElement>>(new Map());

  const commitNextState = useCallback(
    (next: EditableGridState, notifyRows = true) => {
      if (!isControlled) {
        setInternalState(next);
      }
      onStateChange?.(next);
      if (notifyRows && onRowsChange && next.rows !== stateRef.current.rows) {
        const pendingDeleted = getPendingDeletedRowIds(next.aiDiffs);
        const activeRows = next.rows.filter((r) => !pendingDeleted.has(r.id));
        lastEmittedRowsRef.current = activeRows;
        onRowsChange(activeRows, next);
      }
    },
    [isControlled, onRowsChange, onStateChange]
  );

  const dispatchCommands = useCallback(
    (commands: GridCommand | readonly GridCommand[], source: 'user' | 'ai' = 'user') => {
      const next = applyGridCommands(stateRef.current, commands, { source });
      if (next !== stateRef.current) {
        commitNextState(next, true);
      }
    },
    [commitNextState]
  );

  // Initial load from `adapter.load` when provided
  useEffect(() => {
    if (!adapter?.load || isControlled) return;
    let cancelled = false;
    setIsLoading(true);
    setLoadError(null);

    void adapter
      .load()
      .then((res) => {
        if (cancelled) return;
        const loadedState = createGridState({
          columns: res.columns ?? columnsProp ?? stateRef.current.columns,
          rows: res.rows,
        });
        lastEmittedRowsRef.current = loadedState.rows;
        setInternalState(loadedState);
        onStateChange?.(loadedState);
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Failed to load grid records');
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [adapter, columnsProp, isControlled, onStateChange]);

  // Global pointerup listener to release drag selection / fill-handle drag cleanly
  useEffect(() => {
    const handlePointerUp = () => {
      if (isFillDraggingRef.current) {
        isFillDraggingRef.current = false;
        const filled = fillDownGridSelection(stateRef.current);
        if (filled !== stateRef.current) {
          commitNextState(filled, true);
        }
      }
      isPointerSelectingRef.current = false;
    };
    window.addEventListener('pointerup', handlePointerUp);
    return () => window.removeEventListener('pointerup', handlePointerUp);
  }, [commitNextState]);

  // Publish compact AI snapshot into `AIPageContext`
  useEffect(() => {
    if (!publishAiContext) return;
    const snapshot = buildGridAiSnapshot(gridState);
    return AiRegistry.setActivePageContextPatch({ grid: snapshot });
  }, [gridState, publishAiContext]);

  // Listen for `grid.applyCommands` from AI / A2UI surfaces
  useEffect(() => {
    if (!listenAiCommands || readOnly) return;
    return AiRegistry.onAction((action) => {
      if (action.name !== 'grid.applyCommands') return;
      const rawCommands = action.context?.commands;
      const batchParsed = GridCommandBatchSchema.safeParse(rawCommands);
      if (batchParsed.success) {
        dispatchCommands(batchParsed.data, 'ai');
        return;
      }
      const singleParsed = GridCommandSchema.safeParse(rawCommands ?? action.context?.command);
      if (singleParsed.success) {
        dispatchCommands([singleParsed.data], 'ai');
      }
    });
  }, [dispatchCommands, listenAiCommands, readOnly]);

  const collapsedSet = useMemo(
    () => new Set(gridState.collapsedGroupIds),
    [gridState.collapsedGroupIds]
  );

  const { items: visibleRowItems, isHierarchical } = useMemo(
    () => computeVisibleTreeRows(gridState.rows, collapsedSet),
    [gridState.rows, collapsedSet]
  );

  const visibleRows = useMemo(
    () => visibleRowItems.map((item) => item.row),
    [visibleRowItems]
  );

  const gridScrollRef = useRef<HTMLDivElement>(null);
  const shouldVirtualizeRows = visibleRowItems.length >= 50;
  const rowVirtualizer = useVirtualizer({
    count: shouldVirtualizeRows ? visibleRowItems.length : 0,
    getScrollElement: () => gridScrollRef.current,
    estimateSize: () => 34,
    overscan: 8,
    initialRect: { width: 1000, height: 600 },
  });
  const virtualRows = shouldVirtualizeRows ? rowVirtualizer.getVirtualItems() : [];
  // jsdom reports 0px scroll container height; fall back to the first viewport slice so rows still render.
  const gridFallbackWindow = shouldVirtualizeRows && virtualRows.length === 0;
  const gridPadTop = virtualRows.length > 0 ? virtualRows[0].start : 0;
  const gridPadBottom = gridFallbackWindow
    ? Math.max(0, (visibleRowItems.length - 30) * 34)
    : virtualRows.length > 0
      ? rowVirtualizer.getTotalSize() - virtualRows[virtualRows.length - 1].end
      : 0;
  const renderedGridEntries = shouldVirtualizeRows
    ? gridFallbackWindow
      ? visibleRowItems.slice(0, 30).map((item, rowIdx) => ({ item, rowIdx }))
      : virtualRows.map((vi) => ({ item: visibleRowItems[vi.index], rowIdx: vi.index }))
    : visibleRowItems.map((item, rowIdx) => ({ item, rowIdx }));
  const gridColSpan = gridState.columns.length + (onRowOpen ? 2 : 1);

  const pendingDeletedSet = useMemo(
    () => getPendingDeletedRowIds(gridState.aiDiffs),
    [gridState.aiDiffs]
  );

  const selectionBounds = useMemo(
    () => resolveSelectionBounds(visibleRows, gridState.columns, gridState.selection),
    [visibleRows, gridState.columns, gridState.selection]
  );

  const aiDiffStats = useMemo(() => {
    const diffs = Object.values(gridState.aiDiffs);
    return {
      total: diffs.length,
      added: diffs.filter((d) => d.status === 'added').length,
      modified: diffs.filter((d) => d.status === 'modified').length,
      deleted: diffs.filter((d) => d.status === 'deleted').length,
    };
  }, [gridState.aiDiffs]);

  const validationMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const issue of validationIssues) {
      const key = issue.colKey ? `${issue.rowId}::${issue.colKey}` : issue.rowId;
      map.set(key, issue.message);
    }
    return map;
  }, [validationIssues]);

  const hasSummaryFooter = useMemo(
    () => gridState.columns.some((c) => Boolean(c.summary)),
    [gridState.columns]
  );

  const focusDomCell = useCallback((coord: GridCellCoord) => {
    const key = `${coord.rowId}::${coord.colKey}`;
    requestAnimationFrame(() => {
      const el = cellRefs.current.get(key);
      if (el) {
        el.focus();
        el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      }
    });
  }, []);

  const updateSelection = useCallback(
    (anchor: GridCellCoord, focus: GridCellCoord, shouldFocusDom = true) => {
      const next: EditableGridState = {
        ...stateRef.current,
        selection: { anchor, focus },
      };
      commitNextState(next, false);
      if (shouldFocusDom) {
        focusDomCell(focus);
      }
    },
    [commitNextState, focusDomCell]
  );

  const toggleCollapseGroup = useCallback(
    (groupId: string) => {
      const exists = stateRef.current.collapsedGroupIds.includes(groupId);
      const nextCollapsed = exists
        ? stateRef.current.collapsedGroupIds.filter((id) => id !== groupId)
        : [...stateRef.current.collapsedGroupIds, groupId];
      commitNextState(
        {
          ...stateRef.current,
          collapsedGroupIds: nextCollapsed,
        },
        false
      );
    },
    [commitNextState]
  );

  // Link autocomplete lookup when editing a `link` cell
  useEffect(() => {
    if (!editingCell || !adapter?.searchLink) {
      setLinkOptions([]);
      return;
    }
    const col = gridState.columns.find((c) => c.key === editingCell.colKey);
    if (!col || col.type !== 'link') {
      setLinkOptions([]);
      return;
    }

    let cancelled = false;
    setLinkLoading(true);
    void adapter
      .searchLink({
        doctype: col.linkDoctype ?? '',
        query: draftInput,
        rowId: editingCell.rowId,
        colKey: col.key,
      })
      .then((opts) => {
        if (!cancelled) {
          setLinkOptions(opts);
          setLinkHighlightIdx(0);
        }
      })
      .catch(() => {
        if (!cancelled) setLinkOptions([]);
      })
      .finally(() => {
        if (!cancelled) setLinkLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [adapter, draftInput, editingCell, gridState.columns]);

  const isCellEditable = useCallback(
    (row: GridRowData, col: GridColumnDef, hasChildren: boolean): boolean => {
      if (readOnly) return false;
      if (pendingDeletedSet.has(row.id)) return false;
      if (col.editable === false || col.type === 'formula') return false;
      if ((row.isGroup || hasChildren) && NUMERIC_TYPES.has(col.type)) return false;
      return true;
    },
    [pendingDeletedSet, readOnly]
  );

  const startEditingCell = useCallback(
    (coord: GridCellCoord, initialText?: string) => {
      const rowItem = visibleRowItems.find((i) => i.row.id === coord.rowId);
      const col = gridState.columns.find((c) => c.key === coord.colKey);
      if (!rowItem || !col) return;
      if (!isCellEditable(rowItem.row, col, rowItem.hasChildren)) return;

      if (col.type === 'checkbox') {
        const cur = Boolean(rowItem.row.values[col.key]);
        dispatchCommands([
          {
            type: 'patchCells',
            patches: [{ rowId: rowItem.row.id, colKey: col.key, value: !cur }],
          },
        ]);
        return;
      }

      const rawFormula = rowItem.row.formulas?.[col.key];
      const existingVal = rowItem.row.values[col.key];
      const seed =
        initialText !== undefined
          ? initialText
          : rawFormula
            ? rawFormula
            : existingVal === null || existingVal === undefined
              ? ''
              : String(existingVal);

      setEditingCell(coord);
      setDraftInput(seed);
    },
    [dispatchCommands, gridState.columns, isCellEditable, visibleRowItems]
  );

  const commitActiveEdit = useCallback(
    (overrideValue?: string) => {
      if (!editingCell) return;
      const valueToCommit = overrideValue !== undefined ? overrideValue : draftInput;
      const target = editingCell;
      setEditingCell(null);
      setLinkOptions([]);
      dispatchCommands([
        {
          type: 'patchCells',
          patches: [{ rowId: target.rowId, colKey: target.colKey, value: valueToCommit }],
        },
      ]);
    },
    [dispatchCommands, draftInput, editingCell]
  );

  const cancelActiveEdit = useCallback(() => {
    const prev = editingCell;
    setEditingCell(null);
    setLinkOptions([]);
    if (prev) {
      focusDomCell(prev);
    }
  }, [editingCell, focusDomCell]);

  const moveFocusByOffset = useCallback(
    (dRow: number, dCol: number, extendRange = false) => {
      if (visibleRows.length === 0 || gridState.columns.length === 0) return;
      const current = gridState.selection ?? {
        anchor: { rowId: visibleRows[0].id, colKey: gridState.columns[0].key },
        focus: { rowId: visibleRows[0].id, colKey: gridState.columns[0].key },
      };

      const curRowIdx = Math.max(
        0,
        visibleRows.findIndex((r) => r.id === current.focus.rowId)
      );
      const curColIdx = Math.max(
        0,
        gridState.columns.findIndex((c) => c.key === current.focus.colKey)
      );

      const nextRowIdx = Math.max(0, Math.min(visibleRows.length - 1, curRowIdx + dRow));
      const nextColIdx = Math.max(0, Math.min(gridState.columns.length - 1, curColIdx + dCol));

      const nextFocus: GridCellCoord = {
        rowId: visibleRows[nextRowIdx].id,
        colKey: gridState.columns[nextColIdx].key,
      };
      const nextAnchor = extendRange ? current.anchor : nextFocus;
      updateSelection(nextAnchor, nextFocus, true);
    },
    [gridState.columns, gridState.selection, updateSelection, visibleRows]
  );

  const clearSelectedCells = useCallback(() => {
    if (readOnly || !selectionBounds) return;
    const patches: Array<{ rowId: string; colKey: string; value: unknown; formula: null }> = [];
    for (let r = selectionBounds.minRow; r <= selectionBounds.maxRow; r += 1) {
      const item = visibleRowItems[r];
      if (!item) continue;
      for (let c = selectionBounds.minCol; c <= selectionBounds.maxCol; c += 1) {
        const col = gridState.columns[c];
        if (!col || !isCellEditable(item.row, col, item.hasChildren)) continue;
        patches.push({
          rowId: item.row.id,
          colKey: col.key,
          value: col.type === 'checkbox' ? false : col.type === 'number' || col.type === 'currency' || col.type === 'percent' ? 0 : '',
          formula: null,
        });
      }
    }
    if (patches.length > 0) {
      dispatchCommands([{ type: 'patchCells', patches }]);
    }
  }, [dispatchCommands, gridState.columns, isCellEditable, readOnly, selectionBounds, visibleRowItems]);

  const handleAddRow = useCallback(() => {
    if (readOnly) return;
    const id = `new-${Date.now()}-${gridState.rows.length + 1}`;
    const insertAfterRowId = gridState.selection?.focus.rowId;
    dispatchCommands([
      {
        type: 'upsertRows',
        rows: [{ id, values: {} }],
        ...(insertAfterRowId ? { insertAfterRowId } : {}),
      },
    ]);
    if (gridState.columns.length > 0) {
      const targetCoord = { rowId: id, colKey: gridState.columns[0].key };
      requestAnimationFrame(() => updateSelection(targetCoord, targetCoord, true));
    }
  }, [dispatchCommands, gridState.columns, gridState.rows.length, gridState.selection, readOnly, updateSelection]);

  const handleDeleteSelectedRows = useCallback(() => {
    if (readOnly || !selectionBounds) return;
    const ids: string[] = [];
    for (let r = selectionBounds.minRow; r <= selectionBounds.maxRow; r += 1) {
      const row = visibleRows[r];
      if (row) ids.push(row.id);
    }
    if (ids.length > 0) {
      dispatchCommands([{ type: 'deleteRows', rowIds: ids }]);
    }
  }, [dispatchCommands, readOnly, selectionBounds, visibleRows]);

  const handleCopyTsv = useCallback(async () => {
    const tsv = serializeRangeToTsv(visibleRows, gridState.columns, gridState.selection);
    if (!tsv) return;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(tsv).catch(() => undefined);
    }
  }, [gridState.columns, gridState.selection, visibleRows]);

  const handleSave = useCallback(async () => {
    if (!adapter?.save || isSaving || readOnly) return;
    const activeRows = gridState.rows.filter((r) => !pendingDeletedSet.has(r.id));

    // Built-in required field check + adapter.validate
    const issues: GridValidationIssue[] = [];
    for (const row of activeRows) {
      if (row.isGroup) continue;
      for (const col of gridState.columns) {
        if (col.required) {
          const val = row.values[col.key];
          if (val === null || val === undefined || val === '') {
            issues.push({
              rowId: row.id,
              colKey: col.key,
              message: `${col.label} is required`,
            });
          }
        }
      }
    }
    if (adapter.validate) {
      const customIssues = await adapter.validate(activeRows, gridState.columns);
      issues.push(...customIssues);
    }

    setValidationIssues(issues);
    if (issues.length > 0) return;

    setIsSaving(true);
    try {
      const dirtySet = new Set(gridState.dirtyRowIds);
      const dirtyRows = activeRows.filter((r) => dirtySet.has(r.id));
      const res = await adapter.save({
        rows: activeRows,
        dirtyRows,
        deletedRowIds: gridState.deletedRowIds,
      });

      const nextBaseRows = res && res.rows ? res.rows : activeRows;
      const cleanState: EditableGridState = {
        ...createGridState({
          columns: gridState.columns,
          rows: nextBaseRows,
          collapsedGroupIds: gridState.collapsedGroupIds,
        }),
        selection: gridState.selection,
      };
      commitNextState(cleanState, true);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to save changes');
    } finally {
      setIsSaving(false);
    }
  }, [adapter, commitNextState, gridState, isSaving, pendingDeletedSet, readOnly]);

  const handleGridKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const isMod = e.metaKey || e.ctrlKey;

    if (!editingCell && isMod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) {
        dispatchCommands([{ type: 'redo' }]);
      } else {
        dispatchCommands([{ type: 'undo' }]);
      }
      return;
    }

    if (!editingCell && isMod && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      dispatchCommands([{ type: 'redo' }]);
      return;
    }

    if (!editingCell && isMod && e.key.toLowerCase() === 'd') {
      e.preventDefault();
      if (!readOnly) {
        const filled = fillDownGridSelection(gridState);
        if (filled !== gridState) {
          commitNextState(filled, true);
        }
      }
      return;
    }

    if (editingCell) {
      return;
    }

    switch (e.key) {
      case 'ArrowUp':
        e.preventDefault();
        moveFocusByOffset(-1, 0, e.shiftKey);
        break;
      case 'ArrowDown':
        e.preventDefault();
        moveFocusByOffset(1, 0, e.shiftKey);
        break;
      case 'ArrowLeft':
        e.preventDefault();
        moveFocusByOffset(0, -1, e.shiftKey);
        break;
      case 'ArrowRight':
        e.preventDefault();
        moveFocusByOffset(0, 1, e.shiftKey);
        break;
      case 'Tab': {
        if (visibleRows.length === 0 || gridState.columns.length === 0) break;
        const cur = gridState.selection?.focus;
        if (!cur) break;
        const rIdx = visibleRows.findIndex((r) => r.id === cur.rowId);
        const cIdx = gridState.columns.findIndex((c) => c.key === cur.colKey);
        const step = e.shiftKey ? -1 : 1;
        let nextCol = cIdx + step;
        let nextRow = rIdx;
        if (nextCol >= gridState.columns.length) {
          if (nextRow + 1 < visibleRows.length) {
            nextRow += 1;
            nextCol = 0;
          } else {
            break; // Allow Tab to exit grid at the end
          }
        } else if (nextCol < 0) {
          if (nextRow - 1 >= 0) {
            nextRow -= 1;
            nextCol = gridState.columns.length - 1;
          } else {
            break; // Allow Shift+Tab to exit grid at the start
          }
        }
        e.preventDefault();
        const coord = {
          rowId: visibleRows[nextRow].id,
          colKey: gridState.columns[nextCol].key,
        };
        updateSelection(coord, coord, true);
        break;
      }
      case 'Enter':
      case 'F2': {
        if (gridState.selection) {
          e.preventDefault();
          startEditingCell(gridState.selection.focus);
        }
        break;
      }
      case 'Delete':
      case 'Backspace': {
        if (!readOnly && gridState.selection) {
          e.preventDefault();
          clearSelectedCells();
        }
        break;
      }
      default: {
        if (
          !readOnly &&
          !isMod &&
          !e.altKey &&
          e.key.length === 1 &&
          gridState.selection
        ) {
          e.preventDefault();
          startEditingCell(gridState.selection.focus, e.key);
        }
        break;
      }
    }
  };

  const handleCopyEvent = (e: React.ClipboardEvent<HTMLDivElement>) => {
    if (editingCell) return;
    const tsv = serializeRangeToTsv(visibleRows, gridState.columns, gridState.selection);
    if (!tsv) return;
    e.preventDefault();
    e.clipboardData.setData('text/plain', tsv);
  };

  const handlePasteEvent = (e: React.ClipboardEvent<HTMLDivElement>) => {
    if (readOnly) return;
    const pasted = e.clipboardData.getData('text/plain');
    if (!pasted) return;

    // Allow standard single-value paste inside active input unless pasting a multi-cell TSV block
    if (editingCell && !pasted.includes('\t') && !pasted.includes('\n')) {
      return;
    }

    e.preventDefault();
    if (editingCell) {
      setEditingCell(null);
    }
    const next = pasteTsvIntoGrid(
      gridState,
      pasted,
      gridState.selection?.focus
    );
    if (next !== gridState) {
      commitNextState(next, true);
    }
  };

  const dirtyCount = gridState.dirtyRowIds.length + gridState.deletedRowIds.length;

  return (
    <div
      data-testid="editable-grid"
      className={cn(
        'flex flex-col overflow-hidden rounded-lg border border-border bg-card text-card-foreground shadow-sm',
        className
      )}
      onKeyDown={handleGridKeyDown}
      onCopy={handleCopyEvent}
      onPaste={handlePasteEvent}
    >
      {/* Toolbar */}
      {showToolbar && (
        <div
          role="toolbar"
          aria-label={title ? `${title} actions` : 'Spreadsheet grid actions'}
          className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/40 px-3 py-2"
        >
          <div className="flex items-center gap-2">
            {title && <span className="text-sm font-semibold text-foreground">{title}</span>}
            <Badge variant="secondary" className="text-xs font-normal tabular-nums">
              {visibleRows.filter((r) => !pendingDeletedSet.has(r.id)).length}{' '}
              {visibleRows.length === 1 ? 'row' : 'rows'}
            </Badge>
            {dirtyCount > 0 && (
              <Badge variant="outline" className="text-xs font-normal text-muted-foreground">
                {dirtyCount} unsaved
              </Badge>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {!readOnly && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleAddRow}
                  className="h-7 gap-1 px-2.5 text-xs"
                >
                  <Plus className="size-3.5" />
                  <span>Add Row</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!selectionBounds}
                  onClick={handleDeleteSelectedRows}
                  aria-label="Delete selected rows"
                  className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="size-3.5" />
                  <span className="hidden sm:inline">Delete</span>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={gridState.history.past.length === 0}
                  onClick={() => dispatchCommands([{ type: 'undo' }])}
                  aria-label="Undo"
                  title="Undo (⌘Z)"
                  className="size-7"
                >
                  <Undo2 className="size-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={gridState.history.future.length === 0}
                  onClick={() => dispatchCommands([{ type: 'redo' }])}
                  aria-label="Redo"
                  title="Redo (⇧⌘Z)"
                  className="size-7"
                >
                  <Redo2 className="size-3.5" />
                </Button>
              </>
            )}

            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={!selectionBounds}
              onClick={() => void handleCopyTsv()}
              aria-label="Copy selection as TSV"
              title="Copy TSV (⌘C)"
              className="size-7"
            >
              <ClipboardCopy className="size-3.5" />
            </Button>

            {!readOnly && adapter?.save && (
              <Button
                type="button"
                size="sm"
                disabled={isSaving || (dirtyCount === 0 && aiDiffStats.total === 0)}
                onClick={() => void handleSave()}
                className="h-7 gap-1.5 px-2.5 text-xs"
              >
                {isSaving ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Save className="size-3.5" />
                )}
                <span>Save</span>
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Inline AI Transaction Diff Review Banner */}
      {aiDiffStats.total > 0 && (
        <div
          role="region"
          aria-label="AI proposed changes review"
          data-testid="grid-ai-diff-banner"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/60 px-3 py-2 text-xs"
        >
          <div className="flex flex-wrap items-center gap-2">
            <Sparkles className="size-3.5 text-primary" />
            <span className="font-medium text-foreground">
              AI proposed {aiDiffStats.total} row {aiDiffStats.total === 1 ? 'change' : 'changes'}
            </span>
            {aiDiffStats.added > 0 && (
              <span className="rounded bg-success/10 px-1.5 py-0.5 font-medium text-foreground">
                +{aiDiffStats.added} added
              </span>
            )}
            {aiDiffStats.modified > 0 && (
              <span className="rounded bg-warning/15 px-1.5 py-0.5 font-medium text-foreground">
                ~{aiDiffStats.modified} modified
              </span>
            )}
            {aiDiffStats.deleted > 0 && (
              <span className="rounded bg-destructive/10 px-1.5 py-0.5 font-medium text-destructive">
                -{aiDiffStats.deleted} deleted
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label="Revert AI changes"
              onClick={() => dispatchCommands([{ type: 'revertAiChanges' }])}
              className="h-7 gap-1 px-2 text-xs"
            >
              <RotateCcw className="size-3" />
              <span>Revert (⌘Z)</span>
            </Button>
            <Button
              type="button"
              size="sm"
              aria-label="Accept AI changes"
              onClick={() => dispatchCommands([{ type: 'acceptAiChanges' }])}
              className="h-7 gap-1 px-2.5 text-xs"
            >
              <Check className="size-3.5" />
              <span>Accept</span>
            </Button>
          </div>
        </div>
      )}

      {/* Error / Validation Alert */}
      {(loadError || validationIssues.length > 0) && (
        <div
          role="alert"
          className="border-b border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          {loadError ?? validationIssues.map((v) => v.message).join(' · ')}
        </div>
      )}

      {/* Scrollable Grid Region */}
      <div
        ref={gridScrollRef}
        role="region"
        aria-label={title ?? 'Editable spreadsheet grid'}
        className={cn('overflow-auto', maxHeightClassName)}
      >
        {isLoading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-xs text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            <span>Loading records...</span>
          </div>
        ) : (
          <table
            role={isHierarchical ? 'treegrid' : 'grid'}
            aria-readonly={readOnly || undefined}
            className="w-full border-collapse text-xs"
          >
            <thead className="sticky top-0 z-10 bg-muted/80 backdrop-blur-sm">
              <tr role="row" className="border-b border-border">
                <th
                  role="columnheader"
                  className="w-10 border-r border-border px-2 py-2 text-center font-medium text-muted-foreground"
                >
                  #
                </th>
                {gridState.columns.map((col) => {
                  const isNumeric = NUMERIC_TYPES.has(col.type);
                  return (
                    <th
                      key={col.key}
                      role="columnheader"
                      style={col.width ? { minWidth: `${col.width}px`, width: `${col.width}px` } : undefined}
                      className={cn(
                        'border-r border-border px-2.5 py-2 font-medium text-muted-foreground last:border-r-0',
                        isNumeric ? 'text-right' : 'text-left'
                      )}
                    >
                      <div
                        className={cn(
                          'flex items-center gap-1',
                          isNumeric && 'justify-end'
                        )}
                      >
                        <span className="truncate">{col.label}</span>
                        {col.required && <span className="text-destructive">*</span>}
                        {col.formula && (
                          <span
                            title={`Formula: ${col.formula}`}
                            className="rounded bg-muted px-1 py-0 text-[10px] font-mono text-muted-foreground"
                          >
                            fx
                          </span>
                        )}
                      </div>
                    </th>
                  );
                })}
                {onRowOpen && (
                  <th
                    role="columnheader"
                    aria-label="Open record"
                    className="w-9 px-1 py-2"
                  />
                )}
              </tr>
            </thead>

            <tbody>
              {visibleRowItems.length === 0 ? (
                <tr role="row">
                  <td
                    role="gridcell"
                    colSpan={gridState.columns.length + (onRowOpen ? 2 : 1)}
                    className="py-10 text-center text-muted-foreground"
                  >
                    No rows yet. Paste from Excel / Sheets (`⌘V`) or add a row to begin.
                  </td>
                </tr>
              ) : (
                <>
                {gridPadTop > 0 && (
                  <tr aria-hidden="true">
                    <td colSpan={gridColSpan} style={{ height: gridPadTop, padding: 0, border: 0 }} />
                  </tr>
                )}
                {renderedGridEntries.map(({ item: { row, depth, hasChildren }, rowIdx }) => {
                  const rowDiff = gridState.aiDiffs[row.id];
                  const isRowAdded = rowDiff?.status === 'added';
                  const isRowDeleted = rowDiff?.status === 'deleted';
                  const isCollapsed = collapsedSet.has(row.id);

                  return (
                    <tr
                      key={row.id}
                      role="row"
                      aria-level={isHierarchical ? depth + 1 : undefined}
                      aria-expanded={hasChildren ? !isCollapsed : undefined}
                      data-row-id={row.id}
                      data-ai-status={rowDiff?.status}
                      className={cn(
                        'border-b border-border transition-colors last:border-b-0',
                        hasChildren && 'bg-muted/30 font-medium',
                        isRowAdded && 'bg-success/10',
                        isRowDeleted && 'bg-destructive/10 text-muted-foreground line-through'
                      )}
                    >
                      <td
                        role="gridcell"
                        className="w-10 select-none border-r border-border px-2 py-1.5 text-center tabular-nums text-muted-foreground"
                      >
                        {rowIdx + 1}
                      </td>

                      {gridState.columns.map((col, colIdx) => {
                        const coord: GridCellCoord = { rowId: row.id, colKey: col.key };
                        const cellKey = `${row.id}::${col.key}`;
                        const isEditing =
                          editingCell?.rowId === row.id && editingCell?.colKey === col.key;
                        const isFocus =
                          gridState.selection?.focus.rowId === row.id &&
                          gridState.selection?.focus.colKey === col.key;
                        const inRange =
                          selectionBounds !== null &&
                          rowIdx >= selectionBounds.minRow &&
                          rowIdx <= selectionBounds.maxRow &&
                          colIdx >= selectionBounds.minCol &&
                          colIdx <= selectionBounds.maxCol;

                        const cellDiff = rowDiff?.cellDiffs?.[col.key];
                        const isCellModified =
                          rowDiff?.status === 'modified' && cellDiff !== undefined;
                        const cellError = validationMap.get(cellKey);
                        const isNumeric = NUMERIC_TYPES.has(col.type);
                        const cellEditable = isCellEditable(row, col, hasChildren);
                        const rawValue = row.values[col.key];

                        const isFillCorner =
                          !readOnly &&
                          !isEditing &&
                          selectionBounds !== null &&
                          rowIdx === selectionBounds.maxRow &&
                          colIdx === selectionBounds.maxCol;

                        return (
                          <td
                            key={col.key}
                            ref={(el) => {
                              if (el) cellRefs.current.set(cellKey, el);
                              else cellRefs.current.delete(cellKey);
                            }}
                            role="gridcell"
                            tabIndex={
                              isFocus ||
                              (!gridState.selection && rowIdx === 0 && colIdx === 0)
                                ? 0
                                : -1
                            }
                            aria-selected={inRange || undefined}
                            aria-readonly={!cellEditable || undefined}
                            aria-invalid={cellError ? true : undefined}
                            data-testid={`grid-cell-${row.id}-${col.key}`}
                            title={
                              cellError
                                ? cellError
                                : isCellModified
                                  ? `Was: ${String(cellDiff.previousValue ?? '')}`
                                  : undefined
                            }
                            onPointerDown={(e) => {
                              if (isEditing) return;
                              if (e.button !== 0) return;
                              isPointerSelectingRef.current = true;
                              if (e.shiftKey && gridState.selection) {
                                updateSelection(gridState.selection.anchor, coord, true);
                              } else {
                                updateSelection(coord, coord, true);
                              }
                            }}
                            onPointerEnter={() => {
                              if (isFillDraggingRef.current && gridState.selection) {
                                updateSelection(
                                  gridState.selection.anchor,
                                  {
                                    rowId: row.id,
                                    colKey: gridState.selection.focus.colKey,
                                  },
                                  false
                                );
                              } else if (isPointerSelectingRef.current && gridState.selection) {
                                updateSelection(gridState.selection.anchor, coord, false);
                              }
                            }}
                            onDoubleClick={() => {
                              startEditingCell(coord);
                            }}
                            className={cn(
                              'relative select-none border-r border-border px-2 py-1.5 outline-none last:border-r-0',
                              isNumeric && 'text-right tabular-nums',
                              isCellModified && 'bg-warning/15',
                              inRange && !isFocus && 'bg-primary/10',
                              isFocus && 'ring-2 ring-inset ring-primary',
                              cellError && 'ring-2 ring-inset ring-destructive'
                            )}
                          >
                            <div
                              className={cn(
                                'flex min-h-[22px] items-center gap-1',
                                isNumeric && 'justify-end'
                              )}
                              style={
                                colIdx === 0 && depth > 0
                                  ? { paddingLeft: `${depth * 16}px` }
                                  : undefined
                              }
                            >
                              {colIdx === 0 && hasChildren && (
                                <button
                                  type="button"
                                  aria-label={isCollapsed ? 'Expand group' : 'Collapse group'}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleCollapseGroup(row.id);
                                  }}
                                  className="inline-flex size-4 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                                >
                                  {isCollapsed ? (
                                    <ChevronRight className="size-3.5" />
                                  ) : (
                                    <ChevronDown className="size-3.5" />
                                  )}
                                </button>
                              )}

                              {col.type === 'checkbox' ? (
                                <div
                                  className="flex w-full items-center justify-center"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <Checkbox
                                    aria-label={`${col.label} for row ${rowIdx + 1}`}
                                    checked={Boolean(rawValue)}
                                    disabled={!cellEditable}
                                    onCheckedChange={(checked) => {
                                      dispatchCommands([
                                        {
                                          type: 'patchCells',
                                          patches: [
                                            {
                                              rowId: row.id,
                                              colKey: col.key,
                                              value: checked === true,
                                            },
                                          ],
                                        },
                                      ]);
                                    }}
                                  />
                                </div>
                              ) : isEditing && col.type === 'select' && col.options ? (
                                <select
                                  autoFocus
                                  aria-label={col.label}
                                  value={draftInput}
                                  onChange={(e) => {
                                    commitActiveEdit(e.target.value);
                                    focusDomCell(coord);
                                  }}
                                  onBlur={() => commitActiveEdit()}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Escape') {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      cancelActiveEdit();
                                    }
                                  }}
                                  className="h-6 w-full rounded border border-input bg-background px-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                                >
                                  <option value="">—</option>
                                  {col.options.map((opt) => (
                                    <option key={opt} value={opt}>
                                      {opt}
                                    </option>
                                  ))}
                                </select>
                              ) : isEditing && col.type === 'link' ? (
                                <div className="relative w-full">
                                  <Input
                                    autoFocus
                                    aria-label={col.label}
                                    value={draftInput}
                                    onChange={(e) => setDraftInput(e.target.value)}
                                    onBlur={() => {
                                      // Delay slightly so click on link option fires first
                                      setTimeout(() => {
                                        if (
                                          editingCell?.rowId === row.id &&
                                          editingCell?.colKey === col.key
                                        ) {
                                          commitActiveEdit();
                                        }
                                      }, 120);
                                    }}
                                    onKeyDown={(e) => {
                                      if (e.key === 'ArrowDown' && linkOptions.length > 0) {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        setLinkHighlightIdx((i) =>
                                          Math.min(linkOptions.length - 1, i + 1)
                                        );
                                      } else if (e.key === 'ArrowUp' && linkOptions.length > 0) {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        setLinkHighlightIdx((i) => Math.max(0, i - 1));
                                      } else if (e.key === 'Enter') {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        const chosen = linkOptions[linkHighlightIdx];
                                        commitActiveEdit(chosen ? chosen.value : draftInput);
                                        moveFocusByOffset(1, 0, false);
                                      } else if (e.key === 'Escape') {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        cancelActiveEdit();
                                      } else if (e.key === 'Tab') {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        commitActiveEdit();
                                        moveFocusByOffset(0, e.shiftKey ? -1 : 1, false);
                                      }
                                    }}
                                    className="h-6 px-1.5 py-0 text-xs"
                                  />
                                  {(linkOptions.length > 0 || linkLoading) && (
                                    <div className="absolute left-0 top-full z-50 mt-1 max-h-48 w-56 overflow-auto rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md">
                                      {linkLoading ? (
                                        <div className="px-2 py-1.5 text-xs text-muted-foreground">
                                          Searching...
                                        </div>
                                      ) : (
                                        <ul role="listbox" aria-label={`${col.label} suggestions`}>
                                          {linkOptions.map((opt, optIdx) => (
                                            <li
                                              key={opt.value}
                                              role="option"
                                              aria-selected={optIdx === linkHighlightIdx}
                                            >
                                              <button
                                                type="button"
                                                onMouseDown={(e) => {
                                                  e.preventDefault();
                                                  commitActiveEdit(opt.value);
                                                  focusDomCell(coord);
                                                }}
                                                className={cn(
                                                  'flex w-full flex-col rounded-sm px-2 py-1 text-left text-xs',
                                                  optIdx === linkHighlightIdx
                                                    ? 'bg-muted text-foreground'
                                                    : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                                                )}
                                              >
                                                <span className="font-medium text-foreground">
                                                  {opt.value}
                                                </span>
                                                {opt.description && (
                                                  <span className="truncate text-[11px] text-muted-foreground">
                                                    {opt.description}
                                                  </span>
                                                )}
                                              </button>
                                            </li>
                                          ))}
                                        </ul>
                                      )}
                                    </div>
                                  )}
                                </div>
                              ) : isEditing ? (
                                <Input
                                  autoFocus
                                  type={col.type === 'date' ? 'date' : 'text'}
                                  aria-label={col.label}
                                  value={draftInput}
                                  onChange={(e) => setDraftInput(e.target.value)}
                                  onBlur={() => commitActiveEdit()}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      commitActiveEdit();
                                      moveFocusByOffset(1, 0, false);
                                    } else if (e.key === 'Escape') {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      cancelActiveEdit();
                                    } else if (e.key === 'Tab') {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      commitActiveEdit();
                                      moveFocusByOffset(0, e.shiftKey ? -1 : 1, false);
                                    }
                                  }}
                                  className={cn(
                                    'h-6 px-1.5 py-0 text-xs',
                                    isNumeric && 'text-right tabular-nums'
                                  )}
                                />
                              ) : (
                                <span className="truncate text-foreground">
                                  {formatGridDisplayValue(rawValue, col)}
                                </span>
                              )}
                            </div>

                            {isFillCorner && (
                              <span
                                data-testid="grid-fill-handle"
                                aria-hidden="true"
                                onPointerDown={(e) => {
                                  e.stopPropagation();
                                  e.preventDefault();
                                  isFillDraggingRef.current = true;
                                }}
                                className="absolute -bottom-1 -right-1 z-10 size-2.5 cursor-crosshair border border-background bg-primary"
                              />
                            )}
                          </td>
                        );
                      })}

                      {onRowOpen && (
                        <td role="gridcell" className="w-9 px-1 py-1 text-center">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={`Open ${row.id}`}
                            onClick={() => onRowOpen(row)}
                            className="size-6 text-muted-foreground hover:text-foreground"
                          >
                            <ExternalLink className="size-3.5" />
                          </Button>
                        </td>
                      )}
                    </tr>
                  );
                })}
                {gridPadBottom > 0 && (
                  <tr aria-hidden="true">
                    <td colSpan={gridColSpan} style={{ height: gridPadBottom, padding: 0, border: 0 }} />
                  </tr>
                )}
                </>
              )}
            </tbody>

            {hasSummaryFooter && visibleRowItems.length > 0 && (
              <tfoot className="sticky bottom-0 z-10 border-t border-border bg-muted/85 font-semibold backdrop-blur-sm">
                <tr role="row">
                  <td
                    role="gridcell"
                    className="border-r border-border px-2 py-2 text-center text-[10px] uppercase text-muted-foreground"
                  >
                    Σ
                  </td>
                  {gridState.columns.map((col) => {
                    const summaryVal = computeColumnSummary(
                      gridState.rows,
                      col,
                      pendingDeletedSet
                    );
                    const isNumeric = NUMERIC_TYPES.has(col.type) || col.summary === 'count';
                    return (
                      <td
                        key={col.key}
                        role="gridcell"
                        data-testid={col.summary ? `grid-summary-${col.key}` : undefined}
                        className={cn(
                          'border-r border-border px-2.5 py-2 last:border-r-0',
                          isNumeric && 'text-right tabular-nums'
                        )}
                      >
                        {summaryVal !== null ? (
                          <span className="text-foreground">
                            {col.summary !== 'sum' && (
                              <span className="mr-1 text-[10px] font-normal uppercase text-muted-foreground">
                                {col.summary}:
                              </span>
                            )}
                            {col.summary === 'count'
                              ? summaryVal.toLocaleString()
                              : formatGridDisplayValue(summaryVal, col)}
                          </span>
                        ) : null}
                      </td>
                    );
                  })}
                  {onRowOpen && <td role="gridcell" />}
                </tr>
              </tfoot>
            )}
          </table>
        )}
      </div>
    </div>
  );
};

export default EditableGrid;
