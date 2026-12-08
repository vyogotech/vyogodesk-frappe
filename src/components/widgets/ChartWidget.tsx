import React, { useState, useEffect, useCallback, useId } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Button } from '../ui/button';
import { Skeleton } from '../ui/skeleton';
import { ChartContainer, ChartTooltip, ChartTooltipContent, ChartLegend, ChartLegendContent, type ChartConfig } from '../ui/chart';
import { Bar, BarChart, Area, AreaChart, Pie, PieChart, Cell, CartesianGrid, XAxis, YAxis } from 'recharts';
import { getFrappeClient } from '../../lib/api/client';
import { buildReportChartFilters, getAllFilters, getFilterTuples } from '../../lib/frappe/reportUtils';
import { resolveChartSourceSettings, fetchChartSourceData } from '../../lib/frappe/chartSource';
import { resolveDynamicFilters, resolveDynamicFilterTuples } from '../../lib/frappe/dynamicFilters';
import { resolveSeriesColors, type ChartColorSources } from '../../lib/frappe/chartColors';
import { AlertCircle, RefreshCw } from 'lucide-react';

interface ChartProps {
  chartName: string;
  col?: number;
  /** Optional dashboard-level `chart_options` JSON returned by `dashboard.get_permitted_charts`. */
  dashboardCustomOptions?: string;
  /** Incrementing token from parent DashboardView "Refresh All" to force a server refresh. */
  refreshToken?: number;
}

interface ChartData {
  labels: string[];
  datasets: { name: string; values: number[] }[];
}

function stripHtmlTags(text: string): string {
  return text.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
}

