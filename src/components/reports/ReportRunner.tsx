import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Card, CardContent } from '../ui/card';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Checkbox } from '../ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { DatePicker } from '../ui/date-picker';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '../ui/command';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table';
import { Skeleton } from '../ui/skeleton';
import { LinkField } from '../../views/fields/LinkField';
import { getFrappeClient } from '../../lib/api/client';
import { useDebounce } from '../../hooks/useDebounce';
import {
  getReportFilterDefs,
  buildInitialFilterValues,
  setActiveReportBridge,
  setActiveReportFilters,
  triggerReportFilterChange,
  type ReportFilter,
} from '../../lib/frappe/reportScript';
import { formatDate } from '../../lib/format/formatDate';
import { cn } from '../../lib/utils';
import type { DocField, Document, LinkOption } from '../../core/types';
import {
  Play,
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  ChevronsUpDown,
  SlidersHorizontal,
  X,
} from 'lucide-react';

interface ReportRunnerProps {
  reportName: string;
}

interface ReportColumn {
  fieldname?: string;
  label?: string;
  fieldtype?: string;
  width?: number;
  options?: string;
  [key: string]: unknown;
}

interface SelectOptionItem {
  value: string;
  label: string;
}

const NUMERIC_FIELDTYPES = new Set(['Currency', 'Float', 'Int', 'Percent']);
const INLINE_CHECK_THRESHOLD = 4;

function columnKey(col: ReportColumn | string, index: number): string {
  if (typeof col === 'string') {
    return col.split(':')[0] || String(index);
  }
  return col.fieldname || col.label || String(index);
}

function columnLabel(col: ReportColumn | string, index: number): string {
  if (typeof col === 'string') return col.split(':')[0] || `Column ${index + 1}`;
  return col.label || col.fieldname || `Column ${index + 1}`;
}

function columnFieldtype(col: ReportColumn | string): string {
  if (typeof col === 'string') return col.split(':')[1]?.split('/')[0] || 'Data';
  return col.fieldtype || 'Data';
}

function columnOptions(col: ReportColumn | string): string | undefined {
  if (typeof col === 'string') {
    const spec = col.split(':')[1];
    if (!spec) return undefined;
    const slashIdx = spec.indexOf('/');
    return slashIdx >= 0 ? spec.slice(slashIdx + 1).trim() || undefined : undefined;
  }
  return typeof col.options === 'string' && col.options.trim() ? col.options.trim() : undefined;
}

function formatCell(value: unknown, fieldtype: string): string {
  if (value === null || value === undefined || value === '') return '';
  if (fieldtype === 'Date' || fieldtype === 'Datetime') return formatDate(value as string);
  if (fieldtype === 'Check') return value ? 'Yes' : 'No';
  if (NUMERIC_FIELDTYPES.has(fieldtype)) {
    const n = Number(value);
    if (Number.isNaN(n)) return String(value);
    return n.toLocaleString(undefined, {
      minimumFractionDigits: fieldtype === 'Int' ? 0 : 2,
      maximumFractionDigits: fieldtype === 'Int' ? 0 : 2,
    });
  }
  return String(value);
}

function resolveRowFieldValue(
  row: Record<string, unknown> | unknown[],
  columns: (ReportColumn | string)[],
  fieldname: string
): unknown {
  if (!Array.isArray(row)) {
    return row[fieldname];
  }
  const colIdx = columns.findIndex((c, idx) => columnKey(c, idx) === fieldname);
  return colIdx >= 0 ? row[colIdx] : undefined;
}

function resolveCellLinkTarget(
  col: ReportColumn | string,
  row: Record<string, unknown> | unknown[],
  columns: (ReportColumn | string)[],
  value: unknown
): { doctype: string; name: string } | null {
  if (value === null || value === undefined) return null;
  const raw = String(value).trim();
  if (!raw || raw.startsWith('<')) return null;
  if (!Array.isArray(row) && (row.is_total_row || row._bold)) return null;

  const fieldtype = columnFieldtype(col);
  const options = columnOptions(col);
  if (!options) return null;

  if (fieldtype === 'Link') {
    return { doctype: options, name: raw };
  }

  if (fieldtype === 'Dynamic Link') {
    const dynamicDt = resolveRowFieldValue(row, columns, options);
    if (typeof dynamicDt === 'string' && dynamicDt.trim() && !dynamicDt.startsWith('<')) {
      return { doctype: dynamicDt.trim(), name: raw };
    }
  }

  return null;
}

