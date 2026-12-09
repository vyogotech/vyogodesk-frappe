/**
 * Native React/shadcn host for `frappe.ui.Dialog` and `frappe.prompt` instances opened by
 * Desk client scripts and app bundles (`erpnext.bundle.js`, `meta.__js`, `meta.__list_js`).
 */

import React, { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Button } from './ui/button';
import { Checkbox } from './ui/checkbox';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Badge } from './ui/badge';
import { Skeleton } from './ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table';
import { Loader2, Search } from 'lucide-react';
import type { DocField, DocTypeMeta, FrappeFilter, FrappeFilterOperator } from '../core/types';
import { getFrappeClient } from '../lib/api/client';
import { formatDate } from '../lib/format/formatDate';
import { formatNumber } from '../lib/format/formatNumber';
import { createFormStore, FormStoreProvider } from '../store/formStore';
import { FieldDispatcher } from '../views/fields/FieldDispatcher';
import {
  deskDialogStore,
  deskMultiSelectStore,
  normalizeMultiSelectSetters,
  type DeskDialogSnapshot,
  type DeskMultiSelectDialogSnapshot,
} from '../lib/deskRuntime';

const SIZE_CLASSES: Record<string, string> = {
  small: 'sm:max-w-md',
  large: 'sm:max-w-3xl',
  'extra-large': 'sm:max-w-5xl',
};

const LAYOUT_FIELDTYPES = new Set(['Section Break', 'Column Break', 'Tab Break']);

const SingleDeskDialog: React.FC<{ dialog: DeskDialogSnapshot }> = ({ dialog }) => {
  // Each dialog gets its own isolated FormStoreProvider so FieldDispatcher hooks resolve cleanly.
  const dialogFormStore = useMemo(
    () =>
      createFormStore({
        name: dialog.id,
        doctype: 'Dialog',
        ...dialog.values,
      }),
    [dialog.id, dialog.values],
  );

  const widthClass = (dialog.size && SIZE_CLASSES[dialog.size]) || 'sm:max-w-lg';

  return (
    <Dialog
      open={dialog.open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          deskDialogStore.dismiss(dialog.id);
        }
      }}
    >
      <DialogContent className={widthClass}>
        <DialogHeader>
          <DialogTitle>{dialog.title}</DialogTitle>
        </DialogHeader>

        <FormStoreProvider value={dialogFormStore}>
          <div className="space-y-4 max-h-[65vh] overflow-y-auto py-2 pr-1">
            {dialog.fields.map((field, index) => {
              const override = dialog.overrides.get(field.fieldname);
              const mergedField = { ...field, ...override } as DocField;
              const fieldKey = field.fieldname || `${field.fieldtype}-${index}`;

              if (mergedField.hidden) return null;

              if (field.fieldtype === 'Section Break') {
                return mergedField.label ? (
                  <div key={fieldKey} className="border-t pt-3 text-sm font-semibold text-foreground">
                    {mergedField.label}
                  </div>
                ) : (
                  <div key={fieldKey} className="border-t my-2" />
                );
              }

              if (LAYOUT_FIELDTYPES.has(field.fieldtype)) {
                return null;
              }

              if (field.fieldtype === 'HTML') {
                return (
                  <div
                    key={fieldKey}
                    className="text-sm text-muted-foreground whitespace-pre-wrap"
                  >
                    {String(mergedField.options ?? '')
                      .replace(/<[^>]*>/g, ' ')
                      .replace(/\s+/g, ' ')
                      .trim()}
                  </div>
                );
              }

              return (
                <FieldDispatcher
                  key={fieldKey}
                  field={mergedField}
                  doctype="Dialog"
                  value={dialog.values[field.fieldname]}
                  doc={dialog.values}
                  onChange={(val) => {
                    dialogFormStore.getState().setValue(field.fieldname, val);
                    deskDialogStore.updateFieldValue(dialog.id, field.fieldname, val);
                  }}
                />
              );
            })}
          </div>
        </FormStoreProvider>

        <DialogFooter>
          {dialog.secondaryActionLabel && (
            <Button
              type="button"
              variant="outline"
              onClick={() => deskDialogStore.invokeSecondary(dialog.id)}
            >
              {dialog.secondaryActionLabel}
            </Button>
          )}
          <Button
            type="button"
            disabled={dialog.primaryDisabled}
            onClick={() => deskDialogStore.invokePrimary(dialog.id)}
          >
            {dialog.primaryActionLabel || 'Submit'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/** Converts Desk `get_query().filters` (dict or tuple array) into `FrappeFilter[]`. */
function normalizeQueryFilters(raw: unknown): FrappeFilter[] {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    const out: FrappeFilter[] = [];
    for (const entry of raw) {
      if (!Array.isArray(entry)) continue;
      if (entry.length === 4 && typeof entry[1] === 'string' && typeof entry[2] === 'string') {
        out.push([entry[1], entry[2] as FrappeFilterOperator, entry[3]]);
      } else if (entry.length === 3 && typeof entry[0] === 'string' && typeof entry[1] === 'string') {
        out.push([entry[0], entry[1] as FrappeFilterOperator, entry[2]]);
      }
    }
    return out;
  }
  if (typeof raw === 'object') {
    const out: FrappeFilter[] = [];
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (v === undefined || v === null || v === '') continue;
      if (Array.isArray(v) && v.length >= 2 && typeof v[0] === 'string') {
        out.push([k, v[0] as FrappeFilterOperator, v[1]]);
      } else {
        out.push([k, '=', v]);
      }
    }
    return out;
  }
  return [];
}

