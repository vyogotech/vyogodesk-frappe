import React, { useMemo, useState } from 'react';
import { z } from 'zod';
import {
  createComponentImplementation,
  useA2uiSurface,
  type ReactCatalogComponent,
} from '@a2ui/react';
import { Catalog, type ResolvedChildRef } from '@a2ui/web_core';
import { CommonSchemas } from '@a2ui/web_core/v1_0';
import {
  basicCatalog,
  ButtonApi,
  CardApi,
  CheckBoxApi,
  ColumnApi,
  DividerApi,
  ListApi,
  RowApi,
  TabsApi,
  TextApi,
  TextFieldApi,
} from '@a2ui/web_core/catalogs/basic/v1';
import { basicCatalog as basicCatalogV09 } from '@a2ui/web_core/v0_9/basic_catalog';
import {
  ArrowUpDown,
  ArrowUpRight,
  BarChart3,
  FileText,
  Minus,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Checkbox } from '../../components/ui/checkbox';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Separator } from '../../components/ui/separator';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { Textarea } from '../../components/ui/textarea';
import { StatusBadge } from '../../components/StatusBadge';
import {
  createGridState,
  EditableGrid,
  getPendingDeletedRowIds,
  type EditableGridState,
  type GridColumnDef,
  type GridColumnType,
  type GridCommand,
  type GridRowData,
  type GridSummaryType,
} from '../../components/ui/editable-grid';
import {
  createGanttState,
  GanttChart,
  getPendingRemovedTaskIds,
  toIsoDateString,
  type GanttCommand,
  type GanttDependency,
  type GanttDependencyType,
  type GanttState,
  type GanttTask,
  type GanttZoom,
} from '../../components/ui/gantt';
import type { StatusTone } from '../indicator';
import { cn } from '../utils';
import { FRAPPE_A2UI_CATALOG_ID, type KeyValueDisplayItem } from './a2uiAdapters';

const JUSTIFY_CLASSES: Readonly<Record<string, string>> = {
  start: 'justify-start',
  center: 'justify-center',
  end: 'justify-end',
  spaceBetween: 'justify-between',
  spaceAround: 'justify-around',
  spaceEvenly: 'justify-evenly',
  stretch: 'justify-stretch',
};

const ALIGN_CLASSES: Readonly<Record<string, string>> = {
  start: 'items-start',
  center: 'items-center',
  end: 'items-end',
  stretch: 'items-stretch',
};

function renderChildList(
  children: readonly (ResolvedChildRef | string)[] | undefined,
  buildChild: (id: string, basePath?: string) => React.ReactNode
): React.ReactNode {
  if (!Array.isArray(children)) return null;
  return children.map((child, idx) => {
    if (typeof child === 'string') {
      return <React.Fragment key={`${child}-${idx}`}>{buildChild(child)}</React.Fragment>;
    }
    return (
      <React.Fragment key={`${child.id}:${child.basePath}:${idx}`}>
        {buildChild(child.id, child.basePath)}
      </React.Fragment>
    );
  });
}

function normalizeKeyValueItems(raw: unknown): KeyValueDisplayItem[] {
  if (!Array.isArray(raw)) return [];
  const items: KeyValueDisplayItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const label = rec.label !== undefined && rec.label !== null ? String(rec.label) : '';
    const value = rec.value !== undefined && rec.value !== null ? String(rec.value) : '';
    if (!label && !value) continue;
    items.push({ label, value });
  }
  return items;
}

function weightStyle(weight?: number): React.CSSProperties | undefined {
  return typeof weight === 'number' && weight > 0 ? { flexGrow: weight } : undefined;
}

// ============================================================================
// Shadcn / Design-Token Implementations for Standard A2UI v1.0 Basic Catalog
// ============================================================================

export const ShadcnText = createComponentImplementation(TextApi, ({ props }) => {
  const isCaption = props.variant === 'caption';
  return (
    <span
      style={weightStyle(props.weight)}
      className={cn(
        'block whitespace-pre-wrap break-words',
        isCaption ? 'text-xs leading-snug opacity-80' : 'text-sm leading-relaxed'
      )}
    >
      {props.text ?? ''}
    </span>
  );
});

export const ShadcnColumn = createComponentImplementation(ColumnApi, ({ props, buildChild }) => (
  <div
    style={weightStyle(props.weight)}
    className={cn(
      'flex flex-col gap-2 min-w-0',
      JUSTIFY_CLASSES[props.justify ?? 'start'],
      ALIGN_CLASSES[props.align ?? 'stretch']
    )}
  >
    {renderChildList(props.children as readonly (ResolvedChildRef | string)[] | undefined, buildChild)}
  </div>
));

export const ShadcnRow = createComponentImplementation(RowApi, ({ props, buildChild }) => (
  <div
    style={weightStyle(props.weight)}
    className={cn(
      'flex flex-wrap items-center gap-2 min-w-0',
      JUSTIFY_CLASSES[props.justify ?? 'start'],
      ALIGN_CLASSES[props.align ?? 'center']
    )}
  >
    {renderChildList(props.children as readonly (ResolvedChildRef | string)[] | undefined, buildChild)}
  </div>
));

export const ShadcnList = createComponentImplementation(ListApi, ({ props, buildChild }) => (
  <div
    style={weightStyle(props.weight)}
    className={cn(
      'flex gap-2 min-w-0',
      props.direction === 'horizontal' ? 'flex-row flex-wrap' : 'flex-col',
      ALIGN_CLASSES[props.align ?? 'stretch']
    )}
  >
    {renderChildList(props.children as readonly (ResolvedChildRef | string)[] | undefined, buildChild)}
  </div>
));

export const ShadcnCard = createComponentImplementation(CardApi, ({ props, buildChild }) => (
  <Card style={weightStyle(props.weight)} className="p-3 shadow-sm bg-card text-card-foreground">
    {props.child ? buildChild(props.child) : null}
  </Card>
));

export const ShadcnDivider = createComponentImplementation(DividerApi, ({ props }) => (
  <Separator
    orientation={props.axis === 'vertical' ? 'vertical' : 'horizontal'}
    className={props.axis === 'vertical' ? 'h-4' : 'my-1'}
  />
));

