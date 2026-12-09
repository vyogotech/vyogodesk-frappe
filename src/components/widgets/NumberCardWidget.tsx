import React, { useState, useEffect, useCallback } from 'react';
import { Link, useInRouterContext } from 'react-router-dom';
import { Activity, ArrowUpRight } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Skeleton } from '../ui/skeleton';
import { getFrappeClient } from '../../lib/api/client';
import { formatNumber } from '../../lib/format/formatNumber';
import { formatCurrency } from '../../lib/format/formatCurrency';
import { getAllFilters, getFilterTuples } from '../../lib/frappe/reportUtils';
import { resolveDynamicFilters, resolveDynamicFilterTuples } from '../../lib/frappe/dynamicFilters';

interface NumberCardProps {
  cardName: string;
  /** Optional display label override from Workspace `number_cards` child table. */
  label?: string;
  col?: number;
  /** Incrementing token from parent DashboardView "Refresh All" to reload live data. */
  refreshToken?: number;
}

interface NumberCardDoc {
  name?: string;
  label?: string;
  type?: 'Document Type' | 'Report' | 'Custom' | string;
  function?: 'Count' | 'Sum' | 'Average' | 'Minimum' | 'Maximum' | string;
  aggregate_function_based_on?: string;
  document_type?: string;
  report_name?: string;
  report_field?: string;
  report_function?: 'Sum' | 'Average' | 'Minimum' | 'Maximum' | string;
  method?: string;
  currency?: string;
  show_full_number?: 0 | 1;
  filters_json?: string;
  dynamic_filters_json?: string;
}

function aggregateReportValues(fn: string | undefined, values: number[]): number {
  if (values.length === 0) return 0;
  switch (fn) {
    case 'Average':
      return values.reduce((acc, v) => acc + v, 0) / values.length;
    case 'Minimum':
      return Math.min(...values);
    case 'Maximum':
      return Math.max(...values);
    case 'Sum':
    default:
      return values.reduce((acc, v) => acc + v, 0);
  }
}

function extractReportColumnValues(
  rows: (Record<string, unknown> | unknown[])[],
  columns: (string | { fieldname?: string; label?: string })[],
  field: string
): number[] {
  const colIndex = columns.findIndex((col) => {
    const colName = typeof col === 'string' ? col.split(':')[0] : col.fieldname || col.label;
    return colName === field;
  });

  const vals: number[] = [];
  for (const row of rows) {
    if (!row) continue;
    const raw = Array.isArray(row) ? (colIndex >= 0 ? row[colIndex] : undefined) : row[field];
    const num = Number(raw);
    if (raw !== null && raw !== undefined && raw !== '' && Number.isFinite(num)) {
      vals.push(num);
    }
  }
  return vals;
}

/**
 * Renders a Frappe `Number Card` widget (Document Type, Report, or Custom), matching Desk's
 * `number_card_widget.js` API contract including `dynamic_filters_json`, `show_full_number`,
 * `currency`, and click-through navigation to the backing DocType or Report.
 */