/**
 * Normalizes Select / Autocomplete options — handles newline-separated strings, string arrays,
 * AND Frappe Desk `{ label, value }` option objects (e.g. General Ledger's `categorize_by`).
 */
function selectOptions(options: ReportFilter['options']): SelectOptionItem[] {
  if (Array.isArray(options)) {
    const out: SelectOptionItem[] = [];
    for (const item of options) {
      if (typeof item === 'string') {
        const trimmed = item.trim();
        if (trimmed) out.push({ value: trimmed, label: trimmed });
      } else if (item && typeof item === 'object') {
        const val = item.value !== undefined && item.value !== null ? String(item.value).trim() : '';
        const lbl = item.label !== undefined && item.label !== null ? String(item.label).trim() : val;
        if (val) out.push({ value: val, label: lbl || val });
      }
    }
    return out;
  }
  if (typeof options === 'string') {
    return options
      .split('\n')
      .map((o) => o.trim())
      .filter(Boolean)
      .map((o) => ({ value: o, label: o }));
  }
  return [];
}

/** Normalizes results returned by report `get_data(txt)` or `searchLink` into `LinkOption[]`. */
function normalizeReportLinkOptions(raw: unknown): LinkOption[] {
  if (!Array.isArray(raw)) return [];
  const out: LinkOption[] = [];
  for (const item of raw) {
    if (typeof item === 'string') {
      if (item.trim()) out.push({ value: item.trim() });
    } else if (Array.isArray(item) && item.length > 0 && item[0] != null) {
      out.push({
        value: String(item[0]),
        description: item[1] ? String(item[1]) : undefined,
      });
    } else if (item && typeof item === 'object') {
      const rec = item as { value?: unknown; label?: unknown; description?: unknown; name?: unknown };
      const val = rec.value ?? rec.name;
      if (val !== undefined && val !== null && String(val).trim()) {
        out.push({
          value: String(val),
          label: rec.label ? String(rec.label) : undefined,
          description: rec.description ? String(rec.description) : undefined,
        });
      }
    }
  }
  return out;
}

function resolveDynamicLinkDocType(def: ReportFilter, filterValues: Record<string, unknown>): string | null {
  if (typeof def.get_options === 'function') {
    try {
      const resolved = (def.get_options as () => unknown)();
      if (typeof resolved === 'string' && resolved.trim()) return resolved.trim();
    } catch {
      // Fall through to options field lookup.
    }
  }
  if (typeof def.options === 'string' && def.options.trim()) {
    const val = filterValues[def.options.trim()];
    if (typeof val === 'string' && val.trim()) return val.trim();
  }
  return null;
}

function isFilterVisible(def: ReportFilter, filterValues: Record<string, unknown>): boolean {
  if (def.hidden) return false;
  if (!def.fieldname || def.fieldtype === 'Break') return false;
  // Honor simple `depends_on: "party_type"` dependencies used in ERPNext reports.
  if (typeof def.depends_on === 'string' && def.depends_on.trim()) {
    const expr = def.depends_on.trim();
    if (/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(expr)) {
      const val = filterValues[expr];
      return Boolean(val && (!Array.isArray(val) || val.length > 0));
    }
  }
  return true;
}

interface ReportMultiSelectFilterProps {
  def: ReportFilter;
  label: string;
  values: string[];
  onChange: (next: string[]) => void;
  filterValues: Record<string, unknown>;
}

