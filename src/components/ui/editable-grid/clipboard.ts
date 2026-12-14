// Native Excel / Google Sheets TSV clipboard serializer, parser, and column type coercer.

import type { GridColumnDef, GridRowData, GridSelectionRange } from './types';
import { toNumeric } from './formula';

/** Resolves rectangular row/column index bounds for a `GridSelectionRange`. */
export function resolveSelectionBounds(
  rows: readonly GridRowData[],
  columns: readonly GridColumnDef[],
  selection: GridSelectionRange | null
): { minRow: number; maxRow: number; minCol: number; maxCol: number } | null {
  if (!selection || rows.length === 0 || columns.length === 0) return null;

  const r1 = rows.findIndex((r) => r.id === selection.anchor.rowId);
  const r2 = rows.findIndex((r) => r.id === selection.focus.rowId);
  const c1 = columns.findIndex((c) => c.key === selection.anchor.colKey);
  const c2 = columns.findIndex((c) => c.key === selection.focus.colKey);

  if (r1 < 0 || r2 < 0 || c1 < 0 || c2 < 0) return null;

  return {
    minRow: Math.min(r1, r2),
    maxRow: Math.max(r1, r2),
    minCol: Math.min(c1, c2),
    maxCol: Math.max(c1, c2),
  };
}

function escapeTsvCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'boolean') return val ? 'TRUE' : 'FALSE';
  const str = String(val);
  if (str.includes('\t') || str.includes('\n') || str.includes('\r') || str.includes('"')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/** Serializes the selected rectangular grid range to Excel/Google Sheets compatible TSV. */
export function serializeRangeToTsv(
  rows: readonly GridRowData[],
  columns: readonly GridColumnDef[],
  selection: GridSelectionRange | null
): string {
  const bounds = resolveSelectionBounds(rows, columns, selection);
  if (!bounds) return '';

  const lines: string[] = [];
  for (let r = bounds.minRow; r <= bounds.maxRow; r += 1) {
    const row = rows[r];
    const cells: string[] = [];
    for (let c = bounds.minCol; c <= bounds.maxCol; c += 1) {
      const col = columns[c];
      cells.push(escapeTsvCell(row.values[col.key]));
    }
    lines.push(cells.join('\t'));
  }
  return lines.join('\n');
}

/**
 * Parses clipboard TSV text (from Excel, Numbers, Google Sheets, or plain tab-delimited text)
 * into a 2D string matrix, supporting RFC-4180 quoted multi-line cells and stripping Excel's
 * trailing newline.
 */
export function parseTsvToMatrix(tsv: string): string[][] {
  if (!tsv) return [];

  const normalized = tsv.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const trimmedTrailing = normalized.endsWith('\n') ? normalized.slice(0, -1) : normalized;
  if (!trimmedTrailing) return [];

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;
  let i = 0;

  while (i < trimmedTrailing.length) {
    const ch = trimmedTrailing[i];

    if (inQuotes) {
      if (ch === '"') {
        if (trimmedTrailing[i + 1] === '"') {
          currentCell += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      currentCell += ch;
      i += 1;
      continue;
    }

    if (ch === '"' && currentCell.length === 0) {
      inQuotes = true;
      i += 1;
      continue;
    }

    if (ch === '\t') {
      currentRow.push(currentCell);
      currentCell = '';
      i += 1;
      continue;
    }

    if (ch === '\n') {
      currentRow.push(currentCell);
      rows.push(currentRow);
      currentRow = [];
      currentCell = '';
      i += 1;
      continue;
    }

    currentCell += ch;
    i += 1;
  }

  currentRow.push(currentCell);
  rows.push(currentRow);
  return rows;
}

/** Coerces a raw pasted or edited value into the target column's canonical representation. */
export function coerceCellInput(
  raw: unknown,
  col: GridColumnDef
): { value: unknown; formula?: string | null } {
  if (typeof raw === 'string' && raw.trim().startsWith('=')) {
    return {
      value: 0,
      formula: raw.trim(),
    };
  }

  switch (col.type) {
    case 'number':
    case 'currency':
    case 'percent': {
      if (raw === '' || raw === null || raw === undefined) {
        return { value: 0, formula: null };
      }
      return { value: toNumeric(raw), formula: null };
    }
    case 'checkbox': {
      if (typeof raw === 'boolean') return { value: raw, formula: null };
      if (typeof raw === 'number') return { value: raw !== 0, formula: null };
      const norm = String(raw ?? '')
        .trim()
        .toLowerCase();
      return {
        value: norm === 'true' || norm === '1' || norm === 'yes' || norm === 'y' || norm === '✓',
        formula: null,
      };
    }
    case 'date': {
      if (raw === null || raw === undefined || raw === '') return { value: '', formula: null };
      const str = String(raw).trim();
      if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
        return { value: str.slice(0, 10), formula: null };
      }
      const parsed = new Date(str);
      if (!Number.isNaN(parsed.getTime())) {
        return { value: parsed.toISOString().slice(0, 10), formula: null };
      }
      return { value: str, formula: null };
    }
    case 'select': {
      const str = raw === null || raw === undefined ? '' : String(raw).trim();
      if (col.options && col.options.length > 0 && str) {
        const caseMatch = col.options.find((opt) => opt.toLowerCase() === str.toLowerCase());
        if (caseMatch) return { value: caseMatch, formula: null };
      }
      return { value: str, formula: null };
    }
    case 'formula': {
      if (typeof raw === 'number') return { value: raw, formula: null };
      return { value: toNumeric(raw), formula: null };
    }
    case 'link':
    case 'text':
    default: {
      return {
        value: raw === null || raw === undefined ? '' : String(raw),
        formula: null,
      };
    }
  }
}
