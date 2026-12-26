import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Copy, HelpCircle, Pencil, Plus, Table2, Trash2 } from 'lucide-react';
import type { DocField, DocTypeMeta, FieldRendererProps } from '../../core/types';
import {
    EditableGrid,
    type GridDataAdapter,
    type GridRowData,
} from '../../components/ui/editable-grid';
import { docFieldToGridColumn } from '../../lib/views/frappeGridAdapter';
import { ScriptRegistry } from '../../core/registry/ScriptRegistry';
import { getChildRowCdn } from '../../lib/scripts/scriptContext';
import {
    useOptionalFormDocPerms,
    useOptionalFormMetaBundle,
    useOptionalFormOverrides,
} from '../../store/formStore';
import {
    getPermissionSession,
    resolveFieldPermission,
    type PermissionContext,
} from '../../lib/perm/evaluate';
import { getFrappeApp } from '../../lib/frappe';
import { getFrappeClient } from '../../lib/api/client';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '../../components/ui/dialog';
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '../../components/ui/table';
import { FieldDispatcher } from './FieldDispatcher';
import { Skeleton } from '../../components/ui/skeleton';
import {
    Tooltip,
    TooltipContent,
    TooltipProvider,
    TooltipTrigger,
} from '../../components/ui/tooltip';

const NON_GRID_FIELDTYPES = new Set<DocField['fieldtype']>([
    'Section Break',
    'Column Break',
    'Tab Break',
    'HTML',
    'Button',
    'Heading',
    'Image',
]);

// Ported directly from Frappe Desk's `frappe/public/js/frappe/form/grid.js` (lines 12-36, 1526-1538).
const GRID_MIN_COLUMN_WIDTH = 60;
const GRID_MAX_COLUMN_WIDTH = 600;

const DEFAULT_COLUMN_WIDTHS: Partial<Record<DocField['fieldtype'], number>> = {
    Text: 200,
    'Small Text': 200,
    'Long Text': 200,
    Check: 60,
    Int: 110,
    Float: 115,
    Currency: 135,
    Percent: 115,
};

const LEGACY_COLSIZE_TO_PX: Record<number, number> = {
    1: 60,
    2: 100,
    3: 140,
    4: 200,
    5: 250,
    6: 300,
    7: 350,
    8: 400,
    9: 450,
    10: 500,
    11: 550,
    12: 600,
};

export interface GridViewColumnConfig {
    fieldname: string;
    columns?: number;
    width?: number;
}

export interface ResolvedGridColumn {
    field: DocField;
    widthPx: number;
}

/** Exact Desk `Grid.get_column_width(df)` precedence: `width` > `LEGACY_COLSIZE_TO_PX[columns]` > `DEFAULT_COLUMN_WIDTHS[fieldtype]` > `140`. */
export function getGridColumnWidth(df: DocField, explicitWidth?: number): number {
    const raw =
        (explicitWidth && explicitWidth > 0 ? explicitWidth : 0) ||
        (df.columns ? LEGACY_COLSIZE_TO_PX[Number(df.columns)] : 0) ||
        DEFAULT_COLUMN_WIDTHS[df.fieldtype] ||
        140;
    return Math.max(GRID_MIN_COLUMN_WIDTH, Math.min(GRID_MAX_COLUMN_WIDTH, Math.round(raw)));
}

/**
 * Mirrors Frappe Desk's `Grid.setup_visible_columns()` + `setup_user_defined_columns()`
 * (`frappe/public/js/frappe/form/grid.js:1474-1565`):
 *   1. If `user_settings.GridView[childDocType]` defines columns, honor that exact list, order & widths.
 *   2. Otherwise use visible `in_list_view` data fields (`!df.hidden && df.in_list_view`).
 *   3. Fall back to the first 5 visible editable fields only when none are marked `in_list_view`.
 */