interface ChildSelectionRow {
  childName: string;
  parentName: string;
  data: Record<string, unknown>;
}

const SingleMultiSelectDialog: React.FC<{ snapshot: DeskMultiSelectDialogSnapshot }> = ({ snapshot }) => {
  const { id, options, open } = snapshot;
  const doctype = options.doctype;
  const setterDefs = useMemo(
    () => normalizeMultiSelectSetters(options.setters, options.read_only_setters),
    [options.setters, options.read_only_setters],
  );
  const setterKeys = useMemo(() => setterDefs.map((s) => s.fieldname), [setterDefs]);
  const setterLabelByName = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of setterDefs) {
      if (s.label) map.set(s.fieldname, s.label);
    }
    return map;
  }, [setterDefs]);

  const [meta, setMeta] = useState<DocTypeMeta | null>(null);
  const [searchText, setSearchText] = useState('');
  const [setterValues, setSetterValues] = useState<Record<string, unknown>>(() => {
    const init: Record<string, unknown> = {};
    for (const s of setterDefs) {
      if (s.defaultValue !== undefined && s.defaultValue !== null) {
        init[s.fieldname] = s.defaultValue;
      }
    }
    return init;
  });
  const [dataValues, setDataValues] = useState<Record<string, unknown>>(() => {
    const init: Record<string, unknown> = {};
    for (const df of options.data_fields ?? []) {
      if (df.fieldname && df.default !== undefined) init[df.fieldname] = df.default;
    }
    return init;
  });
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [pageLength, setPageLength] = useState(20);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedNames, setSelectedNames] = useState<Set<string>>(new Set());

  // Optional child-item selection mode (`allow_child_item_selection: true`)
  const canSelectChildren = Boolean(options.allow_child_item_selection && options.child_fieldname);
  const [selectChildrenMode, setSelectChildrenMode] = useState(false);
  const [childRows, setChildRows] = useState<ChildSelectionRow[]>([]);
  const [selectedChildNames, setSelectedChildNames] = useState<Set<string>>(new Set());
  const [loadingChildren, setLoadingChildren] = useState(false);

  const filterFormStore = useMemo(
    () =>
      createFormStore({
        name: `${id}-filters`,
        doctype,
        ...setterValues,
        ...dataValues,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [id, doctype],
  );

  useEffect(() => {
    let cancelled = false;
    getFrappeClient()
      .getMeta(doctype)
      .then(({ meta: loadedMeta }) => {
        if (!cancelled) setMeta(loadedMeta);
      })
      .catch(() => {
        if (!cancelled) setMeta(null);
      });
    return () => {
      cancelled = true;
    };
  }, [doctype]);

  const fieldByName = useMemo(() => {
    const map = new Map<string, DocField>();
    for (const f of meta?.fields ?? []) {
      map.set(f.fieldname, f);
    }
    return map;
  }, [meta]);

  const displayColumns = useMemo(() => {
    if (options.columns && options.columns.length > 0) {
      return options.columns.filter((c) => c !== 'name');
    }
    const cols: string[] = [];
    for (const key of setterKeys) {
      if (key !== 'name' && !cols.includes(key)) cols.push(key);
    }
    const preferredExtras = [
      options.date_field,
      meta?.title_field,
      'transaction_date',
      'posting_date',
      'status',
      'grand_total',
    ];
    for (const candidate of preferredExtras) {
      if (!candidate || candidate === 'name' || cols.includes(candidate)) continue;
      if (fieldByName.has(candidate)) {
        cols.push(candidate);
      }
      if (cols.length >= 4) break;
    }
    return cols;
  }, [options.columns, options.date_field, setterKeys, meta?.title_field, fieldByName]);

  const loadRecords = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const querySpec = options.get_query?.();
      const filters: FrappeFilter[] = normalizeQueryFilters(querySpec?.filters);

      for (const setter of setterDefs) {
        const key = setter.fieldname;
        const val = setterValues[key];
        if (val === undefined || val === null || String(val).trim() === '') continue;
        // Avoid duplicating an already-present equality filter on the same field
        const existingIdx = filters.findIndex((f) => f[0] === key && f[1] === '=');
        const fieldtype = setter.fieldtype ?? fieldByName.get(key)?.fieldtype;
        const filterTuple: FrappeFilter =
          fieldtype === 'Data'
            ? [key, 'like', `%${String(val).trim()}%`]
            : [key, '=', val];
        if (existingIdx >= 0) {
          filters[existingIdx] = filterTuple;
        } else {
          filters.push(filterTuple);
        }
      }

      if (querySpec?.query) {
        // Mirror Frappe MultiSelectDialog.perform_search for custom Python query methods
        const widgetFilters = filters.map(([f, op, v]) => [doctype, f, op, v]);
        const rawResults = await getFrappeClient().call<Record<string, unknown>[]>(
          'frappe.desk.search.search_widget',
          {
            doctype,
            txt: searchText.trim(),
            query: querySpec.query,
            filters: JSON.stringify(widgetFilters),
            filter_fields: JSON.stringify(setterKeys),
            page_length: pageLength + 1,
            query_filters_as_dict: 1,
            as_dict: 1,
          },
        );
        const list = Array.isArray(rawResults) ? rawResults : [];
        const more = list.length > pageLength;
        setRows(more ? list.slice(0, pageLength) : list);
        setHasMore(more);
        return;
      }

      if (searchText.trim()) {
        filters.push(['name', 'like', `%${searchText.trim()}%`]);
      }

      const fields = Array.from(
        new Set(['name', 'modified', ...displayColumns, ...(fieldByName.has('currency') ? ['currency'] : [])]),
      );

      const { rows: fetched, hasMore: more } = await getFrappeClient().getList<Record<string, unknown>>({
        doctype,
        fields,
        filters: filters.length > 0 ? filters : undefined,
        orderBy: 'modified desc',
        pageLength,
      });

      setRows(fetched);
      setHasMore(more);
    } catch (err) {
      setRows([]);
      setErrorMsg(err instanceof Error ? err.message : `Failed to load ${doctype} records`);
    } finally {
      setLoading(false);
    }
  }, [doctype, options, setterDefs, setterKeys, setterValues, searchText, displayColumns, fieldByName, pageLength]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadRecords();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [loadRecords]);

  // Load child table items for currently displayed parent rows when user toggles child item mode
  useEffect(() => {
    if (!selectChildrenMode || !canSelectChildren || !options.child_fieldname) {
      setChildRows([]);
      setSelectedChildNames(new Set());
      return;
    }
    let cancelled = false;
    const childField = options.child_fieldname;
    const parentsToLoad = rows.slice(0, 20).map((r) => String(r.name ?? '')).filter(Boolean);
    if (parentsToLoad.length === 0) {
      setChildRows([]);
      return;
    }

    setLoadingChildren(true);
    Promise.all(
      parentsToLoad.map((parentName) =>
        getFrappeClient()
          .getDoc(doctype, parentName)
          .then(({ doc }) => {
            const list = Array.isArray(doc[childField]) ? (doc[childField] as Record<string, unknown>[]) : [];
            return list
              .filter((row) => row && row.name)
              .map((row) => ({
                childName: String(row.name),
                parentName,
                data: row,
              }));
          })
          .catch(() => [] as ChildSelectionRow[]),
      ),
    )
      .then((nested) => {
        if (!cancelled) {
          setChildRows(nested.flat());
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingChildren(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectChildrenMode, canSelectChildren, options.child_fieldname, rows, doctype]);

  const toggleParent = (docName: string, checked: boolean) => {
    setSelectedNames((prev) => {
      const next = new Set(prev);
      if (checked) next.add(docName);
      else next.delete(docName);
      deskMultiSelectStore.updateSelection(id, Array.from(next));
      return next;
    });
  };

  const toggleAllParents = (checked: boolean) => {
    const next = checked ? new Set(rows.map((r) => String(r.name ?? '')).filter(Boolean)) : new Set<string>();
    setSelectedNames(next);
    deskMultiSelectStore.updateSelection(id, Array.from(next));
  };

  const toggleChild = (childName: string, checked: boolean) => {
    setSelectedChildNames((prev) => {
      const next = new Set(prev);
      if (checked) next.add(childName);
      else next.delete(childName);
      return next;
    });
  };

  const handleConfirm = () => {
    const extraArgs: Record<string, unknown> = { ...setterValues, ...dataValues };
    if (selectChildrenMode) {
      const selectedRows = childRows.filter((r) => selectedChildNames.has(r.childName));
      const parentNames = Array.from(new Set(selectedRows.map((r) => r.parentName)));
      extraArgs.filtered_children = selectedRows.map((r) => r.childName);
      deskMultiSelectStore.submit(id, parentNames, extraArgs);
      return;
    }
    const parentNames = Array.from(selectedNames);
    deskMultiSelectStore.submit(
      id,
      parentNames,
      Object.keys(extraArgs).length > 0 ? extraArgs : undefined,
    );
  };

  const selectedCount = selectChildrenMode ? selectedChildNames.size : selectedNames.size;
  const childColumns = useMemo(
    () => (options.child_columns && options.child_columns.length > 0 ? options.child_columns : ['item_code', 'item_name', 'qty']),
    [options.child_columns],
  );

  const renderCellValue = (val: unknown, col: string) => {
    if (val === undefined || val === null || val === '') {
      return <span className="text-muted-foreground">-</span>;
    }
    const df = fieldByName.get(col);
    if (df?.fieldtype === 'Date' || df?.fieldtype === 'Datetime' || col.endsWith('_date')) {
      return formatDate(val);
    }
    if (df?.fieldtype === 'Currency' || df?.fieldtype === 'Float') {
      return formatNumber(val);
    }
    if (col === 'status') {
      return <Badge variant="secondary" className="font-normal">{String(val)}</Badge>;
    }
    return String(val);
  };

  const widthClass = (options.size && SIZE_CLASSES[options.size]) || 'sm:max-w-3xl';

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          deskMultiSelectStore.dismiss(id);
        }
      }}
    >
      <DialogContent className={widthClass}>
        <DialogHeader>
          <DialogTitle>Select {doctype}</DialogTitle>
          <DialogDescription>
            Filter and select {doctype} records to pull items into the current document.
          </DialogDescription>
        </DialogHeader>

        <FormStoreProvider value={filterFormStore}>
          <div className="space-y-4">
            {/* Search & Setter Filters */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 items-end">
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Search {doctype}</Label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={searchText}
                    onChange={(e) => {
                      const next = e.target.value;
                      setSearchText(next);
                      deskMultiSelectStore.updateSearchTerm(id, next);
                    }}
                    placeholder={`Search by ${doctype} ID...`}
                    aria-label={`Search ${doctype}`}
                    className="h-9 pl-8 text-sm"
                  />
                </div>
              </div>

              {setterDefs.map((setter) => {
                const key = setter.fieldname;
                const metaDf = fieldByName.get(key);
                const isReadOnly = setter.readOnly;
                const fallbackLabel = key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
                const fieldDef: DocField = setter.fromArray
                  ? {
                      ...(metaDf ?? {}),
                      fieldname: key,
                      label: setter.label || metaDf?.label || fallbackLabel,
                      fieldtype: (setter.fieldtype || metaDf?.fieldtype || 'Data') as DocField['fieldtype'],
                      options: setter.options ?? metaDf?.options,
                      reqd: false,
                      read_only: isReadOnly,
                    }
                  : metaDf
                    ? { ...metaDf, reqd: false, read_only: isReadOnly }
                    : { fieldname: key, label: fallbackLabel, fieldtype: 'Data', read_only: isReadOnly };
                return (
                  <div key={key} className="min-w-0">
                    <FieldDispatcher
                      field={fieldDef}
                      doctype={doctype}
                      value={setterValues[key]}
                      doc={setterValues}
                      disabled={isReadOnly}
                      onChange={(val) => {
                        filterFormStore.getState().setValue(key, val);
                        setSetterValues((prev) => {
                          const next = { ...prev, [key]: val };
                          deskMultiSelectStore.updateSetterValues(id, next);
                          return next;
                        });
                        setter.change?.();
                        setter.onchange?.();
                      }}
                    />
                  </div>
                );
              })}
            </div>

            {canSelectChildren && (
              <div className="flex items-center gap-2">
                <Checkbox
                  id={`${id}-select-children`}
                  checked={selectChildrenMode}
                  onCheckedChange={(checked) => setSelectChildrenMode(checked === true)}
                />
                <Label htmlFor={`${id}-select-children`} className="text-sm font-normal cursor-pointer">
                  Select individual items
                </Label>
              </div>
            )}

            {/* Results Table */}
            <div className="rounded-md border max-h-[42vh] overflow-y-auto">
              {errorMsg ? (
                <div className="p-6 text-center text-sm text-destructive">{errorMsg}</div>
              ) : loading || (selectChildrenMode && loadingChildren) ? (
                <div className="p-4 space-y-2">
                  <Skeleton className="h-8 w-full" />
                  <Skeleton className="h-8 w-full" />
                  <Skeleton className="h-8 w-full" />
                </div>
              ) : selectChildrenMode ? (
                childRows.length === 0 ? (
                  <div className="p-8 text-center text-sm text-muted-foreground">
                    No matching {doctype} items found.
                  </div>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-10" />
                        <TableHead>{doctype}</TableHead>
                        {childColumns.map((col) => (
                          <TableHead key={col}>
                            {col.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
                          </TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {childRows.map((row) => {
                        const checked = selectedChildNames.has(row.childName);
                        return (
                          <TableRow
                            key={row.childName}
                            data-state={checked ? 'selected' : undefined}
                            className="cursor-pointer"
                            onClick={() => toggleChild(row.childName, !checked)}
                          >
                            <TableCell onClick={(e) => e.stopPropagation()}>
                              <Checkbox
                                aria-label={`Select item ${row.childName}`}
                                checked={checked}
                                onCheckedChange={(c) => toggleChild(row.childName, c === true)}
                              />
                            </TableCell>
                            <TableCell className="font-medium whitespace-nowrap">{row.parentName}</TableCell>
                            {childColumns.map((col) => (
                              <TableCell key={col} className="whitespace-nowrap">
                                {row.data[col] !== undefined && row.data[col] !== null && row.data[col] !== ''
                                  ? String(row.data[col])
                                  : '-'}
                              </TableCell>
                            ))}
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                )
              ) : rows.length === 0 ? (
                <div className="p-8 text-center text-sm text-muted-foreground">
                  No matching {doctype} records found.
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-10">
                        <Checkbox
                          aria-label={`Select all ${doctype}`}
                          checked={rows.length > 0 && selectedNames.size === rows.length}
                          onCheckedChange={(c) => toggleAllParents(c === true)}
                        />
                      </TableHead>
                      <TableHead>ID</TableHead>
                      {displayColumns.map((col) => (
                        <TableHead key={col}>
                          {setterLabelByName.get(col) ||
                            fieldByName.get(col)?.label ||
                            col.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((row) => {
                      const docName = String(row.name ?? '');
                      const checked = selectedNames.has(docName);
                      return (
                        <TableRow
                          key={docName}
                          data-state={checked ? 'selected' : undefined}
                          className="cursor-pointer"
                          onClick={() => toggleParent(docName, !checked)}
                        >
                          <TableCell onClick={(e) => e.stopPropagation()}>
                            <Checkbox
                              aria-label={`Select ${docName}`}
                              checked={checked}
                              onCheckedChange={(c) => toggleParent(docName, c === true)}
                            />
                          </TableCell>
                          <TableCell className="font-medium whitespace-nowrap">{docName}</TableCell>
                          {displayColumns.map((col) => (
                            <TableCell key={col} className="whitespace-nowrap">
                              {renderCellValue(row[col], col)}
                            </TableCell>
                          ))}
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </div>

            {hasMore && !selectChildrenMode && (
              <div className="flex justify-center">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={loading}
                  onClick={() => setPageLength((prev) => prev + 20)}
                >
                  {loading && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
                  Load More
                </Button>
              </div>
            )}

            {/* Optional Extra Data Fields (e.g. Merge taxes from multiple documents) */}
            {(options.data_fields ?? []).length > 0 && (
              <div className="space-y-2 border-t pt-3">
                {(options.data_fields ?? []).map((df, idx) => (
                  <FieldDispatcher
                    key={df.fieldname || `extra-${idx}`}
                    field={df as DocField}
                    doctype="Dialog"
                    value={dataValues[df.fieldname]}
                    doc={dataValues}
                    onChange={(val) => {
                      filterFormStore.getState().setValue(df.fieldname, val);
                      setDataValues((prev) => {
                        const next = { ...prev, [df.fieldname]: val };
                        deskMultiSelectStore.updateDataValues(id, next);
                        return next;
                      });
                    }}
                  />
                ))}
              </div>
            )}
          </div>
        </FormStoreProvider>

        <DialogFooter className="flex items-center justify-between sm:justify-between gap-2">
          <span className="text-xs text-muted-foreground">
            {selectedCount} {selectChildrenMode ? 'item(s)' : 'record(s)'} selected
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => deskMultiSelectStore.dismiss(id)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={selectedCount === 0}
              onClick={handleConfirm}
            >
              {options.primary_action_label || 'Get Items'}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export const DeskDialogHost: React.FC = () => {
  const dialogs = useSyncExternalStore(
    deskDialogStore.subscribe,
    deskDialogStore.getSnapshot,
    deskDialogStore.getSnapshot,
  );
  const multiSelects = useSyncExternalStore(
    deskMultiSelectStore.subscribe,
    deskMultiSelectStore.getSnapshot,
    deskMultiSelectStore.getSnapshot,
  );

  if (dialogs.length === 0 && multiSelects.length === 0) return null;

  return (
    <>
      {dialogs.map((dialog) => (
        <SingleDeskDialog key={dialog.id} dialog={dialog} />
      ))}
      {multiSelects.map((ms) => (
        <SingleMultiSelectDialog key={ms.id} snapshot={ms} />
      ))}
    </>
  );
};
