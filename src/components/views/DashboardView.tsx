import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  Check,
  ChevronDown,
  LayoutDashboard,
  Pencil,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { getFrappeClient } from '../../lib/api/client';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { Card, CardContent } from '../ui/card';
import { Skeleton } from '../ui/skeleton';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { NumberCardWidget } from '../widgets/NumberCardWidget';
import { ChartWidget } from '../widgets/ChartWidget';

export interface DashboardSummary {
  name: string;
  dashboard_name?: string;
  module?: string;
  is_default?: 0 | 1;
  is_standard?: 0 | 1;
}

export interface PermittedDashboardChart {
  name?: string;
  chart: string;
  width?: 'Half' | 'Full' | string;
  custom_options?: string;
}

export interface PermittedDashboardCard {
  name?: string;
  card: string;
}

export interface DashboardViewProps {
  /** Optional dashboard name override when embedded outside `/dashboard/:dashboardName`. */
  dashboardName?: string;
}

function formatDashboardTitle(name: string): string {
  return name.toLowerCase().includes('dashboard') ? name : `${name} Dashboard`;
}

export function DashboardView({ dashboardName: propDashboardName }: DashboardViewProps = {}) {
  const params = useParams<{ dashboardName?: string }>();
  const navigate = useNavigate();

  const routeName = propDashboardName ?? (params.dashboardName ? decodeURIComponent(params.dashboardName) : '');

  const [dashboards, setDashboards] = useState<DashboardSummary[]>([]);
  const [resolvedName, setResolvedName] = useState<string>(routeName);
  const [cards, setCards] = useState<PermittedDashboardCard[]>([]);
  const [charts, setCharts] = useState<PermittedDashboardChart[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState<number>(0);

  // Load list of all permitted Dashboards (for the switcher + `/dashboard` default resolution).
  useEffect(() => {
    let cancelled = false;
    const client = getFrappeClient();

    client
      .call<DashboardSummary[]>('frappe.client.get_list', {
        doctype: 'Dashboard',
        fields: ['name', 'dashboard_name', 'module', 'is_default', 'is_standard'],
        order_by: 'name asc',
        limit_page_length: 0,
      })
      .then((rows) => {
        if (cancelled) return;
        const list = Array.isArray(rows) ? rows : [];
        setDashboards(list);

        if (!routeName) {
          const fallback = list.find((d) => d.is_default === 1) ?? list[0];
          if (fallback) {
            setResolvedName(fallback.name);
            navigate(`/dashboard/${encodeURIComponent(fallback.name)}`, { replace: true });
          } else {
            setResolvedName('');
            setIsLoading(false);
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDashboards([]);
          if (!routeName) setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [routeName, navigate]);

  useEffect(() => {
    if (routeName) {
      setResolvedName(routeName);
    }
  }, [routeName]);

  const loadDashboardWidgets = useCallback(async (name: string) => {
    if (!name) return;
    setIsLoading(true);
    setError(null);
    try {
      const client = getFrappeClient();
      const [permittedCards, permittedCharts] = await Promise.all([
        client.call<PermittedDashboardCard[]>(
          'frappe.desk.doctype.dashboard.dashboard.get_permitted_cards',
          { dashboard_name: name }
        ),
        client.call<PermittedDashboardChart[]>(
          'frappe.desk.doctype.dashboard.dashboard.get_permitted_charts',
          { dashboard_name: name }
        ),
      ]);

      setCards(Array.isArray(permittedCards) ? permittedCards.filter((c) => Boolean(c?.card)) : []);
      setCharts(Array.isArray(permittedCharts) ? permittedCharts.filter((c) => Boolean(c?.chart)) : []);
    } catch (err) {
      const msg = err instanceof Error ? err.message : `Failed to load dashboard "${name}"`;
      setError(msg);
      setCards([]);
      setCharts([]);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (resolvedName) {
      void loadDashboardWidgets(resolvedName);
    }
  }, [resolvedName, loadDashboardWidgets]);

  const activeSummary = useMemo(
    () => dashboards.find((d) => d.name === resolvedName),
    [dashboards, resolvedName]
  );

  const handleRefreshAll = () => {
    setRefreshToken((prev) => prev + 1);
    if (resolvedName) {
      void loadDashboardWidgets(resolvedName);
    }
  };

  if (!isLoading && !resolvedName) {
    return (
      <div className="flex w-full flex-col gap-6 p-4 md:p-6">
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center justify-center gap-3 py-14 text-center">
            <LayoutDashboard className="size-8 text-muted-foreground" />
            <div className="space-y-1">
              <h2 className="text-base font-semibold">No Dashboards found</h2>
              <p className="text-sm text-muted-foreground">
                Create a Frappe Dashboard to pin Number Cards and Charts here.
              </p>
            </div>
            <Button size="sm" onClick={() => navigate('/doctype/Dashboard/new')}>
              <Plus className="mr-1.5 size-4" />
              New Dashboard
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const cardGridClass =
    cards.length >= 4
      ? 'grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4'
      : 'grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3';

  return (
    <div className="flex w-full flex-col gap-6 p-4 md:p-6">
      {/* Header */}
      <div className="flex flex-col gap-3 border-b pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <LayoutDashboard className="size-5" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-2xl font-semibold tracking-tight">
                {resolvedName ? formatDashboardTitle(resolvedName) : 'Dashboard'}
              </h1>
              {activeSummary?.module && (
                <Badge variant="secondary" className="text-xs font-normal">
                  {activeSummary.module}
                </Badge>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {dashboards.length > 1 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="outline" size="sm" className="gap-1.5">
                  <span className="max-w-[160px] truncate">{resolvedName}</span>
                  <ChevronDown className="size-3.5 text-muted-foreground" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="max-h-72 w-56 overflow-y-auto">
                <DropdownMenuLabel>Switch Dashboard</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {dashboards.map((d) => {
                  const isCurrent = d.name === resolvedName;
                  return (
                    <DropdownMenuItem
                      key={d.name}
                      onClick={() => navigate(`/dashboard/${encodeURIComponent(d.name)}`)}
                      className="flex items-center justify-between gap-2"
                    >
                      <span className="truncate">{d.dashboard_name || d.name}</span>
                      {isCurrent && <Check className="size-3.5 shrink-0 text-primary" />}
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleRefreshAll}
            disabled={isLoading}
            aria-label="Refresh All"
            className="gap-1.5"
          >
            <RefreshCw className={isLoading ? 'size-3.5 animate-spin' : 'size-3.5'} />
            <span>Refresh</span>
          </Button>

          {resolvedName && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => navigate(`/doctype/Dashboard/${encodeURIComponent(resolvedName)}`)}
              className="gap-1.5"
            >
              <Pencil className="size-3.5" />
              <span>Edit</span>
            </Button>
          )}

          <Button
            type="button"
            variant="default"
            size="sm"
            onClick={() => navigate('/doctype/Dashboard/new')}
            className="gap-1.5"
          >
            <Plus className="size-3.5" />
            <span>New</span>
          </Button>
        </div>
      </div>

      {/* Body */}
      {isLoading ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((idx) => (
              <Skeleton key={idx} className="h-28 w-full rounded-lg" />
            ))}
          </div>
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <Skeleton className="h-[310px] w-full rounded-lg md:col-span-2" />
            <Skeleton className="h-[310px] w-full rounded-lg" />
            <Skeleton className="h-[310px] w-full rounded-lg" />
          </div>
        </div>
      ) : error ? (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center justify-center gap-3 py-14 text-center">
            <AlertCircle className="size-7 text-destructive" />
            <div className="space-y-1">
              <h2 className="text-base font-semibold">Unable to load dashboard</h2>
              <p className="max-w-md text-sm text-muted-foreground">{error}</p>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={handleRefreshAll}>
                Try Again
              </Button>
              {resolvedName && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => navigate(`/doctype/Dashboard/${encodeURIComponent(resolvedName)}`)}
                >
                  Edit Dashboard
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      ) : cards.length === 0 && charts.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center justify-center gap-3 py-14 text-center">
            <LayoutDashboard className="size-8 text-muted-foreground" />
            <div className="space-y-1">
              <h2 className="text-base font-semibold">No charts or cards configured</h2>
              <p className="text-sm text-muted-foreground">
                Add Dashboard Charts or Number Cards to &ldquo;{resolvedName}&rdquo; to visualize live metrics.
              </p>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => navigate(`/doctype/Dashboard/${encodeURIComponent(resolvedName)}`)}
            >
              <Pencil className="mr-1.5 size-3.5" />
              Edit Dashboard
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          {cards.length > 0 && (
            <section aria-label="Number Cards" className={cardGridClass}>
              {cards.map((card, index) => (
                <NumberCardWidget
                  key={card.name || `${card.card}-${index}`}
                  cardName={card.card}
                  refreshToken={refreshToken}
                />
              ))}
            </section>
          )}

          {charts.length > 0 && (
            <section aria-label="Dashboard Charts" className="grid grid-cols-1 gap-6 md:grid-cols-2">
              {charts.map((chart, index) => {
                const isFullWidth = chart.width === 'Full';
                return (
                  <div
                    key={chart.name || `${chart.chart}-${index}`}
                    className={isFullWidth ? 'col-span-1 md:col-span-2' : 'col-span-1'}
                  >
                    <ChartWidget
                      chartName={chart.chart}
                      dashboardCustomOptions={chart.custom_options}
                      refreshToken={refreshToken}
                    />
                  </div>
                );
              })}
            </section>
          )}
        </div>
      )}
    </div>
  );
}

export default DashboardView;