export function resolveChildTableColumns(
    fields: readonly DocField[],
    gridViewColumns?: readonly GridViewColumnConfig[],
    permCtx?: PermissionContext
): { columns: ResolvedGridColumn[]; editableFields: DocField[] } {
    const isPermitted = (df: DocField): boolean =>
        !permCtx || resolveFieldPermission(df, permCtx).visible;

    const editableFields = fields.filter(
        (f) => !f.hidden && !NON_GRID_FIELDTYPES.has(f.fieldtype) && isPermitted(f)
    );

    if (Array.isArray(gridViewColumns) && gridViewColumns.length > 0) {
        const byName = new Map(fields.map((f) => [f.fieldname, f]));
        const configured: ResolvedGridColumn[] = [];
        for (const entry of gridViewColumns) {
            const df = byName.get(entry.fieldname);
            if (!df || df.hidden || NON_GRID_FIELDTYPES.has(df.fieldtype) || !isPermitted(df)) continue;
            const merged = entry.columns !== undefined ? { ...df, columns: entry.columns } : df;
            configured.push({
                field: merged,
                widthPx: getGridColumnWidth(merged, entry.width),
            });
        }
        if (configured.length > 0) {
            return { columns: configured, editableFields };
        }
    }

    const listFields = fields.filter(
        (f) => Boolean(f.in_list_view) && !f.hidden && !NON_GRID_FIELDTYPES.has(f.fieldtype) && isPermitted(f)
    );
    const chosen = listFields.length > 0 ? listFields : editableFields.slice(0, 5);
    return {
        columns: chosen.map((field) => ({ field, widthPx: getGridColumnWidth(field) })),
        editableFields,
    };
}

function extractGridViewColumns(
    userSettings: Record<string, unknown> | undefined,
    childDocType: string
): GridViewColumnConfig[] | undefined {
    const gridView = userSettings?.GridView;
    if (!gridView || typeof gridView !== 'object') return undefined;
    const raw = (gridView as Record<string, unknown>)[childDocType];
    if (!Array.isArray(raw)) return undefined;
    return raw.filter(
        (item): item is GridViewColumnConfig =>
            Boolean(item && typeof item === 'object' && typeof (item as { fieldname?: unknown }).fieldname === 'string')
    );
}