export const ShadcnButton = createComponentImplementation(ButtonApi, ({ props, buildChild }) => {
  const variant =
    props.variant === 'primary'
      ? 'default'
      : props.variant === 'borderless'
        ? 'ghost'
        : 'outline';

  return (
    <Button
      type="button"
      size="sm"
      variant={variant}
      style={weightStyle(props.weight)}
      disabled={props.isValid === false}
      onClick={() => {
        void props.action?.();
      }}
      className="h-8 gap-1.5 text-xs"
    >
      {props.child ? buildChild(props.child) : null}
    </Button>
  );
});

export const ShadcnTextField = createComponentImplementation(
  TextFieldApi,
  ({ props, accessibilityRef, validationErrorsRef }) => {
    const fieldId = React.useId();
    const value = props.value ?? '';
    const errors = props.validationErrors ?? [];

    const handleChange = (next: string) => {
      props.setValue?.(next);
    };

    const inputType =
      props.variant === 'number'
        ? 'number'
        : props.variant === 'obscured'
          ? 'password'
          : 'text';

    return (
      <div style={weightStyle(props.weight)} className="flex flex-col gap-1.5">
        {props.label && (
          <Label htmlFor={fieldId} className="text-xs font-medium text-foreground">
            {props.label}
          </Label>
        )}
        {props.variant === 'longText' ? (
          <Textarea
            id={fieldId}
            ref={accessibilityRef}
            value={value}
            placeholder={props.placeholder}
            rows={3}
            onChange={(e) => handleChange(e.target.value)}
            className="text-xs"
          />
        ) : (
          <Input
            id={fieldId}
            ref={accessibilityRef}
            type={inputType}
            value={value}
            placeholder={props.placeholder}
            onChange={(e) => handleChange(e.target.value)}
            className="h-8 text-xs"
          />
        )}
        {errors.length > 0 && (
          <p ref={validationErrorsRef} className="text-[11px] text-destructive">
            {errors.join(' ')}
          </p>
        )}
      </div>
    );
  }
);

export const ShadcnCheckBox = createComponentImplementation(
  CheckBoxApi,
  ({ props, accessibilityRef, validationErrorsRef }) => {
    const fieldId = React.useId();
    const errors = props.validationErrors ?? [];

    return (
      <div style={weightStyle(props.weight)} className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <Checkbox
            id={fieldId}
            ref={accessibilityRef}
            checked={Boolean(props.value)}
            onCheckedChange={(checked) => {
              props.setValue?.(checked === true);
            }}
          />
          {props.label && (
            <Label htmlFor={fieldId} className="text-xs font-normal text-foreground cursor-pointer">
              {props.label}
            </Label>
          )}
        </div>
        {errors.length > 0 && (
          <p ref={validationErrorsRef} className="text-[11px] text-destructive">
            {errors.join(' ')}
          </p>
        )}
      </div>
    );
  }
);

export const ShadcnTabs = createComponentImplementation(TabsApi, ({ props, buildChild }) => {
  const tabs = props.tabs ?? [];
  if (tabs.length === 0) return null;

  return (
    <Tabs defaultValue="tab-0" style={weightStyle(props.weight)} className="w-full">
      <TabsList className="h-8 w-full justify-start">
        {tabs.map((tab, idx) => (
          <TabsTrigger key={idx} value={`tab-${idx}`} className="text-xs">
            {tab.title ?? `Tab ${idx + 1}`}
          </TabsTrigger>
        ))}
      </TabsList>
      {tabs.map((tab, idx) => (
        <TabsContent key={idx} value={`tab-${idx}`} className="mt-2">
          {tab.child ? buildChild(tab.child) : null}
        </TabsContent>
      ))}
    </Tabs>
  );
});

const SHADCN_BASIC_OVERRIDES: ReadonlyArray<ReactCatalogComponent> = [
  ShadcnText,
  ShadcnColumn,
  ShadcnRow,
  ShadcnList,
  ShadcnCard,
  ShadcnDivider,
  ShadcnButton,
  ShadcnTextField,
  ShadcnCheckBox,
  ShadcnTabs,
];

// ============================================================================
// Frappe Domain A2UI v1.0 Custom Components
// ============================================================================

export const FrappeStatusBadgeApi = {
  name: 'FrappeStatusBadge',
  schema: z.object({
    label: CommonSchemas.DynamicString,
    indicator: CommonSchemas.DynamicString.optional(),
    tone: z.enum(['success', 'warning', 'info', 'danger', 'neutral']).optional(),
  }),
};

export const FrappeStatusBadgeComponent = createComponentImplementation(
  FrappeStatusBadgeApi,
  ({ props }) => (
    <StatusBadge
      indicator={props.indicator}
      tone={(props.tone as StatusTone | undefined) ?? 'neutral'}
      className="shrink-0"
    >
      {props.label ?? ''}
    </StatusBadge>
  )
);

export const FrappeKeyValueListApi = {
  name: 'FrappeKeyValueList',
  schema: z.object({
    items: CommonSchemas.DynamicValue,
  }),
};

export const FrappeKeyValueListComponent = createComponentImplementation(
  FrappeKeyValueListApi,
  ({ props }) => {
    const items = normalizeKeyValueItems(props.items);
    if (items.length === 0) return null;

    return (
      <dl className="grid grid-cols-1 gap-1.5 rounded-md border bg-muted/30 p-2.5 text-xs">
        {items.map((item, idx) => (
          <div key={`${item.label}-${idx}`} className="flex items-baseline justify-between gap-2">
            <dt className="shrink-0 text-muted-foreground">{item.label}</dt>
            <dd className="min-w-0 truncate font-medium text-foreground text-right">
              {item.value}
            </dd>
          </div>
        ))}
      </dl>
    );
  }
);

