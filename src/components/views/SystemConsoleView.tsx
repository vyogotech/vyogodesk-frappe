import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Check,
  Clock,
  Code2,
  Copy,
  Database,
  Download,
  ExternalLink,
  History,
  Loader2,
  Play,
  RefreshCw,
  Table2,
  Terminal,
  Trash2,
} from 'lucide-react';
import { getFrappeClient } from '../../lib/api/client';
import { toneClasses } from '../../lib/indicator';
import { cn } from '../../lib/utils';
import { Alert, AlertDescription, AlertTitle } from '../ui/alert';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Checkbox } from '../ui/checkbox';
import { Label } from '../ui/label';
import { Skeleton } from '../ui/skeleton';
import { Switch } from '../ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../ui/table';
import { Textarea } from '../ui/textarea';

export type ConsoleMode = 'Python' | 'SQL';

export interface SystemConsoleExecuteResponse {
  doctype?: string;
  name?: string;
  type?: ConsoleMode;
  console?: string;
  output?: string | null;
  commit?: 0 | 1 | boolean;
  show_processlist?: 0 | 1 | boolean;
}

export interface ProcesslistRow {
  Id?: string | number;
  User?: string;
  Host?: string;
  db?: string;
  Command?: string;
  Time?: string | number;
  State?: string;
  Info?: string | null;
  Progress?: string | number;
}

export interface ConsoleLogEntry {
  name: string;
  script?: string;
  type?: string;
  committed?: 0 | 1 | boolean;
  creation?: string;
  owner?: string;
}

export interface SystemConsoleViewProps {
  onClose?: () => void;
}

const PYTHON_SNIPPETS: ReadonlyArray<{ label: string; code: string }> = [
  {
    label: 'Session & Apps',
    code: 'print("User:", frappe.session.user)\nprint("Apps:", frappe.get_installed_apps())',
  },
  {
    label: 'Count Users',
    code: 'print("Active Users:", frappe.db.count("User", {"enabled": 1}))',
  },
  {
    label: 'Recent Errors',
    code: 'for e in frappe.get_all("Error Log", fields=["name", "method"], limit=5):\n    print(e.name, "-", e.method)',
  },
];

const SQL_SNIPPETS: ReadonlyArray<{ label: string; code: string }> = [
  {
    label: 'Sample DocTypes',
    code: 'SELECT name, module, issingle, istable\nFROM `tabDocType`\nORDER BY modified DESC\nLIMIT 10',
  },
  {
    label: 'Enabled Users',
    code: 'SELECT name, full_name, user_type, enabled\nFROM `tabUser`\nWHERE enabled = 1\nLIMIT 10',
  },
  {
    label: 'Companies',
    code: 'SELECT name, abbr, default_currency, country\nFROM `tabCompany`\nLIMIT 10',
  },
];

export interface ParsedSqlResult {
  isTraceback: boolean;
  rows: Record<string, unknown>[];
  columns: string[];
  rawText: string;
}

/**
 * Parses `System Console` SQL `output` mirroring Frappe's `system_console.js:61-79`:
 * - Traceback text (or non-array JSON) renders in the error/text output viewer.
 * - Valid JSON array of objects renders as a structured DataTable with dynamic columns.
 */
export function parseSqlConsoleOutput(output: string): ParsedSqlResult {
  const trimmed = output.trim();
  if (!trimmed) {
    return { isTraceback: false, rows: [], columns: [], rawText: '' };
  }
  if (trimmed.startsWith('Traceback')) {
    return { isTraceback: true, rows: [], columns: [], rawText: output };
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      const rows = parsed.filter(
        (item): item is Record<string, unknown> =>
          item !== null && typeof item === 'object' && !Array.isArray(item),
      );
      const colSet = new Set<string>();
      for (const row of rows) {
        for (const key of Object.keys(row)) {
          colSet.add(key);
        }
      }
      return {
        isTraceback: false,
        rows,
        columns: Array.from(colSet),
        rawText: JSON.stringify(parsed, null, 2),
      };
    }
  } catch {
    // Non-JSON error text
  }
  return { isTraceback: false, rows: [], columns: [], rawText: output };
}