export const TableField: React.FC<FieldRendererProps<Record<string, unknown>[]>> = ({
    field,
    value = [],
    onChange,
    disabled,
    error,
    doc,
    frm,
}) => {
    const formOverrides = useOptionalFormOverrides();
    const formDocPerms = useOptionalFormDocPerms();
    const { childMetas: formChildMetas, userSettings: formUserSettings } = useOptionalFormMetaBundle();
    const permCtx = useMemo<PermissionContext>(
        () => ({ docperms: formDocPerms, ...getPermissionSession() }),
        [formDocPerms]
    );
    const [columns, setColumns] = useState<ResolvedGridColumn[]>([]);
    const [allEditableFields, setAllEditableFields] = useState<DocField[]>([]);
    const [loading, setLoading] = useState(false);
    const [selectedRows, setSelectedRows] = useState<Set<number>>(new Set());
    const [editingRowIndex, setEditingRowIndex] = useState<number | null>(null);
    const [sheetMode, setSheetMode] = useState(false);
    const childDocType = field.options;
    const isReadOnly = Boolean(disabled || field.read_only);
    const rows = Array.isArray(value) ? value : [];

    const bundledChildMeta = childDocType ? formChildMetas[childDocType] : undefined;
    const bundledGridViewCols = useMemo(
        () => (childDocType ? extractGridViewColumns(formUserSettings, childDocType) : undefined),
        [formUserSettings, childDocType]
    );

    const loadMeta = useCallback(async (targetDoctype: string, parentDoctype?: string) => {
        setLoading(true);
        try {
            let meta: DocTypeMeta | null = null;
            let gridViewColumns: GridViewColumnConfig[] | undefined;

            try {
                if (parentDoctype && parentDoctype !== targetDoctype) {
                    const parentRes = await getFrappeClient().getMeta(parentDoctype);
                    if (parentRes?.childMetas?.[targetDoctype]) {
                        meta = parentRes.childMetas[targetDoctype];
                    }
                    gridViewColumns = extractGridViewColumns(parentRes?.userSettings, targetDoctype);
                }
                if (!meta) {
                    const res = await getFrappeClient().getMeta(targetDoctype);
                    meta = res?.meta?.name === targetDoctype ? res.meta : res?.childMetas?.[targetDoctype] ?? res?.meta ?? null;
                    if (!gridViewColumns) {
                        gridViewColumns = extractGridViewColumns(res?.userSettings, targetDoctype);
                    }
                }
            } catch {
                // Fall back to legacy shim if a caller/test only mocks getFrappeApp.
            }
            if (!meta) {
                const legacy = await getFrappeApp().getMeta(targetDoctype);
                const docs = legacy?.docs ?? [];
                const matched = docs.find((d) => d.name === targetDoctype) ?? docs[0];
                if (matched) {
                    meta = matched as DocTypeMeta;
                }
            }
            if (meta?.fields) {
                const resolved = resolveChildTableColumns(meta.fields, gridViewColumns, permCtx);
                setAllEditableFields(resolved.editableFields);
                setColumns(resolved.columns);
            }
        } catch (error) {
            console.error(`Failed to load meta for ${targetDoctype}:`, error);
        } finally {
            setLoading(false);
        }
    }, [permCtx]);

    const parentDocType = frm?.doctype || (typeof doc?.doctype === 'string' ? doc.doctype : undefined);

    useEffect(() => {
        if (!childDocType) return;
        // Fast path matching Frappe Desk's `locals.DocType` bundle cache: reuse parent's bundled
        // childMeta + `user_settings.GridView` with zero extra network calls.
        if (bundledChildMeta?.fields) {
            const resolved = resolveChildTableColumns(bundledChildMeta.fields, bundledGridViewCols, permCtx);
            setAllEditableFields(resolved.editableFields);
            setColumns(resolved.columns);
            setLoading(false);
            return;
        }
        void loadMeta(childDocType, parentDocType);
    }, [childDocType, parentDocType, bundledChildMeta, bundledGridViewCols, permCtx, loadMeta]);

    const reindexRows = (nextRows: Record<string, unknown>[]): Record<string, unknown>[] =>
        nextRows.map((row, idx) => ({ ...row, idx: idx + 1 }));

    const resolveChildField = (col: DocField): DocField => {
        const override = formOverrides.get(`${field.fieldname}.${col.fieldname}`);
        return override ? { ...col, ...override } : col;
    };

    const triggerChildTableEvent = (
        nextRows: Record<string, unknown>[],
        eventName: string,
        cdn: string
    ) => {
        if (!frm || !childDocType) return;
        const deskAdapter = (frm as {
            deskAdapter?: {
                syncWorkingDocFromStore?: (d: Record<string, unknown>) => void;
                script_manager?: { trigger: (e: string, dt?: string, dn?: string) => Promise<void> };
            } | null;
        }).deskAdapter;
        deskAdapter?.syncWorkingDocFromStore?.({ ...frm.doc, [field.fieldname]: nextRows });
        void ScriptRegistry.executeFieldChange(frm.doctype, eventName, frm, childDocType, cdn);
        void deskAdapter?.script_manager?.trigger(eventName, childDocType, cdn);
    };

    const handleAddRow = () => {
        const parentName = doc?.name ? String(doc.name) : '';
        const parentType = doc?.doctype ? String(doc.doctype) : '';

        const newrow: Record<string, unknown> = {
            __islocal: 1,
            docstatus: 0,
            doctype: childDocType,
            parent: parentName,
            parenttype: parentType,
            parentfield: field.fieldname,
            idx: rows.length + 1,
        };
        const cdn = getChildRowCdn(newrow, rows.length);
        const nextRows = [...rows, newrow];
        onChange(nextRows);
        triggerChildTableEvent(nextRows, `${field.fieldname}_add`, cdn);
    };

    const handleDuplicateRow = (index: number) => {
        const source = rows[index];
        if (!source) return;
        const { name: _omitName, ...rest } = source;
        void _omitName;
        const copy: Record<string, unknown> = {
            ...rest,
            __islocal: 1,
            docstatus: 0,
        };
        const next = [...rows];
        next.splice(index + 1, 0, copy);
        onChange(reindexRows(next));
    };

    const handleDeleteRow = (index: number) => {
        const removed = rows[index];
        const next = reindexRows(rows.filter((_, i) => i !== index));
        setSelectedRows(new Set());
        if (editingRowIndex === index) setEditingRowIndex(null);
        const removedCdn = removed ? getChildRowCdn(removed, index) : '';
        onChange(next);
        if (removed) {
            triggerChildTableEvent(next, `${field.fieldname}_remove`, removedCdn);
        }
    };

    const handleDeleteSelected = () => {
        if (selectedRows.size === 0) return;
        const next = reindexRows(rows.filter((_, idx) => !selectedRows.has(idx)));
        setSelectedRows(new Set());
        setEditingRowIndex(null);
        onChange(next);
        if (frm) {
            triggerChildTableEvent(next, `${field.fieldname}_remove`, frm.docname);
        }
    };

    const handleCellChange = (rowIndex: number, fieldname: string, cellValue: unknown) => {
        const next = [...rows];
        const updatedRow = { ...next[rowIndex], [fieldname]: cellValue };
        next[rowIndex] = updatedRow;
        const cdn = getChildRowCdn(updatedRow, rowIndex);
        onChange(next);
        triggerChildTableEvent(next, fieldname, cdn);
    };

    const allSelected = rows.length > 0 && selectedRows.size === rows.length;
    const someSelected = selectedRows.size > 0 && selectedRows.size < rows.length;
    const selectAllState: boolean | 'indeterminate' = allSelected
        ? true
        : someSelected
          ? 'indeterminate'
          : false;

    const sheetGridColumns = useMemo(
        () =>
            columns.map(({ field: col, widthPx }) => {
                const resolved = resolveChildField(col);
                const colPerm = resolveFieldPermission(resolved, permCtx);
                return docFieldToGridColumn(resolved, {
                    width: widthPx,
                    editable: !isReadOnly && !resolved.read_only && colPerm.editable && !colPerm.masked,
                });
            }),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [columns, formOverrides, field.fieldname, isReadOnly, permCtx]
    );

    const sheetGridRows = useMemo<GridRowData[]>(
        () =>
            rows.map((row, idx) => {
                const id =
                    typeof row.name === 'string' && row.name
                        ? row.name
                        : `child-${field.fieldname}-${idx + 1}`;
                const values: Record<string, unknown> = {};
                for (const col of sheetGridColumns) {
                    const raw = row[col.key];
                    if (col.type === 'checkbox') {
                        values[col.key] = raw === 1 || raw === true || raw === '1';
                    } else {
                        values[col.key] =
                            raw ??
                            (col.type === 'number' || col.type === 'currency' || col.type === 'percent'
                                ? 0
                                : '');
                    }
                }
                return {
                    id,
                    values,
                    meta: { sourceIndex: idx },
                };
            }),
        [rows, sheetGridColumns, field.fieldname]
    );

    const sheetGridAdapter = useMemo<GridDataAdapter>(
        () => ({
            async searchLink({ doctype: targetDt, query }) {
                if (!targetDt) return [];
                try {
                    const opts = await getFrappeClient().searchLink({
                        doctype: targetDt,
                        txt: query,
                    });
                    return opts.map((o) => ({ value: o.value, description: o.description }));
                } catch {
                    return [];
                }
            },
        }),
        []
    );

    if (loading) {
        return <Skeleton className="h-40 w-full rounded-lg" />;
    }

    if (!childDocType) {
        return <div className="text-sm text-destructive">Child DocType not defined</div>;
    }

    const editingRow = editingRowIndex !== null ? rows[editingRowIndex] : null;
    const totalCols = columns.length + (isReadOnly ? 2 : 3);

    const handleSheetRowsChange = (nextGridRows: GridRowData[]) => {
        const parentName = doc?.name ? String(doc.name) : '';
        const parentType = doc?.doctype ? String(doc.doctype) : '';
        const existingById = new Map<string, Record<string, unknown>>();
        rows.forEach((row, idx) => {
            const id =
                typeof row.name === 'string' && row.name
                    ? row.name
                    : `child-${field.fieldname}-${idx + 1}`;
            existingById.set(id, row);
        });

        const nextChildRows: Record<string, unknown>[] = nextGridRows.map((gRow, idx) => {
            const base = existingById.get(gRow.id) ?? {
                __islocal: 1,
                docstatus: 0,
                doctype: childDocType,
                parent: parentName,
                parenttype: parentType,
                parentfield: field.fieldname,
            };
            const patched: Record<string, unknown> = {
                ...base,
                idx: idx + 1,
            };
            for (const col of sheetGridColumns) {
                if (col.key in gRow.values) {
                    const val = gRow.values[col.key];
                    patched[col.key] = col.type === 'checkbox' ? (val ? 1 : 0) : val;
                }
            }
            return patched;
        });

        onChange(nextChildRows);
        if (frm && nextChildRows.length > 0) {
            const lastIdx = nextChildRows.length - 1;
            const cdn = getChildRowCdn(nextChildRows[lastIdx], lastIdx);
            triggerChildTableEvent(nextChildRows, field.fieldname, cdn);
        }
    };

    return (
        <div
            className={
                error
                    ? 'overflow-hidden rounded-lg border border-destructive bg-card'
                    : 'overflow-hidden rounded-lg border bg-card'
            }
        >
            <div className="flex items-center justify-between gap-2 border-b bg-muted/40 px-3 py-2">
                <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-foreground">
                        {field.label || childDocType || field.fieldname}
                    </span>
                    <span className="text-xs tabular-nums text-muted-foreground">
                        ({rows.length})
                    </span>
                </div>
                <div className="flex items-center gap-1.5">
                    <Button
                        type="button"
                        variant={sheetMode ? 'secondary' : 'ghost'}
                        size="sm"
                        aria-pressed={sheetMode}
                        data-testid={`table-sheet-mode-${field.fieldname}`}
                        onClick={() => setSheetMode((prev) => !prev)}
                        className="h-7 gap-1 px-2 text-xs"
                    >
                        <Table2 className="size-3.5" />
                        <span>Sheet Mode</span>
                    </Button>
                    {!isReadOnly && !sheetMode && selectedRows.size > 0 && (
                        <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            onClick={handleDeleteSelected}
                            className="h-7 gap-1 px-2 text-xs"
                        >
                            <Trash2 className="size-3.5" />
                            Delete ({selectedRows.size})
                        </Button>
                    )}
                    {!isReadOnly && !sheetMode && (
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={handleAddRow}
                            className="h-7 gap-1 px-2.5 text-xs"
                        >
                            <Plus className="size-3.5" />
                            Add Row
                        </Button>
                    )}
                </div>
            </div>

            {sheetMode ? (
                <EditableGrid
                    columns={sheetGridColumns}
                    rows={sheetGridRows}
                    adapter={sheetGridAdapter}
                    readOnly={isReadOnly}
                    onRowsChange={handleSheetRowsChange}
                    className="rounded-none border-0 shadow-none"
                />
            ) : (
            <div className="overflow-x-auto">
                <Table>
                    <TableHeader className="bg-muted/30">
                        <TableRow className="hover:bg-muted/30">
                            {!isReadOnly && (
                                <TableHead className="h-9 w-9 px-2">
                                    <Checkbox
                                        aria-label={`Select all ${field.label || field.fieldname} rows`}
                                        checked={selectAllState}
                                        onCheckedChange={(checked) => {
                                            if (checked === true) {
                                                setSelectedRows(new Set(rows.map((_, i) => i)));
                                            } else {
                                                setSelectedRows(new Set());
                                            }
                                        }}
                                    />
                                </TableHead>
                            )}
                            <TableHead className="h-9 w-10 px-2 text-center text-xs">#</TableHead>
                            {columns.map(({ field: col, widthPx }) => (
                                <TableHead
                                    key={col.fieldname}
                                    style={{ minWidth: `${widthPx}px` }}
                                    className="h-9 whitespace-nowrap text-xs"
                                >
                                    <div className="flex items-center gap-1">
                                        <span>{col.label || col.fieldname}</span>
                                        {!!col.reqd && <span className="text-destructive">*</span>}
                                        {col.description && (
                                            <TooltipProvider delayDuration={200}>
                                                <Tooltip>
                                                    <TooltipTrigger asChild>
                                                        <HelpCircle className="size-3.5 cursor-help text-muted-foreground hover:text-foreground" />
                                                    </TooltipTrigger>
                                                    <TooltipContent className="max-w-[250px] whitespace-normal">
                                                        <p className="text-xs">{col.description}</p>
                                                    </TooltipContent>
                                                </Tooltip>
                                            </TooltipProvider>
                                        )}
                                    </div>
                                </TableHead>
                            ))}
                            <TableHead className="h-9 min-w-[96px] whitespace-nowrap text-right text-xs">Actions</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {rows.map((row, rowIndex) => {
                            const isChecked = selectedRows.has(rowIndex);
                            return (
                                <TableRow
                                    key={String(row.name || rowIndex)}
                                    data-state={isChecked ? 'selected' : undefined}
                                >
                                    {!isReadOnly && (
                                        <TableCell className="w-9 px-2 py-2">
                                            <Checkbox
                                                aria-label={`Select row ${rowIndex + 1}`}
                                                checked={isChecked}
                                                onCheckedChange={(checked) => {
                                                    setSelectedRows((prev) => {
                                                        const next = new Set(prev);
                                                        if (checked === true) next.add(rowIndex);
                                                        else next.delete(rowIndex);
                                                        return next;
                                                    });
                                                }}
                                            />
                                        </TableCell>
                                    )}
                                    <TableCell className="w-10 px-2 py-2 text-center text-xs tabular-nums text-muted-foreground">
                                        {rowIndex + 1}
                                    </TableCell>
                                    {columns.map(({ field: col, widthPx }) => (
                                        <TableCell
                                            key={col.fieldname}
                                            style={{ minWidth: `${widthPx}px` }}
                                            className="p-2"
                                        >
                                            <FieldDispatcher
                                                field={resolveChildField(col)}
                                                value={row[col.fieldname]}
                                                onChange={(val) => handleCellChange(rowIndex, col.fieldname, val)}
                                                doctype={childDocType}
                                                disabled={isReadOnly}
                                                hideLabel={true}
                                                doc={row}
                                                frm={frm}
                                            />
                                        </TableCell>
                                    ))}
                                    <TableCell className="w-24 px-2 py-2 text-right">
                                        <div className="inline-flex items-center justify-end gap-0.5">
                                            {allEditableFields.length > columns.length && (
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="icon"
                                                    aria-label={`Edit row ${rowIndex + 1}`}
                                                    title="Edit all fields"
                                                    className="size-7 text-muted-foreground hover:text-foreground"
                                                    onClick={() => setEditingRowIndex(rowIndex)}
                                                >
                                                    <Pencil className="size-3.5" />
                                                </Button>
                                            )}
                                            {!isReadOnly && (
                                                <>
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="icon"
                                                        aria-label={`Duplicate row ${rowIndex + 1}`}
                                                        title="Duplicate row"
                                                        className="size-7 text-muted-foreground hover:text-foreground"
                                                        onClick={() => handleDuplicateRow(rowIndex)}
                                                    >
                                                        <Copy className="size-3.5" />
                                                    </Button>
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="icon"
                                                        aria-label={`Delete row ${rowIndex + 1}`}
                                                        title="Delete row"
                                                        className="size-7 text-muted-foreground hover:text-destructive"
                                                        onClick={() => handleDeleteRow(rowIndex)}
                                                    >
                                                        <Trash2 className="size-3.5" />
                                                    </Button>
                                                </>
                                            )}
                                        </div>
                                    </TableCell>
                                </TableRow>
                            );
                        })}
                        {rows.length === 0 && (
                            <TableRow className="hover:bg-transparent">
                                <TableCell colSpan={totalCols} className="h-24 text-center">
                                    <div className="flex flex-col items-center justify-center gap-1.5 text-muted-foreground">
                                        <span className="text-sm">No rows yet</span>
                                        {!isReadOnly && (
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                onClick={handleAddRow}
                                                className="h-7 gap-1 text-xs"
                                            >
                                                <Plus className="size-3.5" />
                                                Add first row
                                            </Button>
                                        )}
                                    </div>
                                </TableCell>
                            </TableRow>
                        )}
                    </TableBody>
                </Table>
            </div>
            )}

            {editingRow && editingRowIndex !== null && (
                <Dialog
                    open={editingRowIndex !== null}
                    onOpenChange={(open) => {
                        if (!open) setEditingRowIndex(null);
                    }}
                >
                    <DialogContent className="sm:max-w-2xl">
                        <DialogHeader>
                            <DialogTitle>
                                {field.label || childDocType} — Row #{editingRowIndex + 1}
                            </DialogTitle>
                            <DialogDescription>
                                Edit all fields for this {childDocType} line item.
                            </DialogDescription>
                        </DialogHeader>
                        <div className="grid max-h-[60vh] grid-cols-1 gap-4 overflow-y-auto pr-1 sm:grid-cols-2">
                            {allEditableFields.map((col) => (
                                <FieldDispatcher
                                    key={col.fieldname}
                                    field={resolveChildField(col)}
                                    value={editingRow[col.fieldname]}
                                    onChange={(val) =>
                                        handleCellChange(editingRowIndex, col.fieldname, val)
                                    }
                                    doctype={childDocType}
                                    disabled={isReadOnly}
                                    doc={editingRow}
                                    frm={frm}
                                />
                            ))}
                        </div>
                        <DialogFooter>
                            <Button
                                type="button"
                                size="sm"
                                onClick={() => setEditingRowIndex(null)}
                            >
                                Done
                            </Button>
                        </DialogFooter>
                    </DialogContent>
                </Dialog>
            )}
        </div>
    );
};