const ReportMultiSelectFilter: React.FC<ReportMultiSelectFilterProps> = ({
  def,
  label,
  values,
  onChange,
  filterValues,
}) => {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [options, setOptions] = useState<LinkOption[]>([]);
  const [loading, setLoading] = useState(false);
  const debouncedSearch = useDebounce(search, 250);

  const dynamicTarget = resolveDynamicLinkDocType(def, filterValues);
  const targetDocType =
    dynamicTarget ??
    (typeof def.options === 'string' && def.options.trim() ? def.options.trim() : null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);

    const load = async () => {
      try {
        setActiveReportFilters(filterValues);
        if (typeof def.get_data === 'function') {
          const dataResult = await Promise.resolve(
            (def.get_data as (txt: string) => unknown)(debouncedSearch)
          );
          const normalized = normalizeReportLinkOptions(dataResult);
          if (!cancelled && normalized.length > 0) {
            setOptions(normalized);
            return;
          }
        }
        if (targetDocType) {
          const results = await getFrappeClient().searchLink({
            doctype: targetDocType,
            txt: debouncedSearch,
          });
          if (!cancelled) setOptions(normalizeReportLinkOptions(results));
        } else if (!cancelled) {
          setOptions([]);
        }
      } catch {
        if (!cancelled) {
          if (targetDocType) {
            try {
              const fallback = await getFrappeClient().searchLink({
                doctype: targetDocType,
                txt: debouncedSearch,
              });
              if (!cancelled) setOptions(normalizeReportLinkOptions(fallback));
            } catch {
              if (!cancelled) setOptions([]);
            }
          } else {
            setOptions([]);
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [open, debouncedSearch, def, targetDocType, filterValues]);

  const selectedSet = useMemo(() => new Set(values), [values]);

  const toggleValue = (val: string) => {
    if (selectedSet.has(val)) {
      onChange(values.filter((v) => v !== val));
    } else {
      onChange([...values, val]);
    }
  };

  return (
    <div className="flex min-w-0 items-center gap-1">
      <Popover
        open={open}
        onOpenChange={(nextOpen) => {
          setOpen(nextOpen);
          if (!nextOpen) setSearch('');
        }}
      >
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            aria-label={label}
            title={values.length > 0 ? `${label}: ${values.join(', ')}` : label}
            className="h-8 w-full flex-1 justify-between px-2.5 text-xs font-normal"
          >
            {values.length > 0 ? (
              <span className="truncate">
                {values.length === 1 ? values[0] : `${label} (${values.length})`}
              </span>
            ) : (
              <span className="truncate text-muted-foreground">
                {label}
                {def.reqd ? ' *' : ''}
              </span>
            )}
            <ChevronsUpDown className="ml-1.5 size-3.5 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          className="w-[--radix-popover-trigger-width] min-w-[240px] p-0"
          align="start"
        >
          <Command shouldFilter={false}>
            <CommandInput
              placeholder={`Search ${targetDocType || label}...`}
              value={search}
              onValueChange={setSearch}
            />
            <CommandList>
              {loading && (
                <div className="py-6 text-center text-sm text-muted-foreground">Loading...</div>
              )}
              {!loading && options.length === 0 && (
                <div className="py-6 text-center text-sm text-muted-foreground">
                  No results found.
                </div>
              )}
              {!loading && options.length > 0 && (
                <CommandGroup>
                  {options.map((opt) => {
                    const isSelected = selectedSet.has(opt.value);
                    return (
                      <CommandItem
                        key={opt.value}
                        value={opt.value.toLowerCase()}
                        onSelect={() => toggleValue(opt.value)}
                      >
                        <Check
                          className={cn(
                            'mr-2 size-4 shrink-0',
                            isSelected ? 'opacity-100' : 'opacity-0'
                          )}
                        />
                        <div className="flex min-w-0 flex-col">
                          <span className="truncate">{opt.label || opt.value}</span>
                          {opt.description && (
                            <span className="truncate text-xs text-muted-foreground">
                              {opt.description}
                            </span>
                          )}
                        </div>
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
              )}
            </CommandList>
          </Command>
          {values.length > 0 && (
            <div className="flex flex-wrap gap-1 border-t p-2">
              {values.map((val) => (
                <Badge key={val} variant="secondary" className="gap-1 px-1.5 py-0 text-xs font-normal">
                  <span className="max-w-[140px] truncate">{val}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${val}`}
                    onClick={() => toggleValue(val)}
                    className="text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-3" />
                  </button>
                </Badge>
              ))}
            </div>
          )}
        </PopoverContent>
      </Popover>
      {values.length > 0 && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`Clear ${label}`}
          title={`Clear ${label}`}
          onClick={() => onChange([])}
          className="size-7 shrink-0 text-muted-foreground hover:text-foreground"
        >
          <X className="size-3.5" />
        </Button>
      )}
    </div>
  );
};

export const ReportRunner: React.FC<ReportRunnerProps> = ({ reportName }) => {
  const [searchParams, setSearchParams] = useSearchParams();

  const [filterDefs, setFilterDefs] = useState<ReportFilter[]>([]);
  const [filterValues, setFilterValues] = useState<Record<string, unknown>>({});
  const [columns, setColumns] = useState<(ReportColumn | string)[]>([]);
  const [rows, setRows] = useState<(Record<string, unknown> | unknown[])[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filtersCollapsed, setFiltersCollapsed] = useState(false);
  const [showCheckOptions, setShowCheckOptions] = useState(false);

  // Monotonic request token so slow responses from a previous report or filter run
  // can never overwrite the current report's table or error state.
  const runIdRef = useRef(0);
  const latestFilterValuesRef = useRef(filterValues);
  latestFilterValuesRef.current = filterValues;

  // Keep reportScript's `frappe.query_report.get_filter_value` synchronized with live filter state.
  setActiveReportFilters(filterValues);

  const runReport = useCallback(
    async (values: Record<string, unknown>, targetReport = reportName) => {
      const runId = ++runIdRef.current;
      setLoading(true);
      setError(null);
      try {
        const result = await getFrappeClient().call<{
          columns?: (ReportColumn | string)[];
          result?: (Record<string, unknown> | unknown[])[];
        }>('frappe.desk.query_report.run', {
          report_name: targetReport,
          filters: values,
          ignore_prepared_report: 1,
        });

        if (runId !== runIdRef.current) return;
        setColumns(result?.columns ?? []);
        setRows(result?.result ?? []);
      } catch (err) {
        if (runId !== runIdRef.current) return;
        console.error(`Failed to run report ${targetReport}:`, err);
        const rawMsg = err instanceof Error ? err.message : 'Failed to run report';
        setError(rawMsg.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim());
        setColumns([]);
        setRows([]);
      } finally {
        if (runId === runIdRef.current) {
          setLoading(false);
        }
      }
    },
    [reportName]
  );

  useEffect(() => {
    let cancelled = false;
    // Invalidate any in-flight report run from the previous report immediately.
    runIdRef.current += 1;
    setLoading(true);
    setError(null);
    setColumns([]);
    setRows([]);
    setFilterDefs([]);
    setFilterValues({});
    latestFilterValuesRef.current = {};
    setActiveReportFilters({});
    setShowCheckOptions(false);

    getReportFilterDefs(reportName)
      .then((defs) => {
        if (cancelled) return;
        setFilterDefs(defs);
        const initial = buildInitialFilterValues(defs, searchParams);
        latestFilterValuesRef.current = initial;
        setActiveReportFilters(initial);
        setFilterValues(initial);
        void runReport(initial, reportName);
      })
      .catch(() => {
        if (cancelled) return;
        setFilterDefs([]);
        void runReport({}, reportName);
      });

    return () => {
      cancelled = true;
    };
    // searchParams intentionally omitted: seeds initial load only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reportName, runReport]);

  const runReportRef = useRef(runReport);
  runReportRef.current = runReport;

  useEffect(() => {
    setActiveReportBridge({
      filters: filterDefs,
      get_filter_value: (fieldname: string) => latestFilterValuesRef.current[fieldname],
      get_values: () => ({ ...latestFilterValuesRef.current }),
      set_filter_value: (fieldnameOrDict: string | Record<string, unknown>, value?: unknown) => {
        const updates =
          typeof fieldnameOrDict === 'string'
            ? { [fieldnameOrDict]: value }
            : fieldnameOrDict && typeof fieldnameOrDict === 'object'
              ? fieldnameOrDict
              : {};
        setFilterValues((prev) => {
          const next = { ...prev, ...updates };
          latestFilterValuesRef.current = next;
          setActiveReportFilters(next);
          return next;
        });
      },
      refresh: () => {
        void runReportRef.current(latestFilterValuesRef.current);
      },
    });
    return () => setActiveReportBridge(null);
  }, [filterDefs]);

  const setFilter = (fieldname: string, value: unknown) => {
    const next = { ...latestFilterValuesRef.current, [fieldname]: value };
    latestFilterValuesRef.current = next;
    setActiveReportFilters(next);
    setFilterValues(next);
    void triggerReportFilterChange(filterDefs, fieldname);
  };

  const applyFilters = () => {
    const next = new URLSearchParams();
    for (const [key, value] of Object.entries(filterValues)) {
      if (value === undefined || value === null || value === '') continue;
      if (Array.isArray(value)) {
        if (value.length > 0) next.set(key, JSON.stringify(value));
        continue;
      }
      next.set(key, String(value));
    }
    setSearchParams(next, { replace: true });
    runReport(filterValues);
  };

  const visibleFilters = useMemo(
    () => filterDefs.filter((f) => isFilterVisible(f, filterValues)),
    [filterDefs, filterValues]
  );

  const inputFilters = useMemo(
    () => visibleFilters.filter((f) => (f.fieldtype || 'Data') !== 'Check'),
    [visibleFilters]
  );

  const checkFilters = useMemo(
    () => visibleFilters.filter((f) => f.fieldtype === 'Check'),
    [visibleFilters]
  );

  const activeCheckCount = useMemo(
    () => checkFilters.filter((f) => Boolean(filterValues[f.fieldname])).length,
    [checkFilters, filterValues]
  );

  const collapseChecks = checkFilters.length > INLINE_CHECK_THRESHOLD;

  const missingRequired = useMemo(
    () =>
      visibleFilters
        .filter((f) => f.reqd)
        .filter((f) => {
          const v = filterValues[f.fieldname];
          if (Array.isArray(v)) return v.length === 0;
          return v === undefined || v === null || v === '';
        })
        .map((f) => f.label || f.fieldname),
    [visibleFilters, filterValues]
  );

  const filterDoc = useMemo<Document>(
    () => ({ name: reportName, doctype: 'Report', ...filterValues }),
    [reportName, filterValues]
  );

  const renderCheckFilter = (def: ReportFilter) => {
    const label = def.label || def.fieldname;
    const checked = Boolean(filterValues[def.fieldname]);
    const id = `report-filter-${def.fieldname}`;
    return (
      <label
        key={def.fieldname}
        htmlFor={id}
        className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-foreground select-none"
      >
        <Checkbox
          id={id}
          checked={checked}
          onCheckedChange={(next) => setFilter(def.fieldname, next === true ? 1 : 0)}
          className="size-3.5"
        />
        <span className="leading-tight">{label}</span>
      </label>
    );
  };

  const renderInputFilter = (def: ReportFilter) => {
    const value = filterValues[def.fieldname];
    const label = def.label || def.fieldname;
    const fieldtype = def.fieldtype || 'Data';
    const placeholderText = `${label}${def.reqd ? ' *' : ''}`;
    const isMissingReqd = Boolean(
      def.reqd &&
        (value === undefined ||
          value === null ||
          value === '' ||
          (Array.isArray(value) && value.length === 0))
    );

    if (fieldtype === 'Select' || fieldtype === 'Autocomplete') {
      const options = selectOptions(def.options);
      if (options.length > 0) {
        return (
          <div key={def.fieldname} className="w-[175px] shrink-0" title={label}>
            <Select
              value={value ? String(value) : ''}
              onValueChange={(v) => setFilter(def.fieldname, v)}
            >
              <SelectTrigger
                aria-label={label}
                className={cn(
                  'h-8 px-2.5 text-xs',
                  isMissingReqd && 'border-destructive'
                )}
              >
                <SelectValue placeholder={placeholderText} />
              </SelectTrigger>
              <SelectContent>
                {options.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value} className="text-xs">
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        );
      }

      // ERPNext `presentation_currency` uses `erpnext.get_presentation_currency_list()` which
      // isn't populated client-side without boot — fall back to a real Currency Link picker.
      if (def.fieldname === 'presentation_currency' || def.fieldname === 'currency') {
        const currencyLink: DocField = {
          fieldname: def.fieldname,
          label,
          fieldtype: 'Link',
          options: 'Currency',
          only_select: 1,
          reqd: Boolean(def.reqd),
        };
        return (
          <div key={def.fieldname} className="w-[155px] shrink-0">
            <LinkField
              field={currencyLink}
              value={value === undefined || value === null ? '' : String(value)}
              onChange={(val) => setFilter(def.fieldname, val)}
              doc={filterDoc}
              compact
              hideOpenLink
              placeholder={placeholderText}
              error={isMissingReqd ? 'Required' : undefined}
            />
          </div>
        );
      }
    }

    if (fieldtype === 'Date') {
      return (
        <div key={def.fieldname} className="w-[146px] shrink-0" title={label}>
          <DatePicker
            value={value ? String(value) : ''}
            onChange={(nextVal) => setFilter(def.fieldname, nextVal)}
            placeholder={placeholderText}
            aria-label={label}
            error={isMissingReqd}
            className="h-8 px-2.5 text-xs"
          />
        </div>
      );
    }

    if (fieldtype === 'Link' || fieldtype === 'Dynamic Link') {
      const resolvedDocType =
        fieldtype === 'Link'
          ? typeof def.options === 'string' && def.options.trim()
            ? def.options.trim()
            : null
          : resolveDynamicLinkDocType(def, filterValues);

      if (!resolvedDocType) {
        return (
          <div key={def.fieldname} className="w-[165px] shrink-0" title={label}>
            <Input
              className="h-8 px-2.5 text-xs"
              disabled={fieldtype === 'Dynamic Link'}
              aria-label={label}
              placeholder={
                fieldtype === 'Dynamic Link' && typeof def.options === 'string'
                  ? `Select ${def.options.replace(/_/g, ' ')}…`
                  : placeholderText
              }
              value={value === undefined || value === null ? '' : String(value)}
              onChange={(e) => setFilter(def.fieldname, e.target.value)}
            />
          </div>
        );
      }

      const linkQuery =
        typeof def.get_query === 'function'
          ? () => {
              setActiveReportFilters(filterValues);
              try {
                return (def.get_query as () => unknown)();
              } catch {
                return undefined;
              }
            }
          : def.get_query;

      const linkFieldDef: DocField = {
        fieldname: def.fieldname,
        label,
        fieldtype: 'Link',
        options: resolvedDocType,
        only_select: 1,
        reqd: Boolean(def.reqd),
        link_filters: linkQuery,
      };

      return (
        <div key={def.fieldname} className="w-[175px] shrink-0">
          <LinkField
            field={linkFieldDef}
            value={value === undefined || value === null ? '' : String(value)}
            onChange={(val) => setFilter(def.fieldname, val)}
            doc={filterDoc}
            compact
            hideOpenLink
            placeholder={placeholderText}
            error={isMissingReqd ? 'Required' : undefined}
          />
        </div>
      );
    }

    if (fieldtype === 'MultiSelectList') {
      const arr = Array.isArray(value)
        ? value.map(String)
        : typeof value === 'string' && value.trim()
          ? [value.trim()]
          : [];
      return (
        <div key={def.fieldname} className="w-[175px] shrink-0">
          <ReportMultiSelectFilter
            def={def}
            label={label}
            values={arr}
            onChange={(nextArr) => setFilter(def.fieldname, nextArr)}
            filterValues={filterValues}
          />
        </div>
      );
    }

    return (
      <div key={def.fieldname} className="w-[160px] shrink-0" title={label}>
        <Input
          className={cn('h-8 px-2.5 text-xs', isMissingReqd && 'border-destructive')}
          aria-label={label}
          placeholder={placeholderText}
          value={value === undefined || value === null ? '' : String(value)}
          onChange={(e) => setFilter(def.fieldname, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') applyFilters();
          }}
        />
      </div>
    );
  };

  return (
    <div className="flex w-full flex-col gap-4 p-4 md:p-6">
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-xl font-semibold tracking-tight">{reportName}</h1>
          <Badge variant="secondary" className="font-normal tabular-nums text-muted-foreground">
            {loading ? 'Running…' : `${rows.length} ${rows.length === 1 ? 'row' : 'rows'}`}
          </Badge>
        </div>
        <div className="flex items-center gap-2">
          {visibleFilters.length > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 text-xs"
              onClick={() => setFiltersCollapsed((c) => !c)}
            >
              <SlidersHorizontal className="size-3.5" />
              <span>{filtersCollapsed ? 'Show Filters' : 'Hide Filters'}</span>
            </Button>
          )}
          <Button size="sm" className="h-8 gap-1.5 text-xs" onClick={applyFilters} disabled={loading}>
            <Play className="size-3.5" />
            <span>Run Report</span>
          </Button>
        </div>
      </div>

      {/* Unified Desk-style Report Card (compact filter bar + results table) */}
      <Card className="overflow-hidden">
        {visibleFilters.length > 0 && !filtersCollapsed && (
          <div className="border-b bg-muted/20 px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              {inputFilters.map(renderInputFilter)}

              {!collapseChecks && checkFilters.length > 0 && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pl-1">
                  {checkFilters.map(renderCheckFilter)}
                </div>
              )}

              {collapseChecks && (
                <Button
                  type="button"
                  variant={showCheckOptions || activeCheckCount > 0 ? 'secondary' : 'outline'}
                  size="sm"
                  aria-expanded={showCheckOptions}
                  onClick={() => setShowCheckOptions((v) => !v)}
                  className="h-8 gap-1.5 px-2.5 text-xs font-normal"
                >
                  <span>
                    Options
                    {activeCheckCount > 0 ? ` (${activeCheckCount}/${checkFilters.length})` : ` (${checkFilters.length})`}
                  </span>
                  {showCheckOptions ? (
                    <ChevronUp className="size-3.5 opacity-60" />
                  ) : (
                    <ChevronDown className="size-3.5 opacity-60" />
                  )}
                </Button>
              )}
            </div>

            {collapseChecks && showCheckOptions && (
              <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-2 border-t pt-2.5">
                {checkFilters.map(renderCheckFilter)}
              </div>
            )}

            {missingRequired.length > 0 && (
              <p className="mt-2 flex items-center gap-1.5 text-xs text-warning">
                <AlertCircle className="size-3.5 shrink-0" />
                Required: {missingRequired.join(', ')}
              </p>
            )}
          </div>
        )}

        <CardContent className="overflow-x-auto p-0">
          {loading ? (
            <div className="space-y-3 p-6">
              {[...Array(5)].map((_, i) => (
                <Skeleton key={i} className="h-6 w-full" />
              ))}
            </div>
          ) : error ? (
            <div className="p-12 text-center text-sm text-destructive">{error}</div>
          ) : (
            <Table>
              <TableHeader className="bg-muted/40">
                <TableRow className="hover:bg-muted/40">
                  {columns.map((col, idx) => (
                    <TableHead
                      key={columnKey(col, idx)}
                      className={cn(
                        'h-9 whitespace-nowrap text-xs font-semibold',
                        NUMERIC_FIELDTYPES.has(columnFieldtype(col)) && 'text-right'
                      )}
                    >
                      {columnLabel(col, idx)}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row, rIdx) => (
                  <TableRow key={rIdx}>
                    {columns.map((col, cIdx) => {
                      const fieldtype = columnFieldtype(col);
                      const value = Array.isArray(row)
                        ? row[cIdx]
                        : (row as Record<string, unknown>)[columnKey(col, cIdx)];
                      const formatted = formatCell(value, fieldtype);
                      const linkTarget = resolveCellLinkTarget(col, row, columns, value);
                      return (
                        <TableCell
                          key={cIdx}
                          className={cn(
                            'whitespace-nowrap py-2 text-xs',
                            NUMERIC_FIELDTYPES.has(fieldtype) && 'text-right tabular-nums'
                          )}
                        >
                          {linkTarget ? (
                            <Link
                              to={`/doctype/${encodeURIComponent(linkTarget.doctype)}/${encodeURIComponent(linkTarget.name)}`}
                              className="font-medium text-primary hover:underline"
                            >
                              {formatted}
                            </Link>
                          ) : (
                            formatted
                          )}
                        </TableCell>
                      );
                    })}
                  </TableRow>
                ))}
                {!rows.length && (
                  <TableRow>
                    <TableCell
                      colSpan={columns.length || 1}
                      className="h-24 text-center text-xs text-muted-foreground"
                    >
                      No report results found
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
};