function formatCellValue(value: unknown): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildCsv(columns: string[], rows: Record<string, unknown>[]): string {
  const header = columns.map(escapeCsvCell).join(',');
  const body = rows.map((row) => columns.map((col) => escapeCsvCell(row[col])).join(','));
  return [header, ...body].join('\n');
}

function formatShortTimestamp(iso?: string): string {
  if (!iso) return '';
  const cleaned = iso.replace(' ', 'T');
  const d = new Date(cleaned);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16);
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Built-in DocType Form override for Frappe's `System Console` Single DocType.
 *
 * Calls Frappe's native endpoints directly:
 * - `POST frappe.desk.doctype.system_console.system_console.execute_code`
 * - `frappe.desk.doctype.system_console.system_console.show_processlist` (5s polling when toggled)
 * - `Console Log` history list (`frappe.desk.reportview.get`)
 *
 * Registered via `DocTypeRegistry.register('System Console', ...)` so downstream extensions
 * can cleanly replace it using `host.doctypes.registerForm('System Console', ...)`.
 */
export const SystemConsoleView: React.FC<SystemConsoleViewProps> = ({ onClose }) => {
  const navigate = useNavigate();

  // Read optional handoff from `localStorage` matching Frappe `system_console.js:24-32`
  const [mode, setMode] = useState<ConsoleMode>(() => {
    try {
      const stagedType = window.localStorage.getItem('system_console_type');
      if (stagedType === 'SQL' || stagedType === 'Python') return stagedType;
    } catch {
      // Ignore storage access failures
    }
    return 'Python';
  });
  const [code, setCode] = useState<string>(() => {
    try {
      return window.localStorage.getItem('system_console_code') ?? '';
    } catch {
      return '';
    }
  });
  const [commit, setCommit] = useState<boolean>(false);
  const [output, setOutput] = useState<string>('');
  const [hasExecuted, setHasExecuted] = useState<boolean>(false);
  const [isExecuting, setIsExecuting] = useState<boolean>(false);
  const [execError, setExecError] = useState<string | null>(null);
  const [lastDurationMs, setLastDurationMs] = useState<number | null>(null);
  const [sqlViewMode, setSqlViewMode] = useState<'table' | 'json'>('table');
  const [copiedOutput, setCopiedOutput] = useState<boolean>(false);

  // Processlist state (5-second polling when enabled, matching `system_console.js:81-125`)
  const [showProcesslist, setShowProcesslist] = useState<boolean>(false);
  const [processlist, setProcesslist] = useState<ProcesslistRow[]>([]);
  const [processlistLoading, setProcesslistLoading] = useState<boolean>(false);
  const [processlistError, setProcesslistError] = useState<string | null>(null);
  const [processlistUpdatedAt, setProcesslistUpdatedAt] = useState<Date | null>(null);

  // Recent Console Log history
  const [recentLogs, setRecentLogs] = useState<ConsoleLogEntry[]>([]);
  const [logsLoading, setLogsLoading] = useState<boolean>(true);

  const editorRef = useRef<HTMLTextAreaElement | null>(null);

  // Clear one-shot localStorage handoff once mounted (mirroring system_console.js:30-31)
  useEffect(() => {
    try {
      if (
        window.localStorage.getItem('system_console_code') &&
        window.localStorage.getItem('system_console_type')
      ) {
        window.localStorage.removeItem('system_console_code');
        window.localStorage.removeItem('system_console_type');
      }
    } catch {
      // Ignore storage access failures
    }
  }, []);

  const loadRecentLogs = useCallback(async () => {
    setLogsLoading(true);
    try {
      const { rows } = await getFrappeClient().getList<ConsoleLogEntry>({
        doctype: 'Console Log',
        fields: ['name', 'script', 'type', 'committed', 'creation', 'owner'],
        orderBy: 'creation desc',
        pageLength: 10,
      });
      setRecentLogs(rows);
    } catch {
      // Non-fatal if Console Log isn't readable for the current role
      setRecentLogs([]);
    } finally {
      setLogsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRecentLogs();
  }, [loadRecentLogs]);

  const fetchProcesslist = useCallback(async () => {
    setProcesslistLoading(true);
    setProcesslistError(null);
    try {
      const res = await getFrappeClient().call<ProcesslistRow[]>(
        'frappe.desk.doctype.system_console.system_console.show_processlist',
      );
      setProcesslist(Array.isArray(res) ? res : []);
      setProcesslistUpdatedAt(new Date());
    } catch (err) {
      setProcesslistError(
        err instanceof Error ? err.message : 'Unable to load database processlist',
      );
    } finally {
      setProcesslistLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!showProcesslist) {
      setProcesslist([]);
      setProcesslistError(null);
      setProcesslistUpdatedAt(null);
      return;
    }
    void fetchProcesslist();
    const timer = window.setInterval(() => {
      void fetchProcesslist();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [showProcesslist, fetchProcesslist]);

  const handleModeChange = (nextMode: ConsoleMode) => {
    if (nextMode === mode) return;
    setMode(nextMode);
    setOutput('');
    setHasExecuted(false);
    setExecError(null);
    setLastDurationMs(null);
    if (nextMode === 'SQL') {
      setCommit(false);
    }
  };

  const handleExecute = useCallback(async () => {
    if (isExecuting) return;
    setIsExecuting(true);
    setExecError(null);
    const startedAt = performance.now();

    const payloadDoc = {
      doctype: 'System Console',
      name: 'System Console',
      type: mode,
      console: code,
      commit: mode === 'Python' && commit ? 1 : 0,
      show_processlist: showProcesslist ? 1 : 0,
    };

    try {
      const result = await getFrappeClient().call<SystemConsoleExecuteResponse>(
        'frappe.desk.doctype.system_console.system_console.execute_code',
        { doc: JSON.stringify(payloadDoc) },
      );
      setLastDurationMs(Math.round(performance.now() - startedAt));
      setOutput(result?.output ?? '');
      setHasExecuted(true);
      if (result && result.commit !== undefined && mode === 'Python') {
        setCommit(Boolean(result.commit));
      }
      void loadRecentLogs();
    } catch (err) {
      setLastDurationMs(Math.round(performance.now() - startedAt));
      setExecError(err instanceof Error ? err.message : 'Failed to execute System Console script');
    } finally {
      setIsExecuting(false);
    }
  }, [isExecuting, mode, code, commit, showProcesslist, loadRecentLogs]);

  // Global Shift+Enter / Cmd+Enter / Ctrl+Enter shortcut (matches system_console.js:6-12)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && (e.shiftKey || e.metaKey || e.ctrlKey)) {
        // Avoid hijacking Enter inside buttons/links outside editor
        const target = e.target as HTMLElement | null;
        if (target && (target.tagName === 'BUTTON' || target.tagName === 'A')) return;
        e.preventDefault();
        void handleExecute();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleExecute]);

  const sqlParsed = useMemo(
    () => (mode === 'SQL' ? parseSqlConsoleOutput(output) : null),
    [mode, output],
  );

  const isTraceback =
    mode === 'Python'
      ? output.trimStart().startsWith('Traceback')
      : Boolean(sqlParsed?.isTraceback);

  const handleCopyOutput = async () => {
    const text = mode === 'SQL' && sqlParsed ? sqlParsed.rawText : output;
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedOutput(true);
      window.setTimeout(() => setCopiedOutput(false), 1800);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  const handleDownloadCsv = () => {
    if (!sqlParsed || sqlParsed.columns.length === 0) return;
    const csv = buildCsv(sqlParsed.columns, sqlParsed.rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `system-console-query-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Support Tab indentation inside the code editor
    if (e.key === 'Tab' && !e.shiftKey) {
      e.preventDefault();
      const el = e.currentTarget;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const next = `${code.slice(0, start)}    ${code.slice(end)}`;
      setCode(next);
      window.requestAnimationFrame(() => {
        el.selectionStart = el.selectionEnd = start + 4;
      });
    }
  };

  const snippets = mode === 'Python' ? PYTHON_SNIPPETS : SQL_SNIPPETS;

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto w-full max-w-7xl space-y-5 px-5 py-5">
        {/* Header */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 shrink-0"
              onClick={() => (onClose ? onClose() : navigate(-1))}
              aria-label="Go back"
            >
              <ArrowLeft className="size-4" />
            </Button>
            <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-card">
              <Terminal className="size-4 text-primary" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-xl font-semibold tracking-tight text-foreground">
                  System Console
                </h1>
                <Badge variant="outline" className="text-xs font-normal">
                  {mode}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                Execute sandboxed Python or read-only SQL queries directly against the site
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" size="sm" asChild>
              <Link to="/doctype/Console%20Log">
                <History className="mr-1.5 size-3.5" />
                Logs
                <ExternalLink className="ml-1.5 size-3 opacity-60" />
              </Link>
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => void handleExecute()}
              disabled={isExecuting}
              aria-label="Execute console script"
            >
              {isExecuting ? (
                <>
                  <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                  Executing...
                </>
              ) : (
                <>
                  <Play className="mr-1.5 size-3.5" />
                  Execute
                  <kbd className="ml-2 hidden rounded bg-primary-foreground/20 px-1.5 py-0.5 text-[10px] font-medium sm:inline-block">
                    ⇧↵
                  </kbd>
                </>
              )}
            </Button>
          </div>
        </div>

        {/* Main 2-column workspace: Console & Output (left) + Recent Runs (right) */}
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
          <div className="min-w-0 space-y-5">
            {/* Execute Card */}
            <Card className="border shadow-sm">
              <CardHeader className="pb-3">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-2">
                    <div
                      role="group"
                      aria-label="Console language"
                      className="inline-flex rounded-md border bg-muted/40 p-0.5"
                    >
                      <Button
                        type="button"
                        variant={mode === 'Python' ? 'secondary' : 'ghost'}
                        size="sm"
                        className={cn(
                          'h-7 px-3 text-xs',
                          mode === 'Python' && 'bg-background shadow-sm font-medium',
                        )}
                        onClick={() => handleModeChange('Python')}
                      >
                        <Code2 className="mr-1.5 size-3.5" />
                        Python
                      </Button>
                      <Button
                        type="button"
                        variant={mode === 'SQL' ? 'secondary' : 'ghost'}
                        size="sm"
                        className={cn(
                          'h-7 px-3 text-xs',
                          mode === 'SQL' && 'bg-background shadow-sm font-medium',
                        )}
                        onClick={() => handleModeChange('SQL')}
                      >
                        <Database className="mr-1.5 size-3.5" />
                        SQL
                      </Button>
                    </div>

                    {mode === 'Python' ? (
                      <div className="flex items-center gap-2 pl-2">
                        <Checkbox
                          id="system-console-commit"
                          checked={commit}
                          onCheckedChange={(checked) => setCommit(checked === true)}
                        />
                        <Label
                          htmlFor="system-console-commit"
                          className="cursor-pointer text-xs font-medium text-foreground"
                        >
                          Commit
                        </Label>
                        {commit && (
                          <Badge
                            variant="outline"
                            className={cn('text-[11px] font-normal', toneClasses('warning'))}
                          >
                            <AlertTriangle className="mr-1 size-3" />
                            Writes persist
                          </Badge>
                        )}
                      </div>
                    ) : (
                      <Badge variant="secondary" className="text-[11px] font-normal">
                        Read-only transaction
                      </Badge>
                    )}
                  </div>

                  {/* Quick Snippets & Clear */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {snippets.map((snippet) => (
                      <Button
                        key={snippet.label}
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
                        onClick={() => {
                          setCode(snippet.code);
                          editorRef.current?.focus();
                        }}
                      >
                        {snippet.label}
                      </Button>
                    ))}
                    {code.length > 0 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive"
                        onClick={() => {
                          setCode('');
                          editorRef.current?.focus();
                        }}
                        aria-label="Clear editor"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              </CardHeader>

              <CardContent className="space-y-2.5 pt-0">
                <Textarea
                  ref={editorRef}
                  aria-label="Console code editor"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  onKeyDown={handleEditorKeyDown}
                  rows={10}
                  spellCheck={false}
                  autoCapitalize="off"
                  autoCorrect="off"
                  placeholder={
                    mode === 'Python'
                      ? '# Write Frappe safe_exec Python here...\nprint(frappe.session.user)'
                      : '-- Write a read-only SQL SELECT query here...\nSELECT name, module FROM `tabDocType` LIMIT 10'
                  }
                  className="min-h-[210px] resize-y font-mono text-xs leading-relaxed bg-muted/30"
                />
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>
                    {mode === 'Python' ? (
                      <>
                        To print output use <code className="rounded bg-muted px-1 py-0.5 font-mono">print(text)</code>.
                        Uncommitted changes roll back automatically.
                      </>
                    ) : (
                      <>
                        Executes inside a read-only database transaction via{' '}
                        <code className="rounded bg-muted px-1 py-0.5 font-mono">read_sql</code>.
                      </>
                    )}
                  </span>
                  <span>Press Shift+Enter (or ⌘/Ctrl+Enter) to execute</span>
                </div>
              </CardContent>
            </Card>

            {/* Execution Error Alert */}
            {execError && (
              <Alert variant="destructive">
                <AlertCircle className="size-4" />
                <AlertTitle>Execution failed</AlertTitle>
                <AlertDescription className="whitespace-pre-wrap font-mono text-xs">
                  {execError}
                </AlertDescription>
              </Alert>
            )}

            {/* Output Card */}
            <Card className="border shadow-sm">
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CardTitle className="text-sm font-semibold">Output</CardTitle>
                    {hasExecuted && mode === 'SQL' && sqlParsed && !sqlParsed.isTraceback && (
                      <Badge variant="secondary" className="text-xs font-normal tabular-nums">
                        {sqlParsed.rows.length} {sqlParsed.rows.length === 1 ? 'row' : 'rows'}
                      </Badge>
                    )}
                    {isTraceback && (
                      <Badge variant="destructive" className="text-xs font-normal">
                        Traceback
                      </Badge>
                    )}
                    {lastDurationMs !== null && (
                      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground tabular-nums">
                        <Clock className="size-3" />
                        {lastDurationMs} ms
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {mode === 'SQL' && sqlParsed && !sqlParsed.isTraceback && sqlParsed.rows.length > 0 && (
                      <>
                        <div className="inline-flex rounded-md border bg-muted/40 p-0.5">
                          <Button
                            type="button"
                            variant={sqlViewMode === 'table' ? 'secondary' : 'ghost'}
                            size="sm"
                            className={cn(
                              'h-6 px-2 text-xs',
                              sqlViewMode === 'table' && 'bg-background shadow-sm',
                            )}
                            onClick={() => setSqlViewMode('table')}
                          >
                            <Table2 className="mr-1 size-3" />
                            Table
                          </Button>
                          <Button
                            type="button"
                            variant={sqlViewMode === 'json' ? 'secondary' : 'ghost'}
                            size="sm"
                            className={cn(
                              'h-6 px-2 text-xs',
                              sqlViewMode === 'json' && 'bg-background shadow-sm',
                            )}
                            onClick={() => setSqlViewMode('json')}
                          >
                            JSON
                          </Button>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 px-2.5 text-xs"
                          onClick={handleDownloadCsv}
                        >
                          <Download className="mr-1 size-3" />
                          CSV
                        </Button>
                      </>
                    )}
                    {output && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 px-2.5 text-xs"
                        onClick={() => void handleCopyOutput()}
                      >
                        {copiedOutput ? (
                          <>
                            <Check className="mr-1 size-3" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="mr-1 size-3" />
                            Copy
                          </>
                        )}
                      </Button>
                    )}
                  </div>
                </div>
              </CardHeader>

              <CardContent className="pt-0">
                {!hasExecuted ? (
                  <div className="rounded-md border border-dashed bg-muted/20 px-4 py-8 text-center text-xs text-muted-foreground">
                    Run a {mode} script to view output here.
                  </div>
                ) : mode === 'SQL' && sqlParsed && !sqlParsed.isTraceback ? (
                  sqlParsed.rows.length === 0 ? (
                    <div className="rounded-md border bg-muted/20 px-4 py-6 text-center text-xs text-muted-foreground">
                      Query executed successfully and returned 0 rows.
                    </div>
                  ) : sqlViewMode === 'table' ? (
                    <div className="max-h-[420px] overflow-auto rounded-md border">
                      <Table>
                        <TableHeader className="sticky top-0 bg-muted/80 backdrop-blur-sm">
                          <TableRow>
                            {sqlParsed.columns.map((col) => (
                              <TableHead key={col} className="whitespace-nowrap font-mono text-xs">
                                {col}
                              </TableHead>
                            ))}
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {sqlParsed.rows.map((row, idx) => (
                            <TableRow key={idx}>
                              {sqlParsed.columns.map((col) => {
                                const val = row[col];
                                const isNull = val === null || val === undefined;
                                return (
                                  <TableCell
                                    key={col}
                                    className={cn(
                                      'max-w-[320px] truncate whitespace-nowrap font-mono text-xs',
                                      isNull && 'italic text-muted-foreground',
                                    )}
                                    title={formatCellValue(val)}
                                  >
                                    {formatCellValue(val)}
                                  </TableCell>
                                );
                              })}
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  ) : (
                    <pre className="max-h-[420px] overflow-auto rounded-md border bg-muted/30 p-3 font-mono text-xs leading-relaxed text-foreground">
                      {sqlParsed.rawText}
                    </pre>
                  )
                ) : (
                  <pre
                    className={cn(
                      'max-h-[420px] overflow-auto whitespace-pre-wrap break-words rounded-md border p-3 font-mono text-xs leading-relaxed',
                      isTraceback
                        ? 'border-destructive/40 bg-destructive/5 text-destructive'
                        : 'bg-muted/30 text-foreground',
                    )}
                  >
                    {output || '(No printed output)'}
                  </pre>
                )}
              </CardContent>
            </Card>

            {/* Database Processes Card */}
            <Card className="border shadow-sm">
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <CardTitle className="text-sm font-semibold">Database Processes</CardTitle>
                    <CardDescription className="text-xs">
                      Live database processlist (auto-refreshes every 5 seconds when enabled)
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-3">
                    {showProcesslist && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 px-2.5 text-xs"
                        onClick={() => void fetchProcesslist()}
                        disabled={processlistLoading}
                      >
                        <RefreshCw
                          className={cn('mr-1.5 size-3', processlistLoading && 'animate-spin')}
                        />
                        Refresh
                      </Button>
                    )}
                    <div className="flex items-center gap-2">
                      <Switch
                        id="system-console-processlist"
                        checked={showProcesslist}
                        onCheckedChange={setShowProcesslist}
                      />
                      <Label
                        htmlFor="system-console-processlist"
                        className="cursor-pointer text-xs font-medium"
                      >
                        Show Processlist
                      </Label>
                    </div>
                  </div>
                </div>
              </CardHeader>

              {showProcesslist && (
                <CardContent className="space-y-3 pt-0">
                  {processlistUpdatedAt && (
                    <p className="text-xs text-muted-foreground">
                      Requested on: {processlistUpdatedAt.toLocaleTimeString()} ({processlist.length}{' '}
                      {processlist.length === 1 ? 'process' : 'processes'})
                    </p>
                  )}

                  {processlistError ? (
                    <Alert variant="destructive">
                      <AlertCircle className="size-4" />
                      <AlertDescription className="text-xs">{processlistError}</AlertDescription>
                    </Alert>
                  ) : processlistLoading && processlist.length === 0 ? (
                    <div className="space-y-2">
                      <Skeleton className="h-8 w-full" />
                      <Skeleton className="h-8 w-full" />
                    </div>
                  ) : processlist.length === 0 ? (
                    <div className="rounded-md border bg-muted/20 px-4 py-6 text-center text-xs text-muted-foreground">
                      No active database processes returned.
                    </div>
                  ) : (
                    <div className="max-h-[320px] overflow-auto rounded-md border">
                      <Table>
                        <TableHeader className="sticky top-0 bg-muted/80 backdrop-blur-sm">
                          <TableRow>
                            <TableHead className="w-[70px] text-xs">Id</TableHead>
                            <TableHead className="w-[90px] text-xs">Time</TableHead>
                            <TableHead className="w-[140px] text-xs">State</TableHead>
                            <TableHead className="text-xs">Info</TableHead>
                            <TableHead className="w-[140px] text-xs">Progress / Wait</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {processlist.map((proc, idx) => (
                            <TableRow key={String(proc.Id ?? idx)}>
                              <TableCell className="font-mono text-xs tabular-nums">
                                {proc.Id ?? '—'}
                              </TableCell>
                              <TableCell className="font-mono text-xs tabular-nums">
                                {proc.Time ?? '—'}
                              </TableCell>
                              <TableCell className="text-xs text-muted-foreground">
                                {proc.State || proc.Command || '—'}
                              </TableCell>
                              <TableCell className="max-w-[420px] truncate font-mono text-xs" title={proc.Info ?? ''}>
                                {proc.Info || '—'}
                              </TableCell>
                              <TableCell className="font-mono text-xs tabular-nums">
                                {proc.Progress ?? '—'}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                </CardContent>
              )}
            </Card>
          </div>

          {/* Right Rail: Recent Console Logs */}
          <aside className="min-w-0">
            <Card className="border shadow-sm">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-sm font-semibold">Recent Runs</CardTitle>
                    <CardDescription className="text-xs">
                      Click any entry to load into editor
                    </CardDescription>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    onClick={() => void loadRecentLogs()}
                    disabled={logsLoading}
                    aria-label="Refresh console logs"
                  >
                    <RefreshCw className={cn('size-3.5', logsLoading && 'animate-spin')} />
                  </Button>
                </div>
              </CardHeader>

              <CardContent className="pt-0">
                {logsLoading && recentLogs.length === 0 ? (
                  <div className="space-y-2">
                    <Skeleton className="h-14 w-full" />
                    <Skeleton className="h-14 w-full" />
                    <Skeleton className="h-14 w-full" />
                  </div>
                ) : recentLogs.length === 0 ? (
                  <p className="py-4 text-center text-xs text-muted-foreground">
                    No console logs recorded yet.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {recentLogs.map((entry) => {
                      const entryType: ConsoleMode =
                        entry.type === 'SQL' ? 'SQL' : 'Python';
                      return (
                        <button
                          key={entry.name}
                          type="button"
                          onClick={() => {
                            setMode(entryType);
                            setCode(entry.script ?? '');
                            setCommit(Boolean(entry.committed) && entryType === 'Python');
                            editorRef.current?.focus();
                          }}
                          className="w-full rounded-md border bg-card p-2.5 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <div className="mb-1 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <Badge variant="outline" className="h-5 px-1.5 text-[10px] font-normal">
                                {entryType}
                              </Badge>
                              {Boolean(entry.committed) && (
                                <Badge
                                  variant="outline"
                                  className={cn('h-5 px-1.5 text-[10px] font-normal', toneClasses('warning'))}
                                >
                                  Committed
                                </Badge>
                              )}
                            </div>
                            <span className="text-[10px] text-muted-foreground">
                              {formatShortTimestamp(entry.creation)}
                            </span>
                          </div>
                          <p className="line-clamp-2 font-mono text-[11px] text-foreground">
                            {entry.script?.trim() || '(empty script)'}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </aside>
        </div>
      </div>
    </div>
  );
};

export default SystemConsoleView;