export const FrappeDocCardApi = {
  name: 'FrappeDocCard',
  schema: z.object({
    doctype: CommonSchemas.DynamicString,
    docname: CommonSchemas.DynamicString,
    title: CommonSchemas.DynamicString.optional(),
    subtitle: CommonSchemas.DynamicString.optional(),
    status: CommonSchemas.DynamicString.optional(),
    indicator: CommonSchemas.DynamicString.optional(),
    onOpen: CommonSchemas.Action.optional(),
  }),
};

export const FrappeDocCardComponent = createComponentImplementation(
  FrappeDocCardApi,
  ({ props }) => {
    const heading = props.title?.trim() || props.docname || props.doctype || 'Document';
    return (
      <Card className="p-3 shadow-sm bg-card text-card-foreground space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <div className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
              <FileText className="size-4" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                {props.doctype}
              </p>
              <p className="truncate text-sm font-semibold text-foreground">{heading}</p>
              {props.docname && heading !== props.docname && (
                <p className="truncate text-xs text-muted-foreground">{props.docname}</p>
              )}
              {props.subtitle && (
                <p className="mt-0.5 text-xs text-muted-foreground">{props.subtitle}</p>
              )}
            </div>
          </div>
          {props.status && (
            <StatusBadge indicator={props.indicator} className="shrink-0">
              {props.status}
            </StatusBadge>
          )}
        </div>
        {props.onOpen && (
          <div className="flex justify-end">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void props.onOpen?.()}
              className="h-7 gap-1 text-xs"
            >
              Open {props.doctype}
              <ArrowUpRight className="size-3.5" />
            </Button>
          </div>
        )}
      </Card>
    );
  }
);

export const FrappeDraftPreviewApi = {
  name: 'FrappeDraftPreview',
  schema: z.object({
    doctype: CommonSchemas.DynamicString,
    summary: CommonSchemas.DynamicString.optional(),
    fields: CommonSchemas.DynamicValue.optional(),
    actionLabel: CommonSchemas.DynamicString.optional(),
    onOpenForm: CommonSchemas.Action.optional(),
  }),
};

export const FrappeDraftPreviewComponent = createComponentImplementation(
  FrappeDraftPreviewApi,
  ({ props }) => {
    const fields = normalizeKeyValueItems(props.fields);

    return (
      <Card className="p-3 shadow-sm bg-card text-card-foreground space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex size-5 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
              <Sparkles className="size-3" />
            </div>
            <span className="truncate text-xs font-semibold text-foreground">
              New {props.doctype}
            </span>
          </div>
          <StatusBadge tone="info" className="shrink-0">
            Draft
          </StatusBadge>
        </div>

        {props.summary && (
          <p className="text-xs text-muted-foreground leading-relaxed">{props.summary}</p>
        )}

        {fields.length > 0 && (
          <dl className="grid grid-cols-1 gap-1.5 rounded-md border bg-muted/30 p-2 text-xs">
            {fields.map((field, idx) => (
              <div key={`${field.label}-${idx}`} className="flex items-baseline justify-between gap-2">
                <dt className="shrink-0 text-muted-foreground">{field.label}</dt>
                <dd className="min-w-0 truncate font-medium text-foreground text-right">
                  {field.value}
                </dd>
              </div>
            ))}
          </dl>
        )}

        {props.onOpenForm && (
          <div className="flex justify-end">
            <Button
              type="button"
              size="sm"
              onClick={() => void props.onOpenForm?.()}
              className="h-7 gap-1 text-xs"
            >
              {props.actionLabel || `Open ${props.doctype} Form`}
              <ArrowUpRight className="size-3.5" />
            </Button>
          </div>
        )}
      </Card>
    );
  }
);

interface DataTableColumn {
  key: string;
  label: string;
  format?: string;
}

interface DataTableRoute {
  doctype: string;
  name: string;
}

interface DataTableRowItem {
  values: Record<string, unknown>;
  route?: DataTableRoute;
}

interface KpiMetricItem {
  label: string;
  value: string | number;
  format?: string;
  trend?: 'up' | 'down' | 'flat';
  trendValue?: string;
}

interface StatusListEntry {
  label: string;
  status: string;
  color?: string;
  route?: DataTableRoute;
}

interface ChartDatasetEntry {
  name: string;
  values: ReadonlyArray<number | null>;
}

function parseDocRoute(raw: unknown): DataTableRoute | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const rec = raw as Record<string, unknown>;
  const doctype = typeof rec.doctype === 'string' ? rec.doctype.trim() : '';
  const name = typeof rec.name === 'string' ? rec.name.trim() : '';
  return doctype && name ? { doctype, name } : undefined;
}

function formatMetricOrCellValue(value: unknown, format?: string, currency?: string): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (format === 'percent') {
      return `${value.toLocaleString(undefined, { maximumFractionDigits: 2 })}%`;
    }
    if (format === 'currency') {
      if (currency && /^[A-Z]{3}$/i.test(currency)) {
        try {
          return new Intl.NumberFormat(undefined, {
            style: 'currency',
            currency: currency.toUpperCase(),
            maximumFractionDigits: 2,
          }).format(value);
        } catch {
          // Fall through to plain formatted number
        }
      }
      return value.toLocaleString(undefined, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
    }
    if (format === 'number') {
      return value.toLocaleString();
    }
    return value.toLocaleString();
  }
  return String(value);
}

function normalizeTableColumns(raw: unknown): DataTableColumn[] {
  if (!Array.isArray(raw)) return [];
  const out: DataTableColumn[] = [];
  for (const col of raw) {
    if (!col || typeof col !== 'object') continue;
    const rec = col as Record<string, unknown>;
    const key = typeof rec.key === 'string' ? rec.key : '';
    const label = typeof rec.label === 'string' && rec.label ? rec.label : key;
    if (!key) continue;
    out.push({
      key,
      label,
      format: typeof rec.format === 'string' ? rec.format : undefined,
    });
  }
  return out;
}

function normalizeTableRows(raw: unknown): DataTableRowItem[] {
  if (!Array.isArray(raw)) return [];
  const out: DataTableRowItem[] = [];
  for (const row of raw) {
    if (!row || typeof row !== 'object') continue;
    const rec = row as Record<string, unknown>;
    const values =
      rec.values && typeof rec.values === 'object' && !Array.isArray(rec.values)
        ? (rec.values as Record<string, unknown>)
        : rec;
    out.push({
      values,
      route: parseDocRoute(rec.route),
    });
  }
  return out;
}

