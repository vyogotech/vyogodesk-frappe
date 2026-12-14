import type {
  DocField,
  DocPerm,
  DocTypeMeta,
  Document,
  FrappeFieldType,
  FrappeFilter,
} from '../../core/types';
import type { ListFilter } from '../../controllers/ListController';
import { getFrappeClient, type FrappeClient } from '../api/client';
import { resolveListColumns } from '../listColumns';
import {
  getPermissionSession,
  resolveFieldPermission,
  type PermissionContext,
} from '../perm/evaluate';
import type {
  GridColumnDef,
  GridColumnType,
  GridDataAdapter,
  GridRowData,
} from '../../components/ui/editable-grid';

const NON_DATA_FIELDTYPES = new Set<FrappeFieldType>([
  'Section Break',
  'Column Break',
  'Tab Break',
  'Heading',
  'Table',
  'Table MultiSelect',
  'HTML',
  'HTML Editor',
  'Button',
  'Password',
  'Image',
  'Attach',
  'Attach Image',
  'Signature',
  'Geolocation',
  'Barcode',
]);

function parseSelectOptions(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

/** Maps a Frappe `DocField` into a `GridColumnDef`. */
export function docFieldToGridColumn(
  field: DocField,
  overrides?: Partial<GridColumnDef>
): GridColumnDef {
  let type: GridColumnType = 'text';
  let summary: GridColumnDef['summary'];

  switch (field.fieldtype) {
    case 'Currency':
      type = 'currency';
      summary = 'sum';
      break;
    case 'Percent':
      type = 'percent';
      break;
    case 'Int':
    case 'Long Int':
    case 'Float':
    case 'Rating':
    case 'Duration':
      type = 'number';
      break;
    case 'Check':
      type = 'checkbox';
      break;
    case 'Date':
    case 'Datetime':
      type = 'date';
      break;
    case 'Select':
      type = 'select';
      break;
    case 'Link':
      type = 'link';
      break;
    default:
      type = 'text';
      break;
  }

  return {
    key: field.fieldname,
    label: field.label?.trim() || field.fieldname,
    type,
    editable: !field.read_only,
    required: Boolean(field.reqd),
    ...(type === 'select' ? { options: parseSelectOptions(field.options) } : {}),
    ...(type === 'link' && field.options ? { linkDoctype: field.options } : {}),
    ...(summary ? { summary } : {}),
    ...overrides,
  };
}

/** Derives `GridColumnDef[]` from a `DocTypeMeta` and optional explicit column list. */
export function deriveGridColumnsFromMeta(
  meta: DocTypeMeta | null,
  explicitColumns?: readonly string[],
  options?: { includeNameColumn?: boolean; readOnly?: boolean; docperms?: readonly DocPerm[] }
): GridColumnDef[] {
  const includeName = options?.includeNameColumn ?? true;
  const forceReadOnly = options?.readOnly ?? false;
  const permCtx: PermissionContext | undefined = options?.docperms
    ? { docperms: options.docperms, ...getPermissionSession() }
    : undefined;
  const fields = meta?.fields ?? [];
  const fieldByName = new Map(fields.map((f) => [f.fieldname, f]));

  const resolvedKeys =
    explicitColumns && explicitColumns.length > 0
      ? [...explicitColumns]
      : resolveListColumns(meta, null, permCtx);

  const columns: GridColumnDef[] = [];

  if (includeName) {
    columns.push({
      key: 'name',
      label: 'ID',
      type: 'text',
      width: 150,
      editable: false,
    });
  }

  const seen = new Set<string>(includeName ? ['name'] : []);

  for (const key of resolvedKeys) {
    if (seen.has(key) || key === 'docstatus') continue;
    const df = fieldByName.get(key);
    if (df) {
      if (df.hidden || NON_DATA_FIELDTYPES.has(df.fieldtype)) continue;
      const fieldPerm = permCtx ? resolveFieldPermission(df, permCtx) : null;
      if (fieldPerm && !fieldPerm.visible) continue;
      seen.add(key);
      const colReadOnly = forceReadOnly || (fieldPerm ? !fieldPerm.editable || fieldPerm.masked : false);
      columns.push(
        docFieldToGridColumn(df, colReadOnly ? { editable: false } : undefined)
      );
    } else if (key === 'status' || key === 'modified' || key === 'creation') {
      seen.add(key);
      columns.push({
        key,
        label: key === 'status' ? 'Status' : key === 'modified' ? 'Modified' : 'Created',
        type: key === 'status' ? 'text' : 'date',
        editable: false,
      });
    }
  }

  // Fallback to first 6 editable data fields when list columns yielded none
  if (columns.length <= (includeName ? 1 : 0)) {
    for (const df of fields) {
      if (seen.has(df.fieldname) || df.hidden || NON_DATA_FIELDTYPES.has(df.fieldtype)) {
        continue;
      }
      const fieldPerm = permCtx ? resolveFieldPermission(df, permCtx) : null;
      if (fieldPerm && !fieldPerm.visible) continue;
      seen.add(df.fieldname);
      const colReadOnly = forceReadOnly || (fieldPerm ? !fieldPerm.editable || fieldPerm.masked : false);
      columns.push(
        docFieldToGridColumn(df, colReadOnly ? { editable: false } : undefined)
      );
      if (columns.length >= (includeName ? 7 : 6)) break;
    }
  }

  return columns;
}

function normalizeFrappeFilters(
  filters?: readonly ListFilter[] | readonly FrappeFilter[]
): FrappeFilter[] {
  if (!filters || filters.length === 0) return [];
  const out: FrappeFilter[] = [];
  for (const entry of filters) {
    if (Array.isArray(entry)) {
      out.push(entry as FrappeFilter);
    } else {
      const lf = entry as ListFilter;
      out.push([lf.fieldname, lf.operator, lf.value]);
    }
  }
  return out;
}

function isUnsavedRowId(id: string, row?: GridRowData): boolean {
  if (row?.meta?.isNew === true) return true;
  return id.startsWith('new-') || id.startsWith('row-');
}

export interface FrappeDocTypeGridAdapterOptions {
  doctype: string;
  meta?: DocTypeMeta | null;
  docperms?: readonly DocPerm[];
  columns?: readonly string[];
  filters?: readonly ListFilter[] | readonly FrappeFilter[];
  pageLength?: number;
  orderBy?: string;
  readOnly?: boolean;
  client?: FrappeClient;
  onSaved?: () => void;
}

/**
 * Default Frappe metadata-driven `GridDataAdapter` for any DocType:
 * - Derives `GridColumnDef[]` from `DocTypeMeta`
 * - Wires `searchLink` to `frappe.desk.search.search_link` via `FrappeClient.searchLink`
 * - Batch-persists inserts, updates, and deletes via `FrappeClient`
 */
export function createFrappeDocTypeGridAdapter(
  options: FrappeDocTypeGridAdapterOptions
): GridDataAdapter {
  const getClient = (): FrappeClient => options.client ?? getFrappeClient();

  let cachedMeta: DocTypeMeta | null = options.meta ?? null;
  let cachedDocPerms: readonly DocPerm[] = options.docperms ?? [];
  let cachedColumns: GridColumnDef[] | null = cachedMeta
    ? deriveGridColumnsFromMeta(cachedMeta, options.columns, {
        includeNameColumn: true,
        readOnly: options.readOnly,
        docperms: cachedDocPerms,
      })
    : null;

  const ensureMetaAndColumns = async (): Promise<{
    meta: DocTypeMeta | null;
    columns: GridColumnDef[];
  }> => {
    if (!cachedMeta) {
      try {
        const res = await getClient().getMeta(options.doctype);
        cachedMeta = res.meta;
        cachedDocPerms = res.docperms ?? [];
      } catch {
        cachedMeta = null;
      }
    }
    if (!cachedColumns) {
      cachedColumns = deriveGridColumnsFromMeta(cachedMeta, options.columns, {
        includeNameColumn: true,
        readOnly: options.readOnly,
        docperms: cachedDocPerms,
      });
    }
    return { meta: cachedMeta, columns: cachedColumns };
  };

  return {
    async load() {
      const client = getClient();
      const { meta, columns } = await ensureMetaAndColumns();
      const fieldSet = new Set<string>(['name']);
      for (const col of columns) {
        fieldSet.add(col.key);
      }

      const treeParentField =
        meta?.is_tree
          ? meta.fields.find(
              (f) => f.fieldtype === 'Link' && f.options === options.doctype && f.fieldname.startsWith('parent_')
            )?.fieldname
          : undefined;

      if (treeParentField) {
        fieldSet.add(treeParentField);
        fieldSet.add('is_group');
      }

      const { rows: rawRecords } = await client.getList<Record<string, unknown>>({
        doctype: options.doctype,
        fields: Array.from(fieldSet),
        filters: normalizeFrappeFilters(options.filters),
        pageLength: options.pageLength ?? 100,
        orderBy: options.orderBy ?? 'modified desc',
      });

      const rows: GridRowData[] = rawRecords.map((rec, idx) => {
        const id = typeof rec.name === 'string' && rec.name ? rec.name : `row-${idx + 1}`;
        const values: Record<string, unknown> = {};
        for (const col of columns) {
          const val = rec[col.key];
          if (col.type === 'checkbox') {
            values[col.key] = val === 1 || val === true || val === '1';
          } else {
            values[col.key] = val ?? (col.type === 'number' || col.type === 'currency' || col.type === 'percent' ? 0 : '');
          }
        }
        return {
          id,
          ...(treeParentField && typeof rec[treeParentField] === 'string' && rec[treeParentField]
            ? { parentId: String(rec[treeParentField]) }
            : {}),
          ...(rec.is_group === 1 || rec.is_group === true ? { isGroup: true } : {}),
          values,
          meta: { isNew: false },
        };
      });

      return { columns, rows };
    },

    async searchLink({ doctype, query }) {
      if (!doctype) return [];
      const results = await getClient().searchLink({
        doctype,
        txt: query,
      });
      return results.map((opt) => ({
        value: opt.value,
        description: opt.description,
      }));
    },

    async save({ rows, dirtyRows, deletedRowIds }) {
      const client = getClient();
      const { columns } = await ensureMetaAndColumns();
      const editableCols = columns.filter((c) => c.editable !== false && c.key !== 'name');

      // 1. Persist deletions for saved server records
      for (const delId of deletedRowIds) {
        if (!isUnsavedRowId(delId)) {
          await client.deleteDoc(options.doctype, delId);
        }
      }

      // 2. Persist inserts & field updates
      const idRemap = new Map<string, GridRowData>();

      for (const row of dirtyRows) {
        const payload: Record<string, unknown> = {};
        for (const col of editableCols) {
          const val = row.values[col.key];
          payload[col.key] = col.type === 'checkbox' ? (val ? 1 : 0) : val;
        }

        if (isUnsavedRowId(row.id, row)) {
          const created = await client.call<Document>('frappe.client.insert', {
            doc: {
              doctype: options.doctype,
              ...payload,
            },
          });
          const savedName = typeof created?.name === 'string' && created.name ? created.name : row.id;
          idRemap.set(row.id, {
            ...row,
            id: savedName,
            values: {
              ...row.values,
              name: savedName,
            },
            meta: { ...row.meta, isNew: false },
          });
        } else if (Object.keys(payload).length > 0) {
          await client.call('frappe.client.set_value', {
            doctype: options.doctype,
            name: row.id,
            fieldname: payload,
          });
        }
      }

      options.onSaved?.();

      const updatedRows = rows.map((r) => idRemap.get(r.id) ?? r);
      return { rows: updatedRows };
    },
  };
}