export function NumberCardWidget({ cardName, label, refreshToken = 0 }: NumberCardProps) {
  const inRouter = useInRouterContext();
  const [title, setTitle] = useState<string>(label || cardName);
  const [value, setValue] = useState<number | string>('--');
  const [currency, setCurrency] = useState<string | undefined>(undefined);
  const [isCountCard, setIsCountCard] = useState<boolean>(false);
  const [showFullNumber, setShowFullNumber] = useState<boolean>(false);
  const [targetRoute, setTargetRoute] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadNumberCardData = useCallback(async () => {
    setIsLoading(true);
    try {
      const client = getFrappeClient();

      // client.getDoc IS frappe.desk.form.load.getdoc — the same endpoint Desk uses via
      // frappe.model.with_doc, with the same permission behaviour.
      const docResponse = await client.getDoc('Number Card', cardName);
      const doc = (docResponse?.doc ?? null) as unknown as NumberCardDoc | null;
      if (!doc) {
        setTitle(cardName);
        setValue('--');
        setTargetRoute(null);
        return;
      }

      const cardType = doc.type || 'Document Type';
      // Mirror Frappe Desk `number_card_widget.js:206-218`: Document Type Count cards render
      // plain integer counts and ignore `doc.currency` (which Frappe auto-populates with company currency).
      const isDocTypeCount = cardType === 'Document Type' && (doc.function || 'Count') === 'Count';
      setIsCountCard(isDocTypeCount);
      setTitle(label || doc.label || cardName);
      setCurrency(
        !isDocTypeCount && typeof doc.currency === 'string' && doc.currency ? doc.currency : undefined
      );
      setShowFullNumber(Boolean(doc.show_full_number));

      if (cardType === 'Report' && doc.report_name) {
        setTargetRoute(`/reports/${encodeURIComponent(doc.report_name)}`);
        const reportFilters = {
          ...getAllFilters({ filters_json: doc.filters_json }),
          ...(await resolveDynamicFilters(doc.dynamic_filters_json)),
        };

        const reportResult = await client.call<{
          result?: (Record<string, unknown> | unknown[])[];
          columns?: (string | { fieldname?: string; label?: string })[];
        }>('frappe.desk.query_report.run', {
          report_name: doc.report_name,
          filters: reportFilters,
          ignore_prepared_report: 1,
        });

        const vals = doc.report_field
          ? extractReportColumnValues(
              reportResult?.result ?? [],
              reportResult?.columns ?? [],
              doc.report_field
            )
          : [];
        setValue(aggregateReportValues(doc.report_function, vals));
        return;
      }

      if (cardType === 'Custom' && doc.method) {
        setTargetRoute(null);
        const customFilters = {
          ...getAllFilters({ filters_json: doc.filters_json }),
          ...(await resolveDynamicFilters(doc.dynamic_filters_json)),
        };
        const res = await client.call<number | string | { value?: number | string }>(doc.method, {
          filters: customFilters,
        });
        if (res && typeof res === 'object' && 'value' in res && res.value !== undefined) {
          setValue(res.value);
        } else if (typeof res === 'number' || typeof res === 'string') {
          setValue(res);
        } else {
          setValue('--');
        }
        return;
      }

      // Default: Document Type card via `number_card.get_result`.
      setTargetRoute(doc.document_type ? `/doctype/${encodeURIComponent(doc.document_type)}` : null);
      const filterTuples = [
        ...getFilterTuples({
          filters_json: doc.filters_json,
          document_type: doc.document_type,
        }),
        ...(await resolveDynamicFilterTuples(doc.dynamic_filters_json)),
      ];

      const result = await client.call<number>('frappe.desk.doctype.number_card.number_card.get_result', {
        doc: JSON.stringify(doc),
        filters: JSON.stringify(filterTuples),
      });

      setValue(typeof result === 'number' ? result : '--');
    } catch (error) {
      console.error(`Failed to load number card data for ${cardName}:`, error);
      setValue('--');
    } finally {
      setIsLoading(false);
    }
  }, [cardName, label]);

  useEffect(() => {
    void loadNumberCardData();
  }, [loadNumberCardData, refreshToken]);

  const formatValue = (val: number | string): string => {
    if (typeof val === 'number') {
      if (!showFullNumber) {
        const absVal = Math.abs(val);
        if (absVal >= 1_000_000_000) {
          const short = `${(val / 1_000_000_000).toFixed(1)}B`;
          return currency ? `${currency} ${short}` : short;
        }
        if (absVal >= 1_000_000) {
          const short = `${(val / 1_000_000).toFixed(1)}M`;
          return currency ? `${currency} ${short}` : short;
        }
        if (absVal >= 1_000) {
          const short = `${(val / 1_000).toFixed(1)}K`;
          return currency ? `${currency} ${short}` : short;
        }
      }
      if (currency) {
        return formatCurrency(val, { currencySymbol: currency });
      }
      if (isCountCard || Number.isInteger(val)) {
        return formatNumber(val, { decimals: 0 });
      }
      return formatNumber(val);
    }
    return String(val);
  };

  const clickable = inRouter && Boolean(targetRoute);

  const cardBody = (
    <Card
      className={
        clickable
          ? 'group h-full transition-all duration-200 hover:border-primary/40 hover:shadow-md'
          : 'h-full transition-all duration-200 hover:shadow-md'
      }
    >
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="truncate text-sm font-medium text-muted-foreground group-hover:text-foreground">
          {title}
        </CardTitle>
        {clickable ? (
          <ArrowUpRight className="size-4 shrink-0 text-muted-foreground opacity-60 transition-opacity group-hover:opacity-100" />
        ) : (
          <Activity className="size-4 shrink-0 text-muted-foreground" />
        )}
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-8 w-24" />
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            <div className="truncate text-2xl font-bold tracking-tight text-foreground">
              {formatValue(value)}
            </div>
            <p className="text-xs text-muted-foreground">Based on live data</p>
          </div>
        )}
      </CardContent>
    </Card>
  );

  if (clickable && targetRoute) {
    return (
      <Link to={targetRoute} className="block h-full focus:outline-none">
        {cardBody}
      </Link>
    );
  }

  return cardBody;
}
