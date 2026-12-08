import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Cpu,
  Database,
  HardDrive,
  HeartPulse,
  Mail,
  RefreshCw,
  Server,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { getFrappeClient } from '../../lib/api/client';
import { formatNumber } from '../../lib/format/formatNumber';
import { toneClasses } from '../../lib/indicator';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Skeleton } from '../ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../ui/table';

interface QueueStatusRow {
  queue?: string;
  pending_jobs?: number;
}

interface BackgroundWorkerRow {
  queues?: string;
  count?: number;
  utilization?: number;
  failed_jobs?: number;
}

interface FailingScheduledJobRow {
  scheduled_job_type?: string;
  failure_rate?: number;
}

interface TopDbTableRow {
  table?: string;
  size?: number;
}

interface TopErrorRow {
  title?: string;
  occurrences?: number;
}

export interface SystemHealthDoc {
  total_background_workers?: number;
  background_jobs_check?: string;
  test_job_id?: string;
  queue_status?: QueueStatusRow[];
  background_workers?: BackgroundWorkerRow[];
  scheduler_status?: string;
  oldest_unscheduled_job?: string;
  failing_scheduled_jobs?: FailingScheduledJobRow[];
  database?: string;
  database_version?: string;
  db_storage_usage?: number;
  top_db_tables?: TopDbTableRow[];
  bufferpool_size?: string | number;
  binary_logging?: string;
  cache_keys?: number;
  cache_memory_usage?: string;
  socketio_ping_check?: string;
  socketio_transport_mode?: string;
  public_files_size?: number;
  private_files_size?: number;
  onsite_backups?: number;
  backups_size?: number;
  total_users?: number;
  new_users?: number;
  failed_logins?: number;
  active_sessions?: number;
  last_10_active_users?: string;
  total_outgoing_emails?: number;
  pending_emails?: number;
  failed_emails?: number;
  handled_emails?: number;
  unhandled_emails?: number;
  total_errors?: number;
  top_errors?: TopErrorRow[];
}

export interface SystemHealthReportViewProps {
  onClose?: () => void;
}

function formatInt(raw: number | undefined): string {
  const num = Number(raw ?? 0);
  if (!Number.isFinite(num)) return '0';
  return formatNumber(Math.round(num), { decimals: 0 });
}

/**
 * Formats a byte count (e.g. MariaDB `innodb_buffer_pool_size` = `"134217728"`) into a readable unit.
 */
export function formatBytesReadable(raw: string | number | undefined): string {
  if (raw === undefined || raw === null || raw === '') return '—';
  const num = Number(raw);
  if (!Number.isFinite(num)) return String(raw);
  if (num >= 1024 * 1024 * 1024) return `${(num / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (num >= 1024 * 1024) return `${(num / (1024 * 1024)).toFixed(0)} MB`;
  if (num >= 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${num} B`;
}

/**
 * Formats Frappe's MB floats cleanly (e.g. `5.722e-6` -> `< 0.01 MB` instead of scientific notation).
 */