export const FrappeDataTableApi = {
  name: 'FrappeDataTable',
  schema: z.object({
    title: CommonSchemas.DynamicString.optional(),
    columns: CommonSchemas.DynamicValue,
    rows: CommonSchemas.DynamicValue,
  }),
};

export const FrappeDataTableComponent = createComponentImplementation(
  FrappeDataTableApi,
  ({ props }) => {
    const surface = useA2uiSurface();
    const columns = useMemo(() => normalizeTableColumns(props.columns), [props.columns]);
    const rows = useMemo(() => normalizeTableRows(props.rows), [props.rows]);
    const [sortKey, setSortKey] = useState<string | null>(null);
    const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

    const sortedRows = useMemo(() => {
      if (!sortKey) return rows;
      return [...rows].sort((a, b) => {
        const av = a.values[sortKey];
        const bv = b.values[sortKey];
        if (av === bv) return 0;
        if (av === null || av === undefined) return 1;
        if (bv === null || bv === undefined) return -1;
        if (typeof av === 'number' && typeof bv === 'number') {
          return sortDir === 'asc' ? av - bv : bv - av;
        }
        const cmp = String(av).localeCompare(String(bv), undefined, { numeric: true });
        return sortDir === 'asc' ? cmp : -cmp;
      });
    }, [rows, sortKey, sortDir]);

    const toggleSort = (key: string) => {
      if (sortKey === key) {
        setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
      } else {
        setSortKey(key);
        setSortDir('asc');
      }
    };

    const handleOpenRow = (route: DataTableRoute) => {
      if (!surface) return;
      void surface.dispatchAction(
        {
          event: {
            name: 'frappe.open_doc',
            context: { doctype: route.doctype, name: route.name },
          },
        },
        'frappe-data-table'
      );
    };

    return (
      <Card
        data-testid="a2ui-frappe-table"
        className="flex flex-col gap-2 overflow-hidden bg-card p-3 text-card-foreground shadow-sm"
      >
        <div className="flex items-center justify-between gap-2">
          {props.title && <p className="truncate text-xs font-semibold text-foreground">{props.title}</p>}
          <Badge variant="secondary" className="shrink-0 text-[10px] font-normal">
            {rows.length} {rows.length === 1 ? 'row' : 'rows'}
          </Badge>
        </div>
        {columns.length === 0 || rows.length === 0 ? (
          <p className="py-2 text-xs text-muted-foreground">No records found.</p>
        ) : (
          <div className="max-h-64 overflow-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  {columns.map((col) => (
                    <TableHead key={col.key} className="h-8 px-2 text-[11px]">
                      <button
                        type="button"
                        onClick={() => toggleSort(col.key)}
                        className="inline-flex items-center gap-1 font-medium text-muted-foreground hover:text-foreground"
                      >
                        <span>{col.label}</span>
                        <ArrowUpDown className="size-3 shrink-0 opacity-60" />
                      </button>
                    </TableHead>
                  ))}
                  {rows.some((r) => r.route) && <TableHead className="h-8 w-8 px-1" />}
                </TableRow>
              </TableHeader>
              <TableBody>
                {sortedRows.map((row, rowIdx) => (
                  <TableRow
                    key={row.route ? `${row.route.doctype}:${row.route.name}:${rowIdx}` : `row-${rowIdx}`}
                    className={row.route ? 'cursor-pointer' : undefined}
                    onClick={row.route ? () => handleOpenRow(row.route!) : undefined}
                  >
                    {columns.map((col) => {
                      const numeric =
                        col.format === 'currency' ||
                        col.format === 'number' ||
                        col.format === 'percent';
                      return (
                        <TableCell
                          key={col.key}
                          className={cn(
                            'max-w-[160px] truncate px-2 py-1.5 text-xs',
                            numeric && 'text-right tabular-nums'
                          )}
                        >
                          {formatMetricOrCellValue(row.values[col.key], col.format)}
                        </TableCell>
                      );
                    })}
                    {rows.some((r) => r.route) && (
                      <TableCell className="px-1 py-1.5 text-right">
                        {row.route && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={`Open ${row.route.doctype} ${row.route.name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleOpenRow(row.route!);
                            }}
                            className="size-6 text-muted-foreground hover:text-foreground"
                          >
                            <ArrowUpRight className="size-3.5" />
                          </Button>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>
    );
  }
);

function normalizeKpiMetrics(raw: unknown): KpiMetricItem[] {
  if (!Array.isArray(raw)) return [];
  const out: KpiMetricItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const label = typeof rec.label === 'string' ? rec.label : '';
    const value =
      typeof rec.value === 'number' || typeof rec.value === 'string' ? rec.value : '';
    if (!label && value === '') continue;
    const trend =
      rec.trend === 'up' || rec.trend === 'down' || rec.trend === 'flat' ? rec.trend : undefined;
    const trendValue =
      typeof rec.trend_value === 'string'
        ? rec.trend_value
        : typeof rec.trendValue === 'string'
          ? rec.trendValue
          : undefined;
    out.push({
      label,
      value,
      format: typeof rec.format === 'string' ? rec.format : undefined,
      trend,
      trendValue,
    });
  }
  return out;
}

export const FrappeKpiGridApi = {
  name: 'FrappeKpiGrid',
  schema: z.object({
    metrics: CommonSchemas.DynamicValue,
  }),
};

export const FrappeKpiGridComponent = createComponentImplementation(
  FrappeKpiGridApi,
  ({ props }) => {
    const metrics = normalizeKpiMetrics(props.metrics);
    if (metrics.length === 0) return null;

    return (
      <div
        data-testid="a2ui-frappe-kpi-grid"
        className={cn(
          'grid gap-2',
          metrics.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
        )}
      >
        {metrics.map((metric, idx) => (
          <Card
            key={`${metric.label}-${idx}`}
            className="flex flex-col gap-1 bg-card p-2.5 text-card-foreground shadow-sm"
          >
            <span className="truncate text-[11px] font-medium text-muted-foreground">
              {metric.label}
            </span>
            <span className="truncate text-base font-semibold tabular-nums text-foreground">
              {formatMetricOrCellValue(metric.value, metric.format)}
            </span>
            {(metric.trend || metric.trendValue) && (
              <div className="flex items-center gap-1 pt-0.5">
                <StatusBadge
                  tone={
                    metric.trend === 'up'
                      ? 'success'
                      : metric.trend === 'down'
                        ? 'danger'
                        : 'neutral'
                  }
                  className="gap-1 px-1.5 py-0 text-[10px]"
                >
                  {metric.trend === 'up' && <TrendingUp className="size-2.5" />}
                  {metric.trend === 'down' && <TrendingDown className="size-2.5" />}
                  {metric.trend === 'flat' && <Minus className="size-2.5" />}
                  <span>{metric.trendValue ?? metric.trend}</span>
                </StatusBadge>
              </div>
            )}
          </Card>
        ))}
      </div>
    );
  }
);

function normalizeStatusItems(raw: unknown): StatusListEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: StatusListEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const label = typeof rec.label === 'string' ? rec.label : '';
    const status = typeof rec.status === 'string' ? rec.status : '';
    if (!label && !status) continue;
    out.push({
      label,
      status,
      color: typeof rec.color === 'string' ? rec.color : undefined,
      route: parseDocRoute(rec.route),
    });
  }
  return out;
}

export const FrappeStatusListApi = {
  name: 'FrappeStatusList',
  schema: z.object({
    title: CommonSchemas.DynamicString.optional(),
    items: CommonSchemas.DynamicValue,
  }),
};

export const FrappeStatusListComponent = createComponentImplementation(
  FrappeStatusListApi,
  ({ props }) => {
    const surface = useA2uiSurface();
    const items = normalizeStatusItems(props.items);
    if (items.length === 0) return null;

    const handleOpen = (route: DataTableRoute) => {
      if (!surface) return;
      void surface.dispatchAction(
        {
          event: {
            name: 'frappe.open_doc',
            context: { doctype: route.doctype, name: route.name },
          },
        },
        'frappe-status-list'
      );
    };

    return (
      <Card
        data-testid="a2ui-frappe-status-list"
        className="flex flex-col gap-2 bg-card p-3 text-card-foreground shadow-sm"
      >
        {props.title && <p className="truncate text-xs font-semibold text-foreground">{props.title}</p>}
        <ul className="flex flex-col divide-y divide-border">
          {items.map((item, idx) => (
            <li
              key={`${item.label}-${idx}`}
              className="flex items-center justify-between gap-2 py-1.5 first:pt-0 last:pb-0"
            >
              {item.route ? (
                <button
                  type="button"
                  onClick={() => handleOpen(item.route!)}
                  className="inline-flex min-w-0 flex-1 items-center gap-1 truncate text-left text-xs font-medium text-foreground hover:text-primary"
                >
                  <span className="truncate">{item.label}</span>
                  <ArrowUpRight className="size-3 shrink-0 opacity-70" />
                </button>
              ) : (
                <span className="min-w-0 flex-1 truncate text-xs text-foreground">{item.label}</span>
              )}
              <StatusBadge indicator={item.color} className="shrink-0">
                {item.status}
              </StatusBadge>
            </li>
          ))}
        </ul>
      </Card>
    );
  }
);

function normalizeChartDatasets(raw: unknown): ChartDatasetEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: ChartDatasetEntry[] = [];
  for (const ds of raw) {
    if (!ds || typeof ds !== 'object') continue;
    const rec = ds as Record<string, unknown>;
    const name = typeof rec.name === 'string' ? rec.name : 'Series';
    const rawValues = Array.isArray(rec.values) ? rec.values : [];
    const values = rawValues.map((v) =>
      typeof v === 'number' && Number.isFinite(v) ? v : null
    );
    out.push({ name, values });
  }
  return out;
}

export const FrappeChartCardApi = {
  name: 'FrappeChartCard',
  schema: z.object({
    title: CommonSchemas.DynamicString.optional(),
    chartType: CommonSchemas.DynamicString.optional(),
    labels: CommonSchemas.DynamicValue,
    datasets: CommonSchemas.DynamicValue,
    format: CommonSchemas.DynamicString.optional(),
    currency: CommonSchemas.DynamicString.optional(),
  }),
};

export const FrappeChartCardComponent = createComponentImplementation(
  FrappeChartCardApi,
  ({ props }) => {
    const labels = Array.isArray(props.labels)
      ? props.labels.map((item) => String(item ?? ''))
      : [];
    const datasets = normalizeChartDatasets(props.datasets);

    const maxAbsValue = useMemo(() => {
      let max = 0;
      for (const ds of datasets) {
        for (const val of ds.values) {
          if (typeof val === 'number') {
            max = Math.max(max, Math.abs(val));
          }
        }
      }
      return max || 1;
    }, [datasets]);

    const barClasses = [
      'bg-primary',
      'bg-info',
      'bg-warning',
      'bg-indicator-cyan',
      'bg-destructive',
    ];

    return (
      <Card
        data-testid="a2ui-frappe-chart"
        className="flex flex-col gap-2.5 bg-card p-3 text-card-foreground shadow-sm"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <BarChart3 className="size-3.5 shrink-0 text-primary" />
            <span className="truncate text-xs font-semibold text-foreground">
              {props.title || 'Chart'}
            </span>
          </div>
          {props.chartType && (
            <Badge variant="outline" className="shrink-0 text-[10px] capitalize">
              {props.chartType}
            </Badge>
          )}
        </div>

        {datasets.length > 1 && (
          <div className="flex flex-wrap gap-2">
            {datasets.map((ds, dsIdx) => (
              <div key={`${ds.name}-${dsIdx}`} className="flex items-center gap-1 text-[11px] text-muted-foreground">
                <span
                  aria-hidden="true"
                  className={cn('size-2 rounded-full', barClasses[dsIdx % barClasses.length])}
                />
                <span>{ds.name}</span>
              </div>
            ))}
          </div>
        )}

        {labels.length === 0 || datasets.length === 0 ? (
          <p className="py-2 text-xs text-muted-foreground">No chart data available.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {labels.slice(0, 12).map((label, labelIdx) => (
              <div key={`${label}-${labelIdx}`} className="flex flex-col gap-1">
                <div className="flex items-baseline justify-between gap-2 text-[11px]">
                  <span className="truncate text-muted-foreground">{label}</span>
                  <span className="shrink-0 font-medium tabular-nums text-foreground">
                    {datasets
                      .map((ds) =>
                        formatMetricOrCellValue(
                          ds.values[labelIdx],
                          props.format,
                          props.currency
                        )
                      )
                      .join(' · ')}
                  </span>
                </div>
                <div className="flex flex-col gap-1">
                  {datasets.map((ds, dsIdx) => {
                    const val = ds.values[labelIdx];
                    const pct =
                      typeof val === 'number'
                        ? Math.max(2, Math.round((Math.abs(val) / maxAbsValue) * 100))
                        : 0;
                    return (
                      <div
                        key={`${ds.name}-${labelIdx}-${dsIdx}`}
                        className="h-2 w-full overflow-hidden rounded-full bg-muted"
                      >
                        {val !== null && (
                          <div
                            className={cn(
                              'h-full rounded-full transition-all',
                              barClasses[dsIdx % barClasses.length]
                            )}
                            style={{ width: `${pct}%` }}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    );
  }
);

const VALID_GRID_COLUMN_TYPES = new Set<GridColumnType>([
  'text',
  'number',
  'currency',
  'percent',
  'select',
  'date',
  'checkbox',
  'link',
  'formula',
]);

const VALID_GRID_SUMMARIES = new Set<GridSummaryType>(['sum', 'avg', 'count', 'min', 'max']);

function normalizeEditableGridColumns(raw: unknown): GridColumnDef[] {
  if (!Array.isArray(raw)) return [];
  const out: GridColumnDef[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const key = typeof rec.key === 'string' ? rec.key.trim() : '';
    if (!key) continue;
    const label = typeof rec.label === 'string' && rec.label.trim() ? rec.label.trim() : key;
    const rawType = typeof rec.type === 'string' ? (rec.type as GridColumnType) : 'text';
    const type: GridColumnType = VALID_GRID_COLUMN_TYPES.has(rawType) ? rawType : 'text';
    const rawSummary =
      typeof rec.summary === 'string' ? (rec.summary as GridSummaryType) : undefined;
    const summary = rawSummary && VALID_GRID_SUMMARIES.has(rawSummary) ? rawSummary : undefined;

    out.push({
      key,
      label,
      type,
      ...(typeof rec.width === 'number' && rec.width > 0 ? { width: rec.width } : {}),
      ...(typeof rec.editable === 'boolean' ? { editable: rec.editable } : {}),
      ...(typeof rec.required === 'boolean' ? { required: rec.required } : {}),
      ...(Array.isArray(rec.options)
        ? { options: rec.options.map((o) => String(o ?? '')).filter(Boolean) }
        : {}),
      ...(typeof rec.linkDoctype === 'string' && rec.linkDoctype
        ? { linkDoctype: rec.linkDoctype }
        : {}),
      ...(typeof rec.formula === 'string' && rec.formula ? { formula: rec.formula } : {}),
      ...(summary ? { summary } : {}),
    });
  }
  return out;
}

function normalizeEditableGridRows(raw: unknown): GridRowData[] {
  if (!Array.isArray(raw)) return [];
  const out: GridRowData[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const entry = raw[i];
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const id =
      typeof rec.id === 'string' && rec.id.trim()
        ? rec.id.trim()
        : typeof rec.name === 'string' && rec.name.trim()
          ? rec.name.trim()
          : `row-${i + 1}`;
    const values =
      rec.values && typeof rec.values === 'object' && !Array.isArray(rec.values)
        ? (rec.values as Record<string, unknown>)
        : Object.fromEntries(
            Object.entries(rec).filter(
              ([k]) => k !== 'id' && k !== 'parentId' && k !== 'isGroup' && k !== 'formulas' && k !== 'meta'
            )
          );
    out.push({
      id,
      ...(typeof rec.parentId === 'string' ? { parentId: rec.parentId } : {}),
      ...(typeof rec.isGroup === 'boolean' ? { isGroup: rec.isGroup } : {}),
      values,
    });
  }
  return out;
}

export const FrappeEditableGridApi = {
  name: 'FrappeEditableGrid',
  schema: z.object({
    title: CommonSchemas.DynamicString.optional(),
    columns: CommonSchemas.DynamicValue,
    rows: CommonSchemas.DynamicValue.optional(),
    commands: CommonSchemas.DynamicValue.optional(),
    applyLabel: CommonSchemas.DynamicString.optional(),
    readOnly: CommonSchemas.DynamicValue.optional(),
  }),
};

export const FrappeEditableGridComponent = createComponentImplementation(
  FrappeEditableGridApi,
  ({ props }) => {
    const surface = useA2uiSurface();
    const columns = useMemo(() => normalizeEditableGridColumns(props.columns), [props.columns]);
    const initialRows = useMemo(() => normalizeEditableGridRows(props.rows), [props.rows]);

    const [gridState, setGridState] = useState<EditableGridState>(() =>
      createGridState({ columns, rows: initialRows })
    );

    // Re-initialize local preview state if columns/rows payload arrives via streaming data model update
    const payloadSignature = useMemo(
      () => `${columns.map((c) => c.key).join(',')}:${initialRows.length}`,
      [columns, initialRows.length]
    );
    const [lastSignature, setLastSignature] = useState(payloadSignature);
    if (payloadSignature !== lastSignature) {
      setLastSignature(payloadSignature);
      setGridState(createGridState({ columns, rows: initialRows }));
    }

    const handleApplyToWorkspace = () => {
      if (!surface) return;
      const pendingDeleted = getPendingDeletedRowIds(gridState.aiDiffs);
      const activeRows = gridState.rows.filter((r) => !pendingDeleted.has(r.id));

      const hasExplicitCommands =
        Array.isArray(props.commands) &&
        props.commands.length > 0 &&
        gridState.dirtyRowIds.length === 0 &&
        gridState.deletedRowIds.length === 0;

      const commands: unknown[] = hasExplicitCommands
        ? (props.commands as unknown[])
        : ([
            {
              type: 'upsertRows',
              rows: activeRows.map((r) => ({
                id: r.id,
                ...(r.parentId ? { parentId: r.parentId } : {}),
                ...(r.isGroup ? { isGroup: r.isGroup } : {}),
                values: r.values,
                ...(r.formulas ? { formulas: r.formulas } : {}),
              })),
            },
          ] satisfies GridCommand[]);

      void surface.dispatchAction(
        {
          event: {
            name: 'grid.applyCommands',
            context: { commands },
          },
        },
        'frappe-editable-grid'
      );
    };

    const isReadOnly = props.readOnly === true;

    return (
      <Card
        data-testid="a2ui-frappe-editable-grid"
        className="flex flex-col gap-2.5 overflow-hidden bg-card p-3 text-card-foreground shadow-sm"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <Sparkles className="size-3.5 shrink-0 text-primary" />
            <span className="truncate text-xs font-semibold text-foreground">
              {props.title || 'Editable Sheet Proposal'}
            </span>
          </div>
          <Button
            type="button"
            size="sm"
            data-testid="a2ui-editable-grid-apply"
            onClick={handleApplyToWorkspace}
            className="h-7 gap-1 px-2.5 text-xs"
          >
            <span>{props.applyLabel || 'Apply to Workspace'}</span>
          </Button>
        </div>

        <EditableGrid
          state={gridState}
          onStateChange={setGridState}
          readOnly={isReadOnly}
          publishAiContext={false}
          listenAiCommands={false}
          maxHeightClassName="max-h-64"
        />
      </Card>
    );
  }
);

function normalizeA2uiGanttTasks(raw: unknown): GanttTask[] {
  if (!Array.isArray(raw)) return [];
  const out: GanttTask[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const entry = raw[i];
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const id =
      typeof rec.id === 'string' && rec.id.trim()
        ? rec.id.trim()
        : typeof rec.name === 'string' && rec.name.trim()
          ? rec.name.trim()
          : `gantt-task-${i + 1}`;
    const title =
      typeof rec.title === 'string' && rec.title.trim()
        ? rec.title.trim()
        : typeof rec.subject === 'string' && rec.subject.trim()
          ? rec.subject.trim()
          : id;
    const start = toIsoDateString(typeof rec.start === 'string' ? rec.start : undefined);
    const end = toIsoDateString(
      typeof rec.end === 'string' ? rec.end : undefined,
      start
    );
    const progress =
      typeof rec.progress === 'number' && Number.isFinite(rec.progress)
        ? Math.max(0, Math.min(100, Math.round(rec.progress)))
        : 0;

    out.push({
      id,
      title,
      start,
      end: end < start ? start : end,
      progress,
      ...(typeof rec.parentId === 'string' && rec.parentId ? { parentId: rec.parentId } : {}),
      ...(typeof rec.isGroup === 'boolean' ? { isGroup: rec.isGroup } : {}),
      ...(typeof rec.isMilestone === 'boolean' ? { isMilestone: rec.isMilestone } : {}),
      ...(typeof rec.status === 'string' ? { status: rec.status } : {}),
      ...(typeof rec.baselineStart === 'string' ? { baselineStart: rec.baselineStart } : {}),
      ...(typeof rec.baselineEnd === 'string' ? { baselineEnd: rec.baselineEnd } : {}),
    });
  }
  return out;
}

function normalizeA2uiGanttDependencies(raw: unknown): GanttDependency[] {
  if (!Array.isArray(raw)) return [];
  const validTypes = new Set<GanttDependencyType>(['FS', 'SS', 'FF', 'SF']);
  const out: GanttDependency[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const entry = raw[i];
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const fromTaskId = typeof rec.fromTaskId === 'string' ? rec.fromTaskId.trim() : '';
    const toTaskId = typeof rec.toTaskId === 'string' ? rec.toTaskId.trim() : '';
    if (!fromTaskId || !toTaskId) continue;
    const rawType = typeof rec.type === 'string' ? (rec.type as GanttDependencyType) : 'FS';
    const type: GanttDependencyType = validTypes.has(rawType) ? rawType : 'FS';
    const id =
      typeof rec.id === 'string' && rec.id.trim()
        ? rec.id.trim()
        : `dep-${fromTaskId}-${toTaskId}-${i + 1}`;
    out.push({
      id,
      fromTaskId,
      toTaskId,
      type,
      ...(typeof rec.lagDays === 'number' && Number.isFinite(rec.lagDays)
        ? { lagDays: Math.trunc(rec.lagDays) }
        : {}),
    });
  }
  return out;
}

export const FrappeGanttChartApi = {
  name: 'FrappeGanttChart',
  schema: z.object({
    title: CommonSchemas.DynamicString.optional(),
    tasks: CommonSchemas.DynamicValue,
    dependencies: CommonSchemas.DynamicValue.optional(),
    commands: CommonSchemas.DynamicValue.optional(),
    applyLabel: CommonSchemas.DynamicString.optional(),
    defaultZoom: CommonSchemas.DynamicString.optional(),
    readOnly: CommonSchemas.DynamicValue.optional(),
  }),
};

export const FrappeGanttChartComponent = createComponentImplementation(
  FrappeGanttChartApi,
  ({ props }) => {
    const surface = useA2uiSurface();
    const initialTasks = useMemo(() => normalizeA2uiGanttTasks(props.tasks), [props.tasks]);
    const initialDeps = useMemo(
      () => normalizeA2uiGanttDependencies(props.dependencies),
      [props.dependencies]
    );
    const zoom: GanttZoom =
      props.defaultZoom === 'day' ||
      props.defaultZoom === 'week' ||
      props.defaultZoom === 'month' ||
      props.defaultZoom === 'quarter'
        ? props.defaultZoom
        : 'week';

    const [ganttState, setGanttState] = useState<GanttState>(() =>
      createGanttState({
        tasks: initialTasks,
        dependencies: initialDeps,
        zoom,
        showCriticalPath: true,
      })
    );

    const payloadSignature = useMemo(
      () => `${initialTasks.map((t) => `${t.id}:${t.start}:${t.end}`).join('|')}#${initialDeps.length}`,
      [initialTasks, initialDeps.length]
    );
    const [lastSignature, setLastSignature] = useState(payloadSignature);
    if (payloadSignature !== lastSignature) {
      setLastSignature(payloadSignature);
      setGanttState(
        createGanttState({
          tasks: initialTasks,
          dependencies: initialDeps,
          zoom,
          showCriticalPath: true,
        })
      );
    }

    const handleApplySchedule = () => {
      if (!surface) return;
      const pendingRemoved = getPendingRemovedTaskIds(ganttState.aiDiffs);
      const activeTasks = ganttState.tasks.filter((t) => !pendingRemoved.has(t.id));

      const hasExplicitCommands =
        Array.isArray(props.commands) &&
        props.commands.length > 0 &&
        ganttState.dirtyTaskIds.length === 0 &&
        ganttState.deletedTaskIds.length === 0;

      const synthesizedCommands: GanttCommand[] = [
        ...(activeTasks.length > 0
          ? [
              {
                type: 'upsertTasks' as const,
                tasks: activeTasks.map((t) => ({
                  id: t.id,
                  title: t.title,
                  start: t.start,
                  end: t.end,
                  progress: t.progress,
                  ...(t.parentId ? { parentId: t.parentId } : {}),
                  ...(t.isGroup ? { isGroup: t.isGroup } : {}),
                  ...(t.isMilestone ? { isMilestone: t.isMilestone } : {}),
                })),
              },
            ]
          : []),
        ...ganttState.dependencies.map((d) => ({
          type: 'addDependency' as const,
          id: d.id,
          fromTaskId: d.fromTaskId,
          toTaskId: d.toTaskId,
          linkType: d.type,
          ...(d.lagDays !== undefined ? { lagDays: d.lagDays } : {}),
        })),
      ];

      const commands: unknown[] = hasExplicitCommands
        ? (props.commands as unknown[])
        : synthesizedCommands;

      void surface.dispatchAction(
        {
          event: {
            name: 'gantt.applyCommands',
            context: { commands },
          },
        },
        'frappe-gantt-chart'
      );
    };

    const isReadOnly = props.readOnly === true;

    return (
      <Card
        data-testid="a2ui-frappe-gantt-chart"
        className="flex flex-col gap-2.5 overflow-hidden bg-card p-3 text-card-foreground shadow-sm"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <Sparkles className="size-3.5 shrink-0 text-primary" />
            <span className="truncate text-xs font-semibold text-foreground">
              {props.title || 'Schedule Proposal'}
            </span>
          </div>
          <Button
            type="button"
            size="sm"
            data-testid="a2ui-gantt-apply"
            onClick={handleApplySchedule}
            className="h-7 gap-1 px-2.5 text-xs"
          >
            <span>{props.applyLabel || 'Apply Schedule'}</span>
          </Button>
        </div>

        <GanttChart
          state={ganttState}
          onStateChange={setGanttState}
          readOnly={isReadOnly}
          compact
          publishAiContext={false}
          listenAiCommands={false}
          heightClassName="h-60"
        />
      </Card>
    );
  }
);

export const FRAPPE_A2UI_COMPONENTS: ReadonlyArray<ReactCatalogComponent> = [
  FrappeStatusBadgeComponent,
  FrappeKeyValueListComponent,
  FrappeDocCardComponent,
  FrappeDraftPreviewComponent,
  FrappeDataTableComponent,
  FrappeKpiGridComponent,
  FrappeStatusListComponent,
  FrappeChartCardComponent,
  FrappeEditableGridComponent,
  FrappeGanttChartComponent,
];

/**
 * Builds the ordered list of A2UI catalogs for `MessageProcessor`:
 * 1. Standard A2UI v1.0 basic catalog with shadcn/design-token React overrides.
 * 2. Frappe-extended A2UI v1.0 catalog (`FRAPPE_A2UI_CATALOG_ID`) including Frappe domain
 *    components and any extension-registered components from `AiRegistry`.
 * 3. Standard A2UI v0.9 basic catalog for backward compatibility with pre-1.0 agents.
 */
export function createFrappeA2uiCatalogs(
  extraComponents: readonly ReactCatalogComponent[] = []
): Catalog<ReactCatalogComponent>[] {
  const overrideMap = new Map<string, ReactCatalogComponent>(
    SHADCN_BASIC_OVERRIDES.map((comp) => [comp.name, comp])
  );

  const mergedBasicV1Components: ReactCatalogComponent[] = Array.from(
    basicCatalog.components.values()
  ).map((comp) => overrideMap.get(comp.name) ?? comp);

  const themedBasicCatalogV1 = basicCatalog.copyWith<ReactCatalogComponent>({
    components: mergedBasicV1Components,
  });

  const frappeComponentsMap = new Map<string, ReactCatalogComponent>();
  for (const comp of mergedBasicV1Components) {
    frappeComponentsMap.set(comp.name, comp);
  }
  for (const comp of FRAPPE_A2UI_COMPONENTS) {
    frappeComponentsMap.set(comp.name, comp);
  }
  for (const comp of extraComponents) {
    frappeComponentsMap.set(comp.name, comp);
  }

  const frappeCatalogV1 = themedBasicCatalogV1.derive<ReactCatalogComponent>({
    catalogId: FRAPPE_A2UI_CATALOG_ID,
    components: Array.from(frappeComponentsMap.values()),
  });

  // Also allow v0.9 surfaces seamlessly
  const compatBasicV09: Catalog<ReactCatalogComponent> = basicCatalogV09;

  return [themedBasicCatalogV1, frappeCatalogV1, compatBasicV09];
}