function formatAxisTick(value: unknown): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return String(value ?? '');
  const abs = Math.abs(num);
  if (abs >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${Math.round(num / 1_000)}k`;
  return String(num);
}

/**
 * Normalizes Frappe report chart datasets:
 * - ERPNext ageing reports (`Accounts Receivable`, `Accounts Payable`) emit `type: "percentage"`
 *   with one unnamed `{ values: [...] }` row per voucher; frappe-charts aggregates them column-wise.
 * - Ensures every dataset has a unique `name` so Recharts keys & legends never collide.
 */
function normalizeReportDatasets(
  labels: string[],
  rawDatasets: { name?: string; values?: unknown[] }[]
): { name: string; values: number[] }[] {
  if (rawDatasets.length === 0) return [];
  const allUnnamed = rawDatasets.every((ds) => !ds.name || !String(ds.name).trim());
  if (rawDatasets.length > 1 && allUnnamed) {
    const totals = labels.map((_, idx) =>
      rawDatasets.reduce((sum, ds) => sum + (Number(ds.values?.[idx]) || 0), 0)
    );
    return [{ name: 'Total', values: totals }];
  }

  const seen = new Map<string, number>();
  return rawDatasets.map((ds) => {
    const base = (ds.name && String(ds.name).trim()) || 'Value';
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    const name = count === 1 ? base : `${base} (${count})`;
    return {
      name,
      values: (ds.values || []).map((v) => Number(v) || 0),
    };
  });
}

export function ChartWidget({ chartName, dashboardCustomOptions, refreshToken = 0 }: ChartProps) {
  const chartUid = useId().replace(/:/g, '');
  const [chartData, setChartData] = useState<ChartData | null>(null);
  const [chartType, setChartType] = useState<string>('Line');
  const [isStackedBar, setIsStackedBar] = useState<boolean>(false);
  const [colorSources, setColorSources] = useState<ChartColorSources>({});
  const [reportColors, setReportColors] = useState<unknown>(undefined);
  const [unsupported, setUnsupported] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadChartData = useCallback(
    async (forceRefresh = false) => {
      setIsLoading(true);
      setUnsupported(null);
      setErrorMsg(null);
      setIsStackedBar(false);
      try {
        const client = getFrappeClient();
        const doc = await client.call<Record<string, unknown>>('frappe.client.get', {
          doctype: 'Dashboard Chart',
          name: chartName,
        });

        setChartType(typeof doc.type === 'string' && doc.type ? doc.type : 'Line');
        const chartCustomOptions =
          typeof doc.custom_options === 'string' && doc.custom_options.trim()
            ? doc.custom_options
            : dashboardCustomOptions;
        setColorSources({
          color: typeof doc.color === 'string' ? doc.color : undefined,
          custom_options: chartCustomOptions,
          y_axis: Array.isArray(doc.y_axis)
            ? (doc.y_axis as ChartColorSources['y_axis'])
            : undefined,
        });
        setReportColors(undefined);

        if (doc.chart_type === 'Report') {
          const mergedFilters = await buildReportChartFilters(doc);
          const dynamicFilters = await resolveDynamicFilters(
            typeof doc.dynamic_filters_json === 'string' ? doc.dynamic_filters_json : undefined
          );
          const reportFilters = { ...mergedFilters, ...dynamicFilters };

          const reportResult = await client.call<{
            chart?: {
              type?: string;
              colors?: unknown;
              barOptions?: { stacked?: boolean | number };
              data?: { labels?: unknown[]; datasets?: { name?: string; values?: unknown[] }[] };
            };
            result?: (Record<string, unknown> | unknown[])[];
            columns?: (string | { fieldname?: string; label?: string })[];
          }>('frappe.desk.query_report.run', {
            report_name: doc.report_name,
            filters: reportFilters,
            ignore_prepared_report: 1,
          });

          const reportChart = reportResult?.chart;
          if (doc.use_report_chart && reportChart?.data?.labels?.length) {
            const docChartType = typeof doc.type === 'string' && doc.type ? doc.type : 'Line';
            const reportType = typeof reportChart.type === 'string' ? reportChart.type.trim().toLowerCase() : '';
            // Keep Dashboard Chart's Pie/Donut visualization when ERPNext reports emit `percentage`
            // (e.g. Accounts Receivable / Payable Ageing).
            if (reportType && !(reportType === 'percentage' && (docChartType === 'Donut' || docChartType === 'Pie'))) {
              setChartType(reportType.charAt(0).toUpperCase() + reportType.slice(1));
            }
            setIsStackedBar(Boolean(reportChart.barOptions?.stacked));
            setReportColors(reportChart.colors);

            const labels = reportChart.data.labels.map((l) => String(l));
            const datasets = normalizeReportDatasets(labels, reportChart.data.datasets || []);
            setChartData({ labels, datasets });
            return;
          }

          const resultData = reportResult?.result || [];
          const columns = reportResult?.columns || [];
          const xField = typeof doc.x_field === 'string' && doc.x_field ? doc.x_field : 'name';
          const rawYAxes = Array.isArray(doc.y_axes) && doc.y_axes.length > 0
            ? (doc.y_axes as { y_field?: string }[])
            : typeof doc.y_field === 'string' && doc.y_field
              ? [{ y_field: doc.y_field }]
              : [];

          const getFieldValue = (row: Record<string, unknown> | unknown[], fieldname: string) => {
            if (!row) return undefined;
            if (!Array.isArray(row)) return row[fieldname];

            const colIndex = columns.findIndex((col) => {
              const colName = typeof col === 'string' ? col.split(':')[0] : (col.fieldname || col.label);
              return colName === fieldname;
            });
            return colIndex >= 0 ? row[colIndex] : undefined;
          };

          const processedLabels: string[] = [];
          const processedValues: Record<string, number[]> = {};
          rawYAxes.forEach((y) => {
            processedValues[y.y_field || 'Value'] = [];
          });

          resultData.forEach((row) => {
            const xVal = getFieldValue(row, xField);
            if (xVal == null || xVal === '') return;

            processedLabels.push(String(xVal));
            rawYAxes.forEach((yAxis) => {
              const yFieldName = yAxis.y_field || 'Value';
              const yVal = getFieldValue(row, yFieldName);
              processedValues[yFieldName].push(Number(yVal) || 0);
            });
          });

          const datasets = rawYAxes.map((yAxis) => ({
            name: yAxis.y_field || 'Value',
            values: processedValues[yAxis.y_field || 'Value'],
          }));

          setChartData(processedLabels.length > 0 ? { labels: processedLabels, datasets } : null);
          return;
        }

        if (doc.chart_type === 'Custom') {
          const sourceName = typeof doc.source === 'string' ? doc.source : '';
          const source = await resolveChartSourceSettings(sourceName);
          if (!source) {
            setUnsupported(`Couldn't resolve chart source "${sourceName || '(none)'}"`);
            setChartData(null);
            return;
          }

          const customFilters = {
            ...getAllFilters(doc),
            ...(await resolveDynamicFilters(
              typeof doc.dynamic_filters_json === 'string' ? doc.dynamic_filters_json : undefined
            )),
          };
          const customArgs: Record<string, unknown> = {
            chart_name: chartName,
            refresh: forceRefresh ? 1 : 0,
          };
          if (Object.keys(customFilters).length > 0) {
            customArgs.filters = JSON.stringify(customFilters);
          }

          const customResult = await fetchChartSourceData<ChartData>(source.method, customArgs);
          setChartData(customResult?.labels?.length ? customResult : null);
          return;
        }

        // Standard (`Count`, `Sum`, `Average`, `Group By`) charts call `dashboard_chart.get`.
        // CRITICAL (verified against `frappe/desk/doctype/dashboard_chart/dashboard_chart.py:125-130`):
        // `filters` MUST be a JSON array of filter tuples (`[[doctype, field, op, value], ...]`),
        // NEVER a dict — the server calls `filters.append(...)` and throws HTTP 500 on dicts!
        const filterTuples = [
          ...getFilterTuples({
            filters_json: typeof doc.filters_json === 'string' ? doc.filters_json : undefined,
            document_type: typeof doc.document_type === 'string' ? doc.document_type : undefined,
          }),
          ...(await resolveDynamicFilterTuples(
            typeof doc.dynamic_filters_json === 'string' ? doc.dynamic_filters_json : undefined
          )),
        ];

        const callArgs: Record<string, unknown> = {
          chart_name: chartName,
          refresh: forceRefresh ? 1 : 0,
        };

        if (typeof doc.timespan === 'string' && doc.timespan) {
          callArgs.timespan = doc.timespan;
        }
        if (typeof doc.time_interval === 'string' && doc.time_interval) {
          callArgs.time_interval = doc.time_interval;
        }
        if (filterTuples.length > 0) {
          callArgs.filters = JSON.stringify(filterTuples);
        }

        const result = await client.call<ChartData>(
          'frappe.desk.doctype.dashboard_chart.dashboard_chart.get',
          callArgs
        );

        setChartData(result?.labels?.length ? result : null);
      } catch (error) {
        console.error(`Failed to load chart data for ${chartName}:`, error);
        const rawMessage = error instanceof Error ? error.message : 'Unable to load chart';
        setErrorMsg(stripHtmlTags(rawMessage));
        setChartData(null);
      } finally {
        setIsLoading(false);
      }
    },
    [chartName, dashboardCustomOptions]
  );

  useEffect(() => {
    void loadChartData(refreshToken > 0);
  }, [loadChartData, refreshToken]);

  const isPieOrDonut = chartType === 'Pie' || chartType === 'Donut';

  const rows =
    chartData?.labels.map((label, i) => ({
      label,
      ...Object.fromEntries(chartData.datasets.map((ds) => [ds.name, ds.values[i] ?? 0])),
    })) ?? [];

  const pieData =
    isPieOrDonut && chartData
      ? chartData.labels
          .map((label, i) => ({
            name: label,
            value: Math.abs(Number(chartData.datasets[0]?.values[i]) || 0),
          }))
          .filter((d) => d.value > 0)
      : [];

  const colorCount = isPieOrDonut ? Math.max(pieData.length, 1) : (chartData?.datasets.length ?? 0);
  const seriesColors = resolveSeriesColors(colorSources, colorCount, reportColors);

  const chartConfig: ChartConfig = isPieOrDonut
    ? Object.fromEntries(
        pieData.map((item, i) => [item.name, { label: item.name, color: seriesColors[i] }])
      )
    : Object.fromEntries(
        (chartData?.datasets ?? []).map((ds, i) => [
          ds.name,
          { label: ds.name.replace(/_/g, ' '), color: seriesColors[i] },
        ])
      );

  const hasRenderableData = isPieOrDonut ? pieData.length > 0 : rows.length > 0 && Boolean(chartData);

  return (
    <Card className="flex flex-col transition-all duration-200 hover:shadow-md">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium">{chartName}</CardTitle>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`Refresh ${chartName}`}
          title="Refresh chart"
          onClick={() => void loadChartData(true)}
          disabled={isLoading}
          className="size-7 text-muted-foreground hover:text-foreground"
        >
          <RefreshCw className={isLoading ? 'size-3.5 animate-spin' : 'size-3.5'} />
        </Button>
      </CardHeader>
      <CardContent className="flex-1 pb-4">
        {isLoading ? (
          <Skeleton className="h-[220px] w-full" />
        ) : unsupported ? (
          <div className="flex h-[220px] items-center justify-center rounded-md border border-dashed bg-muted/20 px-4 text-center">
            <span className="text-sm text-muted-foreground">{unsupported}</span>
          </div>
        ) : errorMsg ? (
          <div className="flex h-[220px] flex-col items-center justify-center gap-1.5 rounded-md border border-dashed bg-muted/20 px-4 text-center">
            <AlertCircle className="size-4 text-muted-foreground" />
            <span className="max-w-md text-xs text-muted-foreground">{errorMsg}</span>
          </div>
        ) : hasRenderableData && chartData ? (
          <ChartContainer config={chartConfig} className="h-[250px] w-full">
            {isPieOrDonut ? (
              <PieChart>
                <ChartTooltip content={<ChartTooltipContent nameKey="name" />} />
                <Pie
                  data={pieData}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={chartType === 'Donut' ? '58%' : 0}
                  outerRadius="82%"
                  paddingAngle={2}
                  stroke="hsl(var(--card))"
                  strokeWidth={2}
                >
                  {pieData.map((entry, i) => (
                    <Cell key={entry.name} fill={seriesColors[i]} />
                  ))}
                </Pie>
                <ChartLegend content={<ChartLegendContent nameKey="name" />} />
              </PieChart>
            ) : chartType === 'Bar' || chartType === 'Percentage' ? (
              <BarChart data={rows} margin={{ left: 4, right: 12, top: 16, bottom: 0 }}>
                <CartesianGrid vertical={false} strokeDasharray="3 3" strokeOpacity={0.5} className="stroke-border" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} fontSize={12} tickFormatter={(value) => String(value).slice(0, 15)} />
                <YAxis tickLine={false} axisLine={false} tickMargin={8} fontSize={12} width={56} tickFormatter={formatAxisTick} />
                <ChartTooltip cursor={{ fill: 'hsl(var(--muted) / 0.45)' }} content={<ChartTooltipContent indicator="dot" />} />
                <ChartLegend content={<ChartLegendContent />} />
                {chartData.datasets.map((ds, i) => {
                  const isTopStack = isStackedBar && i === chartData.datasets.length - 1;
                  return (
                    <Bar
                      key={ds.name}
                      dataKey={ds.name}
                      fill={seriesColors[i]}
                      stackId={isStackedBar ? 'stack' : undefined}
                      radius={!isStackedBar ? [6, 6, 0, 0] : isTopStack ? [4, 4, 0, 0] : [0, 0, 0, 0]}
                      maxBarSize={40}
                    />
                  );
                })}
              </BarChart>
            ) : (
              <AreaChart data={rows} margin={{ left: 4, right: 12, top: 16, bottom: 0 }}>
                <defs>
                  {chartData.datasets.map((ds, i) => (
                    <linearGradient key={`${chartUid}-fill-${i}`} id={`${chartUid}-fill-${i}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={seriesColors[i]} stopOpacity={0.24} />
                      <stop offset="95%" stopColor={seriesColors[i]} stopOpacity={0.02} />
                    </linearGradient>
                  ))}
                </defs>
                <CartesianGrid vertical={false} strokeDasharray="3 3" strokeOpacity={0.5} className="stroke-border" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} fontSize={12} tickFormatter={(value) => String(value).slice(0, 15)} />
                <YAxis tickLine={false} axisLine={false} tickMargin={8} fontSize={12} width={56} tickFormatter={formatAxisTick} />
                <ChartTooltip cursor={false} content={<ChartTooltipContent indicator="dot" />} />
                <ChartLegend content={<ChartLegendContent />} />
                {chartData.datasets.map((ds, i) => (
                  <Area
                    key={ds.name}
                    dataKey={ds.name}
                    type="monotone"
                    fill={`url(#${chartUid}-fill-${i})`}
                    fillOpacity={1}
                    stroke={seriesColors[i]}
                    strokeWidth={2}
                    activeDot={{ r: 5, strokeWidth: 2 }}
                  />
                ))}
              </AreaChart>
            )}
          </ChartContainer>
        ) : (
          <div className="flex h-[220px] items-center justify-center rounded-md border border-dashed bg-muted/20">
            <span className="text-sm text-muted-foreground">No chart data available</span>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