export function formatMegabytes(raw: number | undefined): string {
  if (raw === undefined || raw === null || !Number.isFinite(Number(raw))) return '0 MB';
  const mb = Number(raw);
  if (mb === 0) return '0 MB';
  if (mb < 0.01) return '< 0.01 MB';
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${mb.toFixed(2)} MB`;
}

/**
 * Evaluates Frappe Desk's official health-check failure predicates
 * (`frappe/desk/doctype/system_health_report/system_health_report.js:38-65`).
 */
export function evaluateHealthIssues(doc: SystemHealthDoc): Set<string> {
  const issues = new Set<string>();
  const lower = (v?: string) => String(v ?? '').trim().toLowerCase();

  if (lower(doc.scheduler_status) !== 'active') issues.add('scheduler_status');
  if (lower(doc.background_jobs_check) !== 'finished') issues.add('background_jobs_check');
  if ((doc.total_background_workers ?? 0) === 0) issues.add('total_background_workers');
  if (lower(doc.binary_logging) !== 'on') issues.add('binary_logging');
  if ((doc.onsite_backups ?? 0) === 0) issues.add('onsite_backups');
  if ((doc.failed_logins ?? 0) > (doc.total_users ?? 0)) issues.add('failed_logins');
  if ((doc.total_errors ?? 0) > 50) issues.add('total_errors');
  if (doc.oldest_unscheduled_job) issues.add('oldest_unscheduled_job');

  const unhandled = doc.unhandled_emails ?? 0;
  const handled = doc.handled_emails ?? 0;
  if (unhandled > 3 && handled > 3 && unhandled / handled > 0.05) {
    issues.add('unhandled_emails');
  }

  const failedEmails = doc.failed_emails ?? 0;
  const pendingEmails = doc.pending_emails ?? 0;
  const totalOut = doc.total_outgoing_emails ?? 0;
  if (failedEmails > 3 && totalOut > 3 && failedEmails / totalOut > 0.05) {
    issues.add('failed_emails');
  }
  if (pendingEmails > 3 && totalOut > 3 && pendingEmails / totalOut > 0.1) {
    issues.add('pending_emails');
  }

  return issues;
}

interface MetricRowProps {
  label: string;
  value: React.ReactNode;
  isBad?: boolean;
  to?: string;
}

const MetricRow: React.FC<MetricRowProps> = ({ label, value, isBad = false, to }) => (
  <div className="flex items-center justify-between gap-3 py-2 text-sm border-b border-border/60 last:border-b-0">
    <div className="flex items-center gap-1.5 min-w-0 text-muted-foreground">
      {to ? (
        <Link to={to} className="inline-flex items-center gap-1 truncate hover:text-foreground transition-colors">
          <span className="truncate">{label}</span>
          <ArrowUpRight className="size-3 shrink-0 opacity-60" />
        </Link>
      ) : (
        <span className="truncate">{label}</span>
      )}
    </div>
    <div className="shrink-0 font-medium">
      {isBad ? (
        <Badge variant="outline" className={`${toneClasses('danger')} font-semibold`}>
          {value}
        </Badge>
      ) : (
        <span className="text-foreground">{value}</span>
      )}
    </div>
  </div>
);

/**
 * Dedicated read-only diagnostic renderer for Frappe's virtual `System Health Report` Single DocType.
 * Mirrors `frappe/desk/doctype/system_health_report/system_health_report.{py,js}`:
 * live health check evaluation, background job check polling, clean read-only tables, and drill-down links.
 */
export function SystemHealthReportView({ onClose }: SystemHealthReportViewProps) {
  const navigate = useNavigate();
  const [doc, setDoc] = useState<SystemHealthDoc | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const loadHealthReport = useCallback(async (isManualRefresh = false) => {
    if (isManualRefresh) setIsRefreshing(true);
    else setIsLoading(true);
    setError(null);

    try {
      const client = getFrappeClient();
      const { doc: loaded } = await client.getDoc('System Health Report', 'System Health Report');
      setDoc((loaded ?? null) as unknown as SystemHealthDoc | null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load System Health Report');
      setDoc(null);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadHealthReport(false);
  }, [loadHealthReport]);

  // Poll `get_job_status` for the synthetic test job enqueued during `load_from_db()`
  // (matching `system_health_report.js:5-20`).
  const testJobId = doc?.test_job_id;
  const jobCheckStatus = doc?.background_jobs_check;

  useEffect(() => {
    if (!testJobId) return;
    const lower = String(jobCheckStatus ?? '').toLowerCase();
    if (lower === 'finished' || lower === 'failed') return;

    let cancelled = false;
    let attempts = 0;
    const client = getFrappeClient();

    const timer = window.setInterval(async () => {
      attempts += 1;
      try {
        const status = await client.call<string | null>(
          'frappe.desk.doctype.system_health_report.system_health_report.get_job_status',
          { job_id: testJobId }
        );
        if (cancelled) return;
        if (status) {
          setDoc((prev) => (prev ? { ...prev, background_jobs_check: status } : prev));
        }
        if (status === 'finished' || status === 'failed' || attempts >= 8) {
          window.clearInterval(timer);
        }
      } catch {
        if (attempts >= 8) window.clearInterval(timer);
      }
    }, 1000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [testJobId, jobCheckStatus]);

  const issues = useMemo(() => (doc ? evaluateHealthIssues(doc) : new Set<string>()), [doc]);

  const activeUsers = useMemo(() => {
    if (!doc?.last_10_active_users) return [];
    return doc.last_10_active_users
      .split('\n')
      .map((u) => u.trim())
      .filter(Boolean);
  }, [doc?.last_10_active_users]);

  const topTables = doc?.top_db_tables ?? [];
  const maxTableSize = useMemo(
    () => topTables.reduce((max, t) => Math.max(max, Number(t.size) || 0), 0),
    [topTables]
  );

  if (isLoading) {
    return (
      <div className="flex w-full flex-col gap-6 p-4 md:p-6">
        <div className="flex items-center justify-between border-b pb-4">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-9 w-28" />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-28 w-full rounded-lg" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Skeleton className="h-64 w-full rounded-lg" />
          <Skeleton className="h-64 w-full rounded-lg" />
        </div>
      </div>
    );
  }

  if (error || !doc) {
    return (
      <div className="flex w-full flex-col gap-6 p-4 md:p-6">
        <Card className="border-destructive/30">
          <CardHeader className="text-center pb-2">
            <AlertCircle className="mx-auto mb-2 size-9 text-destructive" />
            <CardTitle className="text-lg">Unable to load System Health Report</CardTitle>
            <CardDescription>{error || 'No diagnostic data returned from server.'}</CardDescription>
          </CardHeader>
          <CardContent className="flex justify-center gap-2 pt-3">
            <Button variant="outline" size="sm" onClick={() => (onClose ? onClose() : navigate(-1))}>
              <ArrowLeft className="mr-1.5 size-4" />
              Back
            </Button>
            <Button size="sm" onClick={() => void loadHealthReport(true)}>
              <RefreshCw className="mr-1.5 size-4" />
              Retry
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const issueCount = issues.size;
  const queues = doc.queue_status ?? [];
  const workers = doc.background_workers ?? [];
  const failingJobs = doc.failing_scheduled_jobs ?? [];
  const topErrors = doc.top_errors ?? [];

  return (
    <div className="flex w-full flex-col gap-6 p-4 md:p-6">
      {/* Header */}
      <div className="flex flex-col gap-3 border-b pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <HeartPulse className="size-5" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-2xl font-semibold tracking-tight">System Health Report</h1>
              <Badge
                variant="outline"
                className={issueCount === 0 ? toneClasses('success') : toneClasses('warning')}
              >
                {issueCount === 0 ? (
                  <>
                    <CheckCircle2 className="mr-1 size-3.5" />
                    All Checks Healthy
                  </>
                ) : (
                  <>
                    <AlertTriangle className="mr-1 size-3.5" />
                    {issueCount} {issueCount === 1 ? 'Check Needs' : 'Checks Need'} Attention
                  </>
                )}
              </Badge>
            </div>
            <p className="text-sm text-muted-foreground">
              Live server diagnostics for background jobs, scheduler, database, cache, email, and errors
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => (onClose ? onClose() : navigate(-1))}
          >
            <ArrowLeft className="mr-1.5 size-4" />
            {onClose ? 'Close' : 'Back'}
          </Button>
          <Button
            type="button"
            variant="default"
            size="sm"
            onClick={() => void loadHealthReport(true)}
            disabled={isRefreshing}
          >
            <RefreshCw className={`mr-1.5 size-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            {isRefreshing ? 'Checking...' : 'Refresh'}
          </Button>
        </div>
      </div>

      {/* Top KPI Strip */}
      <section aria-label="System Health Overview" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Link to="/doctype/RQ%20Worker" className="block focus:outline-none">
          <Card className="group h-full transition-all hover:border-primary/40 hover:shadow-md">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">Background Workers</CardTitle>
              <Cpu className="size-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-2xl font-bold tracking-tight">
                  {formatInt(doc.total_background_workers)}
                </span>
                <Badge
                  variant="outline"
                  className={
                    issues.has('background_jobs_check')
                      ? toneClasses('danger')
                      : toneClasses('success')
                  }
                >
                  {doc.background_jobs_check || 'unknown'}
                </Badge>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {issues.has('total_background_workers')
                  ? 'No active workers detected'
                  : 'Workers processing queues'}
              </p>
            </CardContent>
          </Card>
        </Link>

        <Link to="/doctype/RQ%20Job" className="block focus:outline-none">
          <Card className="group h-full transition-all hover:border-primary/40 hover:shadow-md">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">Scheduler Status</CardTitle>
              <Clock className="size-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="flex items-baseline justify-between gap-2">
                <Badge
                  variant="outline"
                  className={`text-sm font-semibold ${
                    issues.has('scheduler_status') ? toneClasses('danger') : toneClasses('success')
                  }`}
                >
                  {doc.scheduler_status || 'Unknown'}
                </Badge>
                <ArrowUpRight className="size-4 text-muted-foreground opacity-60 group-hover:opacity-100" />
              </div>
              <p className="mt-2 truncate text-xs text-muted-foreground">
                {doc.oldest_unscheduled_job
                  ? `Pending job: ${doc.oldest_unscheduled_job}`
                  : 'All scheduled jobs up to date'}
              </p>
            </CardContent>
          </Card>
        </Link>

        <Link to="/reports/Database%20Storage%20Usage%20By%20Tables" className="block focus:outline-none">
          <Card className="group h-full transition-all hover:border-primary/40 hover:shadow-md">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">Database Storage</CardTitle>
              <Database className="size-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold tracking-tight">
                {formatMegabytes(doc.db_storage_usage)}
              </div>
              <p className="mt-1 truncate text-xs text-muted-foreground">
                {doc.database_version || doc.database || 'Database'} · {formatInt(doc.cache_keys)} cache keys
              </p>
            </CardContent>
          </Card>
        </Link>

        <Link to="/doctype/Error%20Log" className="block focus:outline-none">
          <Card className="group h-full transition-all hover:border-primary/40 hover:shadow-md">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">Errors (Last 24h)</CardTitle>
              <ShieldAlert className="size-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-2xl font-bold tracking-tight">
                  {formatInt(doc.total_errors)}
                </span>
                {issues.has('total_errors') && (
                  <Badge variant="outline" className={toneClasses('danger')}>
                    High
                  </Badge>
                )}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {topErrors.length > 0
                  ? `${topErrors.length} distinct top error groups`
                  : 'No errors logged in the last 24h'}
              </p>
            </CardContent>
          </Card>
        </Link>
      </section>

      {/* Main Diagnostics Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Background Jobs & Queues */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="flex items-center gap-2 text-base">
                <Activity className="size-4 text-primary" />
                Background Jobs &amp; Queues
              </CardTitle>
              <Link
                to="/doctype/RQ%20Job"
                className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary"
              >
                RQ Jobs <ArrowUpRight className="size-3" />
              </Link>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <MetricRow
                label="Total Background Workers"
                value={formatInt(doc.total_background_workers)}
                isBad={issues.has('total_background_workers')}
                to="/doctype/RQ%20Worker"
              />
              <MetricRow
                label="Background Jobs Check"
                value={doc.background_jobs_check || '—'}
                isBad={issues.has('background_jobs_check')}
                to="/doctype/RQ%20Job"
              />
              <MetricRow
                label="Scheduler Status"
                value={doc.scheduler_status || '—'}
                isBad={issues.has('scheduler_status')}
                to="/doctype/RQ%20Job"
              />
              {doc.oldest_unscheduled_job && (
                <MetricRow
                  label="Oldest Unscheduled Job"
                  value={doc.oldest_unscheduled_job}
                  isBad={issues.has('oldest_unscheduled_job')}
                  to={`/doctype/Scheduled%20Job%20Type/${encodeURIComponent(doc.oldest_unscheduled_job)}`}
                />
              )}
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Queue Status
              </h4>
              <div className="rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Queue</TableHead>
                      <TableHead className="text-right">Pending Jobs</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {queues.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={2} className="text-center text-xs text-muted-foreground py-4">
                          No queues reported
                        </TableCell>
                      </TableRow>
                    ) : (
                      queues.map((row, idx) => {
                        const pending = row.pending_jobs ?? 0;
                        const isBad = pending > 50;
                        return (
                          <TableRow key={`${row.queue}-${idx}`}>
                            <TableCell className="font-mono text-xs font-medium">{row.queue || '—'}</TableCell>
                            <TableCell className="text-right">
                              <Badge
                                variant="outline"
                                className={isBad ? toneClasses('danger') : toneClasses('neutral')}
                              >
                                {formatInt(pending)}
                              </Badge>
                            </TableCell>
                          </TableRow>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </div>
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Background Workers ({workers.length})
              </h4>
              <div className="rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Queues</TableHead>
                      <TableHead className="text-right">Count</TableHead>
                      <TableHead className="text-right">Utilization</TableHead>
                      <TableHead className="text-right">Failed</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {workers.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={4} className="text-center text-xs text-muted-foreground py-4">
                          No active background workers
                        </TableCell>
                      </TableRow>
                    ) : (
                      workers.map((w, idx) => (
                        <TableRow key={`${w.queues}-${idx}`}>
                          <TableCell className="font-mono text-xs">{w.queues || '—'}</TableCell>
                          <TableCell className="text-right text-xs">{formatInt(w.count)}</TableCell>
                          <TableCell className="text-right">
                            <Badge
                              variant="outline"
                              className={(w.utilization ?? 0) > 70 ? toneClasses('danger') : toneClasses('neutral')}
                            >
                              {formatInt(w.utilization)}%
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <Badge
                              variant="outline"
                              className={(w.failed_jobs ?? 0) > 50 ? toneClasses('danger') : toneClasses('neutral')}
                            >
                              {formatInt(w.failed_jobs)}
                            </Badge>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </div>

            {failingJobs.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Failing Scheduled Jobs (Last 7d)
                </h4>
                <div className="rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Scheduled Job</TableHead>
                        <TableHead className="text-right">Failure Rate</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {failingJobs.map((job, idx) => (
                        <TableRow key={`${job.scheduled_job_type}-${idx}`}>
                          <TableCell className="text-xs">{job.scheduled_job_type || '—'}</TableCell>
                          <TableCell className="text-right">
                            <Badge
                              variant="outline"
                              className={(job.failure_rate ?? 0) > 10 ? toneClasses('danger') : toneClasses('warning')}
                            >
                              {formatInt(job.failure_rate)}%
                            </Badge>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Database & Cache */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="flex items-center gap-2 text-base">
                <Database className="size-4 text-primary" />
                Database &amp; Cache
              </CardTitle>
              <Link
                to="/reports/Database%20Storage%20Usage%20By%20Tables"
                className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary"
              >
                Storage Report <ArrowUpRight className="size-3" />
              </Link>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <MetricRow label="Database Engine" value={doc.database || '—'} />
              <MetricRow label="Database Version" value={doc.database_version || '—'} />
              <MetricRow label="Storage Usage" value={formatMegabytes(doc.db_storage_usage)} />
              <MetricRow label="Bufferpool Size" value={formatBytesReadable(doc.bufferpool_size)} />
              <MetricRow
                label="Binary Logging"
                value={doc.binary_logging || '—'}
                isBad={issues.has('binary_logging')}
              />
              <MetricRow label="Cache Keys" value={formatInt(doc.cache_keys)} />
              <MetricRow label="Cache Memory Usage" value={doc.cache_memory_usage || '—'} />
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Top Tables by Storage
              </h4>
              <div className="rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Table</TableHead>
                      <TableHead className="text-right">Size (MB)</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {topTables.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={2} className="text-center text-xs text-muted-foreground py-4">
                          No table usage metrics available
                        </TableCell>
                      </TableRow>
                    ) : (
                      topTables.map((t, idx) => {
                        const sz = Number(t.size) || 0;
                        const pct = maxTableSize > 0 ? Math.max(4, Math.round((sz / maxTableSize) * 100)) : 0;
                        return (
                          <TableRow key={`${t.table}-${idx}`}>
                            <TableCell className="space-y-1">
                              <div className="font-mono text-xs font-medium">{t.table || '—'}</div>
                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                                <div className="h-full rounded-full bg-primary/70" style={{ width: `${pct}%` }} />
                              </div>
                            </TableCell>
                            <TableCell className="text-right font-mono text-xs whitespace-nowrap">
                              {sz.toFixed(2)} MB
                            </TableCell>
                          </TableRow>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Top Errors (Last 24h) */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldAlert className="size-4 text-primary" />
                Top Errors (Last 24h)
              </CardTitle>
              <Link
                to="/doctype/Error%20Log"
                className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary"
              >
                Error Log <ArrowUpRight className="size-3" />
              </Link>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <MetricRow
              label="Total Errors (Last 1 day)"
              value={formatInt(doc.total_errors)}
              isBad={issues.has('total_errors')}
              to="/doctype/Error%20Log"
            />
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Error Title</TableHead>
                    <TableHead className="text-right">Occurrences</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {topErrors.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={2} className="text-center text-xs text-muted-foreground py-4">
                        No errors recorded in the last 24 hours
                      </TableCell>
                    </TableRow>
                  ) : (
                    topErrors.map((errRow, idx) => {
                      const count = errRow.occurrences ?? 0;
                      const isBad = count > 10;
                      return (
                        <TableRow key={`${errRow.title}-${idx}`}>
                          <TableCell className="max-w-[320px] truncate text-xs" title={errRow.title}>
                            {errRow.title || '—'}
                          </TableCell>
                          <TableCell className="text-right">
                            <Badge
                              variant="outline"
                              className={isBad ? toneClasses('danger') : toneClasses('neutral')}
                            >
                              {formatInt(count)}
                            </Badge>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>

        {/* Users, Emails & Storage */}
        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Users className="size-4 text-primary" />
                  Users &amp; Sessions
                </CardTitle>
                <Link
                  to="/doctype/User"
                  className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary"
                >
                  Users <ArrowUpRight className="size-3" />
                </Link>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              <div>
                <MetricRow label="Total Users" value={formatInt(doc.total_users)} to="/doctype/User" />
                <MetricRow label="New Users (Last 30d)" value={formatInt(doc.new_users)} />
                <MetricRow label="Active Sessions" value={formatInt(doc.active_sessions)} />
                <MetricRow
                  label="Failed Logins (Last 30d)"
                  value={formatInt(doc.failed_logins)}
                  isBad={issues.has('failed_logins')}
                  to="/doctype/Activity%20Log"
                />
              </div>

              {activeUsers.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Recent Active Users
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {activeUsers.map((u) => (
                      <Link key={u} to={`/doctype/User/${encodeURIComponent(u)}`}>
                        <Badge variant="secondary" className="cursor-pointer font-normal hover:bg-accent">
                          {u}
                        </Badge>
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                  <Mail className="size-4 text-primary" />
                  Emails (7d)
                </CardTitle>
              </CardHeader>
              <CardContent>
                <MetricRow
                  label="Outgoing"
                  value={formatInt(doc.total_outgoing_emails)}
                  to="/doctype/Email%20Queue"
                />
                <MetricRow
                  label="Pending"
                  value={formatInt(doc.pending_emails)}
                  isBad={issues.has('pending_emails')}
                  to="/doctype/Email%20Queue"
                />
                <MetricRow
                  label="Failed"
                  value={formatInt(doc.failed_emails)}
                  isBad={issues.has('failed_emails')}
                  to="/doctype/Email%20Queue"
                />
                <MetricRow
                  label="Handled"
                  value={formatInt(doc.handled_emails)}
                  to="/doctype/Communication"
                />
                <MetricRow
                  label="Unhandled"
                  value={formatInt(doc.unhandled_emails)}
                  isBad={issues.has('unhandled_emails')}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                  <HardDrive className="size-4 text-primary" />
                  Storage &amp; Backups
                </CardTitle>
              </CardHeader>
              <CardContent>
                <MetricRow label="Public Files" value={formatMegabytes(doc.public_files_size)} />
                <MetricRow label="Private Files" value={formatMegabytes(doc.private_files_size)} />
                <MetricRow
                  label="Onsite Backups"
                  value={formatInt(doc.onsite_backups)}
                  isBad={issues.has('onsite_backups')}
                />
                <MetricRow label="Backups Size" value={formatMegabytes(doc.backups_size)} />
                {doc.socketio_transport_mode && (
                  <MetricRow
                    label="Realtime"
                    value={
                      <span className="inline-flex items-center gap-1">
                        <Server className="size-3" />
                        {doc.socketio_transport_mode}
                      </span>
                    }
                  />
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}

export default SystemHealthReportView;
