import type { z } from 'zod';
import type { GridCommandSchema } from './schema';

export type GridColumnType =
  | 'text'
  | 'number'
  | 'currency'
  | 'percent'
  | 'select'
  | 'date'
  | 'checkbox'
  | 'link'
  | 'formula';

export type GridSummaryType = 'sum' | 'avg' | 'count' | 'min' | 'max';

export interface GridColumnDef {
  key: string;
  label: string;
  type: GridColumnType;
  width?: number;
  editable?: boolean;
  required?: boolean;
  options?: readonly string[];
  linkDoctype?: string;
  formula?: string;
  summary?: GridSummaryType;
}

export interface GridRowData {
  id: string;
  parentId?: string | null;
  isGroup?: boolean;
  values: Record<string, unknown>;
  formulas?: Record<string, string>;
  meta?: Record<string, unknown>;
}

export interface GridCellCoord {
  rowId: string;
  colKey: string;
}

export interface GridSelectionRange {
  anchor: GridCellCoord;
  focus: GridCellCoord;
}

export interface GridAiCellDiff {
  previousValue: unknown;
  nextValue: unknown;
}

export interface GridAiRowDiff {
  rowId: string;
  status: 'added' | 'modified' | 'deleted';
  /** Snapshot of the row prior to the first pending AI mutation, enabling deterministic revert. */
  previousRow?: GridRowData;
  cellDiffs?: Record<string, GridAiCellDiff>;
}

export interface GridHistorySnapshot {
  columns: GridColumnDef[];
  rows: GridRowData[];
  dirtyRowIds: string[];
  deletedRowIds: string[];
  aiDiffs: Record<string, GridAiRowDiff>;
}

export interface EditableGridState {
  columns: GridColumnDef[];
  rows: GridRowData[];
  selection: GridSelectionRange | null;
  collapsedGroupIds: string[];
  dirtyRowIds: string[];
  deletedRowIds: string[];
  aiDiffs: Record<string, GridAiRowDiff>;
  history: {
    past: GridHistorySnapshot[];
    future: GridHistorySnapshot[];
  };
}

export interface GridValidationIssue {
  rowId: string;
  colKey?: string;
  message: string;
}

export interface GridLinkOption {
  value: string;
  description?: string;
}

export interface GridSavePayload {
  rows: GridRowData[];
  dirtyRows: GridRowData[];
  deletedRowIds: string[];
}

export interface GridDataAdapter {
  load?: () => Promise<{ columns?: GridColumnDef[]; rows: GridRowData[] }>;
  save?: (payload: GridSavePayload) => Promise<{ rows?: GridRowData[] } | void>;
  validate?: (
    rows: readonly GridRowData[],
    columns: readonly GridColumnDef[]
  ) => GridValidationIssue[] | Promise<GridValidationIssue[]>;
  searchLink?: (args: {
    doctype: string;
    query: string;
    rowId: string;
    colKey: string;
  }) => Promise<GridLinkOption[]>;
}

export interface GridAiSnapshot {
  columns: Array<{
    key: string;
    label: string;
    type: GridColumnType;
    formula?: string;
    summary?: GridSummaryType;
  }>;
  rowCount: number;
  selectedRowIds: string[];
  totals: Record<string, number>;
  dirtyCount: number;
  pendingAiDiffCount: number;
}

export type GridCommand = z.infer<typeof GridCommandSchema>;
