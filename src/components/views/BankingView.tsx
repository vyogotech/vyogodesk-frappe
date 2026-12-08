import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  Check,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  FileSpreadsheet,
  Landmark,
  List,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  ScrollText,
  Search,
  Shuffle,
  Sparkles,
  Undo2,
  Upload,
} from 'lucide-react';
import { getFrappeClient } from '../../lib/api/client';
import { formatCurrency } from '../../lib/format/formatCurrency';
import { formatDate } from '../../lib/format/formatDate';
import { formatNumber } from '../../lib/format/formatNumber';
import { cn } from '../../lib/utils';
import type { DocField } from '../../core/types';
import { LinkField } from '../../views/fields/LinkField';
import { StatusBadge } from '../StatusBadge';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Checkbox } from '../ui/checkbox';
import { DateRangePicker, formatIsoDate, parseIsoDate } from '../ui/date-picker';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Progress } from '../ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select';
import { Separator } from '../ui/separator';
import { Skeleton } from '../ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import { useToast } from '../ui/use-toast';

export interface BankingViewProps {
  /** Optional initial company override. Defaults to Global Defaults' default_company. */
  initialCompany?: string;
  /** Optional initial Bank Account name override. */
  initialBankAccount?: string;
}

interface CompanyRow {
  name: string;
  default_currency?: string;
}

export interface BankAccountItem {
  name: string;
  account_name?: string;
  bank?: string;
  account?: string;
  bank_account_no?: string;
  company?: string;
  is_default?: 0 | 1;
  is_credit_card?: 0 | 1;
  last_integration_date?: string;
  account_currency?: string;
}

export interface BankTransactionItem {
  name: string;
  date?: string;
  deposit?: number;
  withdrawal?: number;
  currency?: string;
  description?: string;
  transaction_type?: string;
  bank_account?: string;
  company?: string;
  allocated_amount?: number;
  unallocated_amount?: number;
  reference_number?: string;
  party_type?: string;
  party?: string;
  status?: string;
  matched_transaction_rule?: string;
}

export interface LinkedPaymentVoucher {
  rank: number;
  doctype: string;
  name: string;
  paid_amount: number;
  reference_no?: string;
  reference_date?: string;
  posting_date?: string;
  party_type?: string;
  party?: string;
  currency?: string;
}

interface ReportColumn {
  fieldname?: string;
  label?: string;
  fieldtype?: string;
  options?: string;
  width?: number;
}

interface ReportSummaryItem {
  label?: string;
  value?: unknown;
  datatype?: string;
  currency?: string;
  indicator?: string;
}

interface QueryReportResponse {
  columns?: Array<ReportColumn | string>;
  result?: Array<Record<string, unknown> | unknown[]>;
  report_summary?: ReportSummaryItem[];
  message?: string;
}

const MATCH_DOCUMENT_TYPES = [
  { id: 'payment_entry', label: 'Payment Entry' },
  { id: 'journal_entry', label: 'Journal Entry' },
  { id: 'sales_invoice', label: 'Sales Invoice' },
  { id: 'purchase_invoice', label: 'Purchase Invoice' },
] as const;

const PARTY_TYPES = ['Customer', 'Supplier', 'Employee', 'Shareholder'] as const;

const JOURNAL_ENTRY_TYPES = [
  'Bank Entry',
  'Journal Entry',
  'Cash Entry',
  'Credit Card Entry',
  'Contra Entry',
] as const;

const RECONCILIATION_TOOL_PREFIX =
  'erpnext.accounts.doctype.bank_reconciliation_tool.bank_reconciliation_tool';

function shiftIsoDays(isoDate: string, deltaDays: number): string {
  const parsed = parseIsoDate(isoDate) ?? new Date();
  const next = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate() + deltaDays);
  return formatIsoDate(next);
}

function defaultDateRange(): [string, string] {
  const today = new Date();
  const from = new Date(today.getFullYear(), today.getMonth() - 3, 1);
  return [formatIsoDate(from), formatIsoDate(today)];
}

function getErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) {
    return err.message.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }
  if (typeof err === 'string' && err.trim()) {
    return err.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }
  return 'Request failed';
}

function stripHtmlTags(raw: string): string {
  return raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function formatMoney(amount: number | undefined | null, currency?: string): string {
  if (amount === undefined || amount === null || !Number.isFinite(Number(amount))) {
    return '—';
  }
  return formatCurrency(Number(amount), currency ? { currencySymbol: currency } : undefined);
}

function maskAccountNo(no?: string): string {
  if (!no) return '';
  const trimmed = no.trim();
  if (trimmed.length <= 4) return trimmed;
  return `•••• ${trimmed.slice(-4)}`;
}

function statusToneForTransaction(status?: string): 'success' | 'warning' | 'info' | 'danger' | 'neutral' {
  const normalized = (status ?? '').trim().toLowerCase();
  if (normalized === 'reconciled' || normalized === 'settled') return 'success';
  if (normalized === 'unreconciled') return 'warning';
  if (normalized === 'pending') return 'info';
  if (normalized === 'cancelled') return 'danger';
  return 'neutral';
}

function voucherKey(voucher: Pick<LinkedPaymentVoucher, 'doctype' | 'name'>): string {
  return `${voucher.doctype}::${voucher.name}`;
}

function columnKey(col: ReportColumn | string, idx: number): string {
  if (typeof col === 'string') return col.split(':')[0] || String(idx);
  return col.fieldname || col.label || String(idx);
}

function columnLabel(col: ReportColumn | string, idx: number): string {
  if (typeof col === 'string') return col.split(':')[0] || `Column ${idx + 1}`;
  return col.label || col.fieldname || `Column ${idx + 1}`;
}

function columnFieldtype(col: ReportColumn | string): string {
  if (typeof col === 'string') return col.split(':')[1]?.split('/')[0] || 'Data';
  return col.fieldtype || 'Data';
}

function columnOptions(col: ReportColumn | string): string | undefined {
  if (typeof col === 'string') {
    const spec = col.split(':')[1];
    if (!spec) return undefined;
    const slash = spec.indexOf('/');
    return slash >= 0 ? spec.slice(slash + 1).trim() || undefined : undefined;
  }
  return typeof col.options === 'string' && col.options.trim() ? col.options.trim() : undefined;
}

const NUMERIC_TYPES = new Set(['Currency', 'Float', 'Int', 'Percent']);

interface EmbeddedBankReportProps {
  reportName: string;
  filters: Record<string, unknown>;
  currency?: string;
  refreshTick: number;
}

function EmbeddedBankReport({
  reportName,
  filters,
  currency,
  refreshTick,
}: EmbeddedBankReportProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<QueryReportResponse | null>(null);

  const filterJson = useMemo(() => JSON.stringify(filters), [filters]);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const client = getFrappeClient();
      const parsedFilters = JSON.parse(filterJson) as Record<string, unknown>;
      const res = await client.call<QueryReportResponse>('frappe.desk.query_report.run', {
        report_name: reportName,
        filters: parsedFilters,
        ignore_prepared_report: 1,
      });
      setData(res ?? { columns: [], result: [] });
    } catch (err) {
      setError(getErrorMessage(err));
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [reportName, filterJson]);

  useEffect(() => {
    void loadReport();
  }, [loadReport, refreshTick]);

  const columns = data?.columns ?? [];
  const rows = (data?.result ?? []).filter((row) => row !== null && row !== undefined);
  const summary = data?.report_summary ?? [];

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-3">
        <div>
          <CardTitle className="text-base">{reportName}</CardTitle>
          <CardDescription>
            Live ERPNext query report scoped to the selected bank account and date range.
          </CardDescription>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadReport()}
            disabled={loading}
          >
            <RefreshCw className={cn('mr-1.5 size-3.5', loading && 'animate-spin')} />
            Refresh
          </Button>
          <Button type="button" variant="outline" size="sm" asChild>
            <Link to={`/reports/${encodeURIComponent(reportName)}`}>
              <ExternalLink className="mr-1.5 size-3.5" />
              Open Full Report
            </Link>
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {summary.length > 0 && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {summary.map((item, idx) => (
              <div
                key={`${item.label ?? 'summary'}-${idx}`}
                className="rounded-lg border border-border bg-muted/30 p-3"
              >
                <p className="text-xs text-muted-foreground">{item.label || 'Metric'}</p>
                <p className="mt-1 text-base font-semibold tabular-nums">
                  {item.datatype === 'Currency'
                    ? formatMoney(Number(item.value ?? 0), item.currency || currency)
                    : item.datatype === 'Int'
                      ? formatNumber(item.value, { decimals: 0 })
                      : String(item.value ?? '—')}
                </p>
              </div>
            ))}
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {loading ? (
          <div className="space-y-2">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        ) : columns.length === 0 || rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border py-12 text-center">
            <FileSpreadsheet className="mb-2 size-8 text-muted-foreground/60" />
            <p className="text-sm font-medium text-foreground">No entries found</p>
            <p className="mt-1 max-w-md text-xs text-muted-foreground">
              {data?.message
                ? stripHtmlTags(data.message)
                : `No rows returned for ${reportName} in the selected period.`}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-md border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  {columns.map((col, idx) => {
                    const ft = columnFieldtype(col);
                    return (
                      <TableHead
                        key={`${columnKey(col, idx)}-${idx}`}
                        className={cn(
                          'whitespace-nowrap text-xs',
                          NUMERIC_TYPES.has(ft) && 'text-right'
                        )}
                      >
                        {columnLabel(col, idx)}
                      </TableHead>
                    );
                  })}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row, rowIdx) => {
                  const isObj = !Array.isArray(row);
                  const isBold = isObj && Boolean((row as Record<string, unknown>).bold);
                  return (
                    <TableRow key={rowIdx} className={cn(isBold && 'bg-muted/40 font-semibold')}>
                      {columns.map((col, colIdx) => {
                        const key = columnKey(col, colIdx);
                        const ft = columnFieldtype(col);
                        const options = columnOptions(col);
                        const rawVal = isObj
                          ? (row as Record<string, unknown>)[key]
                          : (row as unknown[])[colIdx];

                        let content: React.ReactNode = '';
                        if (rawVal !== null && rawVal !== undefined && rawVal !== '') {
                          if (ft === 'Currency') {
                            content = formatMoney(Number(rawVal), currency);
                          } else if (ft === 'Float' || ft === 'Percent') {
                            content = formatNumber(rawVal, { decimals: 2 });
                          } else if (ft === 'Int') {
                            content = formatNumber(rawVal, { decimals: 0 });
                          } else if (ft === 'Date' || ft === 'Datetime') {
                            content = formatDate(rawVal);
                          } else if (ft === 'Link' && options && typeof rawVal === 'string') {
                            content = (
                              <Link
                                to={`/doctype/${encodeURIComponent(options)}/${encodeURIComponent(rawVal)}`}
                                className="text-primary underline-offset-4 hover:underline"
                              >
                                {rawVal}
                              </Link>
                            );
                          } else if (
                            ft === 'Dynamic Link' &&
                            options &&
                            isObj &&
                            typeof rawVal === 'string'
                          ) {
                            const dynDoctype = (row as Record<string, unknown>)[options];
                            if (typeof dynDoctype === 'string' && dynDoctype.trim()) {
                              content = (
                                <Link
                                  to={`/doctype/${encodeURIComponent(dynDoctype)}/${encodeURIComponent(rawVal)}`}
                                  className="text-primary underline-offset-4 hover:underline"
                                >
                                  {rawVal}
                                </Link>
                              );
                            } else {
                              content = stripHtmlTags(rawVal);
                            }
                          } else {
                            content = stripHtmlTags(String(rawVal));
                          }
                        }

                        return (
                          <TableCell
                            key={`${key}-${colIdx}`}
                            className={cn(
                              'whitespace-nowrap py-2.5 text-sm',
                              NUMERIC_TYPES.has(ft) && 'text-right tabular-nums'
                            )}
                          >
                            {content}
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function BankingView({ initialCompany, initialBankAccount }: BankingViewProps = {}) {
  const { toast } = useToast();

  // Companies & active selection
  const [companies, setCompanies] = useState<CompanyRow[]>([]);
  const [selectedCompany, setSelectedCompany] = useState<string>(initialCompany ?? '');
  const [bootstrapping, setBootstrapping] = useState(true);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);

  // Date range
  const [[fromDate, toDate], setDateRange] = useState<[string, string]>(() => defaultDateRange());

  // Bank accounts for selected company
  const [bankAccounts, setBankAccounts] = useState<BankAccountItem[]>([]);
  const [accountsLoading, setAccountsLoading] = useState(false);
  const [selectedBankName, setSelectedBankName] = useState<string>(initialBankAccount ?? '');

  // Active tab
  const [activeTab, setActiveTab] = useState<string>('match');

  // Balances & transactions for selected bank account
  const [openingBalance, setOpeningBalance] = useState<number | null>(null);
  const [closingBalance, setClosingBalance] = useState<number | null>(null);
  const [statementBalance, setStatementBalance] = useState<number | null>(null);
  const [statementBalanceDate, setStatementBalanceDate] = useState<string | null>(null);
  const [balancesLoading, setBalancesLoading] = useState(false);

  const [allTransactions, setAllTransactions] = useState<BankTransactionItem[]>([]);
  const [transactionsLoading, setTransactionsLoading] = useState(false);
  const [transactionsError, setTransactionsError] = useState<string | null>(null);

  // Match & Reconcile filters & selection
  const [matchSearch, setMatchSearch] = useState('');
  const [matchTypeFilter, setMatchTypeFilter] = useState<'all' | 'deposits' | 'withdrawals'>('all');
  const [selectedTxName, setSelectedTxName] = useState<string>('');
  const [docTypeFilters, setDocTypeFilters] = useState<string[]>([
    'payment_entry',
    'journal_entry',
    'sales_invoice',
    'purchase_invoice',
  ]);
  const [exactMatchOnly, setExactMatchOnly] = useState(false);

  // Matched vouchers for selected transaction
  const [vouchers, setVouchers] = useState<LinkedPaymentVoucher[]>([]);
  const [vouchersLoading, setVouchersLoading] = useState(false);
  const [vouchersError, setVouchersError] = useState<string | null>(null);
  const [selectedVoucherKeys, setSelectedVoucherKeys] = useState<Set<string>>(() => new Set());

  // Inline transaction detail edit (reference / party)
  const [editingTxMeta, setEditingTxMeta] = useState(false);
  const [editRefNumber, setEditRefNumber] = useState('');
  const [editPartyType, setEditPartyType] = useState('');
  const [editParty, setEditParty] = useState('');
  const [savingTxMeta, setSavingTxMeta] = useState(false);

  // All-transactions tab filters
  const [txTableSearch, setTxTableSearch] = useState('');
  const [txStatusFilter, setTxStatusFilter] = useState<string>('all');

  // Busy flags & refresh counter
  const [reconciling, setReconciling] = useState(false);
  const [autoReconciling, setAutoReconciling] = useState(false);
  const [unreconcilingName, setUnreconcilingName] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  // Statement closing balance dialog
  const [statementDialogOpen, setStatementDialogOpen] = useState(false);
  const [statementInput, setStatementInput] = useState('');
  const [savingStatementBalance, setSavingStatementBalance] = useState(false);

  // Create Payment Entry dialog
  const [peDialogOpen, setPeDialogOpen] = useState(false);
  const [pePartyType, setPePartyType] = useState('Customer');
  const [peParty, setPeParty] = useState('');
  const [peRefNumber, setPeRefNumber] = useState('');
  const [peModeOfPayment, setPeModeOfPayment] = useState('');
  const [creatingPe, setCreatingPe] = useState(false);

  // Create Journal Entry dialog
  const [jeDialogOpen, setJeDialogOpen] = useState(false);
  const [jeEntryType, setJeEntryType] = useState('Bank Entry');
  const [jeSecondAccount, setJeSecondAccount] = useState('');
  const [jeRefNumber, setJeRefNumber] = useState('');
  const [creatingJe, setCreatingJe] = useState(false);

  const selectedBank = useMemo(
    () => bankAccounts.find((b) => b.name === selectedBankName) ?? null,
    [bankAccounts, selectedBankName]
  );

  const activeCurrency = useMemo(() => {
    if (selectedBank?.account_currency) return selectedBank.account_currency;
    const companyCurrency = companies.find((c) => c.name === selectedCompany)?.default_currency;
    return companyCurrency || '';
  }, [selectedBank, companies, selectedCompany]);

  // 1. Bootstrap companies, default company, and active fiscal year dates
  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      setBootstrapping(true);
      setBootstrapError(null);
      try {
        const client = getFrappeClient();
        const [companyRes, defaultsRes, fyRes] = await Promise.all([
          client.getList<CompanyRow>({
            doctype: 'Company',
            fields: ['name', 'default_currency'],
            orderBy: 'name asc',
            pageLength: 50,
          }),
          client
            .call<Record<string, unknown>>('frappe.client.get_value', {
              doctype: 'Global Defaults',
              filters: 'Global Defaults',
              fieldname: ['default_company', 'current_fiscal_year'],
            })
            .catch(() => ({}) as Record<string, unknown>),
          client
            .getList<{ name: string; year_start_date?: string; year_end_date?: string }>({
              doctype: 'Fiscal Year',
              fields: ['name', 'year_start_date', 'year_end_date'],
              filters: [['disabled', '=', 0]],
              orderBy: 'year_start_date desc',
              pageLength: 10,
            })
            .catch(() => ({ rows: [] as { name: string; year_start_date?: string; year_end_date?: string }[] })),
        ]);

        if (cancelled) return;

        const list = companyRes.rows ?? [];
        setCompanies(list);

        const defaultCompany =
          initialCompany ||
          (typeof defaultsRes?.default_company === 'string' && defaultsRes.default_company) ||
          list[0]?.name ||
          '';
        setSelectedCompany(defaultCompany);

        // Align default range to current fiscal year start -> today if valid
        const currentFyName =
          typeof defaultsRes?.current_fiscal_year === 'string'
            ? defaultsRes.current_fiscal_year
            : '';
        const todayIso = formatIsoDate(new Date());
        const matchedFy =
          fyRes.rows.find((fy) => fy.name === currentFyName) ??
          fyRes.rows.find(
            (fy) =>
              fy.year_start_date &&
              fy.year_end_date &&
              fy.year_start_date <= todayIso &&
              fy.year_end_date >= todayIso
          );
        if (matchedFy?.year_start_date) {
          const endIso =
            matchedFy.year_end_date && matchedFy.year_end_date < todayIso
              ? matchedFy.year_end_date
              : todayIso;
          if (matchedFy.year_start_date <= endIso) {
            setDateRange([matchedFy.year_start_date, endIso]);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setBootstrapError(getErrorMessage(err));
        }
      } finally {
        if (!cancelled) {
          setBootstrapping(false);
        }
      }
    }
    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [initialCompany]);

  // 2. Load company Bank Accounts whenever selectedCompany changes
  const loadBankAccounts = useCallback(async () => {
    if (!selectedCompany) {
      setBankAccounts([]);
      setSelectedBankName('');
      return;
    }
    setAccountsLoading(true);
    try {
      const client = getFrappeClient();
      const res = await client.getList<BankAccountItem>({
        doctype: 'Bank Account',
        fields: [
          'name',
          'account_name',
          'bank',
          'account',
          'bank_account_no',
          'company',
          'is_default',
          'is_credit_card',
          'last_integration_date',
        ],
        filters: [
          ['is_company_account', '=', 1],
          ['company', '=', selectedCompany],
        ],
        orderBy: 'is_default desc, modified desc',
        pageLength: 50,
      });

      const rows = res.rows ?? [];
      const glNames = Array.from(
        new Set(rows.map((r) => r.account).filter((a): a is string => Boolean(a)))
      );

      let currencyByAccount = new Map<string, string>();
      if (glNames.length > 0) {
        const glRes = await client
          .getList<{ name: string; account_currency?: string }>({
            doctype: 'Account',
            fields: ['name', 'account_currency'],
            filters: [['name', 'in', glNames]],
            pageLength: glNames.length,
          })
          .catch(() => ({ rows: [] as { name: string; account_currency?: string }[] }));
        currencyByAccount = new Map(
          glRes.rows
            .filter((a) => Boolean(a.account_currency))
            .map((a) => [a.name, a.account_currency as string])
        );
      }

      const enriched: BankAccountItem[] = rows.map((row) => ({
        ...row,
        account_currency: row.account ? currencyByAccount.get(row.account) : undefined,
      }));

      setBankAccounts(enriched);
      setSelectedBankName((prev) => {
        if (prev && enriched.some((a) => a.name === prev)) return prev;
        if (initialBankAccount && enriched.some((a) => a.name === initialBankAccount)) {
          return initialBankAccount;
        }
        const preferred = enriched.find((a) => a.is_default === 1) ?? enriched[0];
        return preferred?.name ?? '';
      });
    } catch (err) {
      toast({
        title: 'Unable to load bank accounts',
        description: getErrorMessage(err),
        variant: 'destructive',
      });
      setBankAccounts([]);
      setSelectedBankName('');
    } finally {
      setAccountsLoading(false);
    }
  }, [selectedCompany, initialBankAccount, toast]);

  useEffect(() => {
    void loadBankAccounts();
  }, [loadBankAccounts, refreshTick]);

  // 3. Load balances + transactions for selected bank account and date range
  const loadAccountData = useCallback(async () => {
    if (!selectedBank || !selectedCompany) {
      setOpeningBalance(null);
      setClosingBalance(null);
      setStatementBalance(null);
      setStatementBalanceDate(null);
      setAllTransactions([]);
      return;
    }

    setBalancesLoading(true);
    setTransactionsLoading(true);
    setTransactionsError(null);

    const client = getFrappeClient();
    const openingTillDate = shiftIsoDays(fromDate, -1);

    const [openRes, closeRes, stmtRes, txRes] = await Promise.allSettled([
      client.call<number>(`${RECONCILIATION_TOOL_PREFIX}.get_account_balance`, {
        bank_account: selectedBank.name,
        till_date: openingTillDate,
        company: selectedCompany,
      }),
      client.call<number>(`${RECONCILIATION_TOOL_PREFIX}.get_account_balance`, {
        bank_account: selectedBank.name,
        till_date: toDate,
        company: selectedCompany,
      }),
      client.getList<{ balance?: number; date?: string }>({
        doctype: 'Bank Account Balance',
        fields: ['balance', 'date'],
        filters: [
          ['bank_account', '=', selectedBank.name],
          ['date', '<=', toDate],
        ],
        orderBy: 'date desc',
        pageLength: 1,
      }),
      client.call<BankTransactionItem[]>(`${RECONCILIATION_TOOL_PREFIX}.get_bank_transactions`, {
        bank_account: selectedBank.name,
        from_date: fromDate,
        to_date: toDate,
        all_transactions: true,
      }),
    ]);

    setOpeningBalance(openRes.status === 'fulfilled' ? Number(openRes.value ?? 0) : null);
    setClosingBalance(closeRes.status === 'fulfilled' ? Number(closeRes.value ?? 0) : null);

    if (stmtRes.status === 'fulfilled' && stmtRes.value.rows.length > 0) {
      const latest = stmtRes.value.rows[0];
      setStatementBalance(Number(latest.balance ?? 0));
      setStatementBalanceDate(latest.date ?? null);
    } else {
      setStatementBalance(null);
      setStatementBalanceDate(null);
    }
    setBalancesLoading(false);

    if (txRes.status === 'fulfilled') {
      const txs = Array.isArray(txRes.value) ? txRes.value : [];
      setAllTransactions(txs);
    } else {
      setTransactionsError(getErrorMessage(txRes.reason));
      setAllTransactions([]);
    }
    setTransactionsLoading(false);
  }, [selectedBank, selectedCompany, fromDate, toDate]);

  useEffect(() => {
    void loadAccountData();
  }, [loadAccountData, refreshTick]);

  // Derived transaction collections
  const unreconciledTransactions = useMemo(
    () => allTransactions.filter((t) => Number(t.unallocated_amount ?? 0) > 0),
    [allTransactions]
  );

  const filteredUnreconciled = useMemo(() => {
    const q = matchSearch.trim().toLowerCase();
    return unreconciledTransactions.filter((tx) => {
      if (matchTypeFilter === 'deposits' && Number(tx.deposit ?? 0) <= 0) return false;
      if (matchTypeFilter === 'withdrawals' && Number(tx.withdrawal ?? 0) <= 0) return false;
      if (!q) return true;
      const haystack = [
        tx.name,
        tx.description,
        tx.reference_number,
        tx.party,
        tx.transaction_type,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [unreconciledTransactions, matchSearch, matchTypeFilter]);

  // Keep selected transaction valid when list changes
  useEffect(() => {
    if (filteredUnreconciled.length === 0) {
      setSelectedTxName('');
      return;
    }
    setSelectedTxName((prev) =>
      prev && filteredUnreconciled.some((tx) => tx.name === prev)
        ? prev
        : filteredUnreconciled[0].name
    );
  }, [filteredUnreconciled]);

  const selectedTx = useMemo(
    () => filteredUnreconciled.find((tx) => tx.name === selectedTxName) ?? null,
    [filteredUnreconciled, selectedTxName]
  );

  // Sync inline edit fields when selected transaction changes
  useEffect(() => {
    setEditingTxMeta(false);
    setEditRefNumber(selectedTx?.reference_number ?? '');
    setEditPartyType(selectedTx?.party_type ?? '');
    setEditParty(selectedTx?.party ?? '');
    setSelectedVoucherKeys(new Set());
  }, [selectedTx?.name, selectedTx?.reference_number, selectedTx?.party_type, selectedTx?.party]);

  // 4. Load matching vouchers for selected transaction
  const voucherFetchIdRef = useRef(0);
  const loadMatchingVouchers = useCallback(async () => {
    if (!selectedTx) {
      setVouchers([]);
      setVouchersError(null);
      return;
    }
    const fetchId = ++voucherFetchIdRef.current;
    setVouchersLoading(true);
    setVouchersError(null);
    try {
      const client = getFrappeClient();
      const docTypes = exactMatchOnly ? [...docTypeFilters, 'exact_match'] : [...docTypeFilters];
      const list = await client.call<LinkedPaymentVoucher[]>(
        `${RECONCILIATION_TOOL_PREFIX}.get_linked_payments`,
        {
          bank_transaction_name: selectedTx.name,
          document_types: docTypes.length > 0 ? docTypes : ['payment_entry', 'journal_entry'],
          from_date: fromDate,
          to_date: toDate,
          filter_by_reference_date: 0,
        }
      );
      if (fetchId !== voucherFetchIdRef.current) return;
      setVouchers(Array.isArray(list) ? list : []);
    } catch (err) {
      if (fetchId !== voucherFetchIdRef.current) return;
      setVouchersError(getErrorMessage(err));
      setVouchers([]);
    } finally {
      if (fetchId === voucherFetchIdRef.current) {
        setVouchersLoading(false);
      }
    }
  }, [selectedTx, docTypeFilters, exactMatchOnly, fromDate, toDate]);

  useEffect(() => {
    void loadMatchingVouchers();
  }, [loadMatchingVouchers, refreshTick]);

  // Filtered all-transactions table
  const filteredAllTransactions = useMemo(() => {
    const q = txTableSearch.trim().toLowerCase();
    return allTransactions.filter((tx) => {
      if (txStatusFilter !== 'all') {
        const statusNorm = (tx.status ?? '').trim().toLowerCase();
        if (statusNorm !== txStatusFilter) return false;
      }
      if (!q) return true;
      const haystack = [tx.name, tx.description, tx.reference_number, tx.party, tx.status]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [allTransactions, txTableSearch, txStatusFilter]);

  // Progress & difference metrics
  const totalTxCount = allTransactions.length;
  const unreconciledCount = unreconciledTransactions.length;
  const reconciledCount = Math.max(0, totalTxCount - unreconciledCount);
  const reconcilePercent =
    totalTxCount > 0 ? Math.round((reconciledCount / totalTxCount) * 100) : 100;
  const totalUnallocated = useMemo(
    () => unreconciledTransactions.reduce((sum, tx) => sum + Number(tx.unallocated_amount ?? 0), 0),
    [unreconciledTransactions]
  );

  const statementDiff =
    statementBalance !== null && closingBalance !== null
      ? Number((statementBalance - closingBalance).toFixed(2))
      : null;

  // Actions
  const handleRefreshAll = () => {
    setRefreshTick((n) => n + 1);
  };

  const toggleDocTypeFilter = (id: string) => {
    setDocTypeFilters((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleVoucherSelected = (voucher: LinkedPaymentVoucher) => {
    const key = voucherKey(voucher);
    setSelectedVoucherKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const reconcileVoucherList = async (items: LinkedPaymentVoucher[]) => {
    if (!selectedTx || items.length === 0) return;
    setReconciling(true);
    try {
      const client = getFrappeClient();
      const payload = items.map((v) => ({
        payment_doctype: v.doctype,
        payment_name: v.name,
        amount: v.paid_amount,
      }));
      await client.call(`${RECONCILIATION_TOOL_PREFIX}.reconcile_vouchers`, {
        bank_transaction_name: selectedTx.name,
        vouchers: JSON.stringify(payload),
      });
      toast({
        title: 'Transaction reconciled',
        description: `Matched ${items.length} voucher${items.length === 1 ? '' : 's'} with ${selectedTx.name}.`,
      });
      setSelectedVoucherKeys(new Set());
      setRefreshTick((n) => n + 1);
    } catch (err) {
      toast({
        title: 'Reconciliation failed',
        description: getErrorMessage(err),
        variant: 'destructive',
      });
    } finally {
      setReconciling(false);
    }
  };

  const handleReconcileSelected = () => {
    const picked = vouchers.filter((v) => selectedVoucherKeys.has(voucherKey(v)));
    void reconcileVoucherList(picked);
  };

  const handleAutoReconcile = async () => {
    if (!selectedBank) return;
    setAutoReconciling(true);
    try {
      const client = getFrappeClient();
      await client.call(`${RECONCILIATION_TOOL_PREFIX}.auto_reconcile_vouchers`, {
        bank_account: selectedBank.name,
        from_date: fromDate,
        to_date: toDate,
      });
      toast({
        title: 'Auto reconciliation completed',
        description: `Checked unreconciled transactions for ${selectedBank.account_name || selectedBank.name}.`,
      });
      setRefreshTick((n) => n + 1);
    } catch (err) {
      toast({
        title: 'Auto reconciliation failed',
        description: getErrorMessage(err),
        variant: 'destructive',
      });
    } finally {
      setAutoReconciling(false);
    }
  };

  const handleSaveTxMeta = async () => {
    if (!selectedTx) return;
    setSavingTxMeta(true);
    try {
      const client = getFrappeClient();
      await client.call(`${RECONCILIATION_TOOL_PREFIX}.update_bank_transaction`, {
        bank_transaction_name: selectedTx.name,
        reference_number: editRefNumber.trim(),
        party_type: editPartyType || null,
        party: editParty.trim() || null,
      });
      toast({
        title: 'Bank transaction updated',
        description: `Saved details for ${selectedTx.name}.`,
      });
      setEditingTxMeta(false);
      setRefreshTick((n) => n + 1);
    } catch (err) {
      toast({
        title: 'Could not update transaction',
        description: getErrorMessage(err),
        variant: 'destructive',
      });
    } finally {
      setSavingTxMeta(false);
    }
  };

  const handleUnreconcile = async (txName: string) => {
    setUnreconcilingName(txName);
    try {
      const client = getFrappeClient();
      await client.call(
        'erpnext.accounts.doctype.bank_transaction.bank_transaction.unreconcile_transaction',
        { transaction_name: txName }
      );
      toast({
        title: 'Transaction unreconciled',
        description: `${txName} is back in the unreconciled queue.`,
      });
      setRefreshTick((n) => n + 1);
    } catch (err) {
      toast({
        title: 'Could not unreconcile transaction',
        description: getErrorMessage(err),
        variant: 'destructive',
      });
    } finally {
      setUnreconcilingName(null);
    }
  };

  const handleSaveStatementBalance = async () => {
    if (!selectedBank) return;
    const numeric = Number(statementInput);
    if (!Number.isFinite(numeric)) {
      toast({
        title: 'Invalid amount',
        description: 'Enter a valid numeric closing balance from your bank statement.',
        variant: 'destructive',
      });
      return;
    }
    setSavingStatementBalance(true);
    try {
      const client = getFrappeClient();
      await client.call(
        'erpnext.accounts.doctype.bank_account.bank_account.set_closing_balance_as_per_statement',
        {
          bank_account: selectedBank.name,
          date: toDate,
          balance: numeric,
        }
      );
      toast({
        title: 'Statement balance saved',
        description: `Recorded statement balance as of ${formatDate(toDate)}.`,
      });
      setStatementDialogOpen(false);
      setRefreshTick((n) => n + 1);
    } catch (err) {
      toast({
        title: 'Could not save statement balance',
        description: getErrorMessage(err),
        variant: 'destructive',
      });
    } finally {
      setSavingStatementBalance(false);
    }
  };

  const openPaymentEntryDialog = () => {
    if (!selectedTx) return;
    const isDeposit = Number(selectedTx.deposit ?? 0) > 0;
    setPePartyType(selectedTx.party_type || (isDeposit ? 'Customer' : 'Supplier'));
    setPeParty(selectedTx.party || '');
    setPeRefNumber(selectedTx.reference_number || selectedTx.description || '');
    setPeModeOfPayment('');
    setPeDialogOpen(true);
  };

  const handleCreatePaymentEntry = async () => {
    if (!selectedTx || !selectedBank) return;
    if (!pePartyType || !peParty.trim()) {
      toast({
        title: 'Party required',
        description: 'Select both Party Type and Party to record a Payment Entry.',
        variant: 'destructive',
      });
      return;
    }
    setCreatingPe(true);
    try {
      const client = getFrappeClient();
      await client.call(`${RECONCILIATION_TOOL_PREFIX}.create_payment_entry_bts`, {
        bank_transaction_name: selectedTx.name,
        reference_number: peRefNumber.trim() || selectedTx.name,
        reference_date: selectedTx.date || toDate,
        posting_date: selectedTx.date || toDate,
        party_type: pePartyType,
        party: peParty.trim(),
        mode_of_payment: peModeOfPayment.trim() || undefined,
        company_bank_account: selectedBank.name,
      });
      toast({
        title: 'Payment Entry created & reconciled',
        description: `Created Payment Entry for ${peParty} and reconciled ${selectedTx.name}.`,
      });
      setPeDialogOpen(false);
      setRefreshTick((n) => n + 1);
    } catch (err) {
      toast({
        title: 'Could not create Payment Entry',
        description: getErrorMessage(err),
        variant: 'destructive',
      });
    } finally {
      setCreatingPe(false);
    }
  };

  const openJournalEntryDialog = () => {
    if (!selectedTx) return;
    setJeEntryType('Bank Entry');
    setJeSecondAccount('');
    setJeRefNumber(selectedTx.reference_number || selectedTx.description || '');
    setJeDialogOpen(true);
  };

  const handleCreateJournalEntry = async () => {
    if (!selectedTx) return;
    if (!jeSecondAccount.trim()) {
      toast({
        title: 'Contra account required',
        description: 'Select an expense, income, or contra GL Account for the Journal Entry.',
        variant: 'destructive',
      });
      return;
    }
    setCreatingJe(true);
    try {
      const client = getFrappeClient();
      await client.call(`${RECONCILIATION_TOOL_PREFIX}.create_journal_entry_bts`, {
        bank_transaction_name: selectedTx.name,
        reference_number: jeRefNumber.trim() || selectedTx.name,
        reference_date: selectedTx.date || toDate,
        posting_date: selectedTx.date || toDate,
        entry_type: jeEntryType,
        second_account: jeSecondAccount.trim(),
      });
      toast({
        title: 'Journal Entry created & reconciled',
        description: `Posted ${jeEntryType} against ${jeSecondAccount} and reconciled ${selectedTx.name}.`,
      });
      setJeDialogOpen(false);
      setRefreshTick((n) => n + 1);
    } catch (err) {
      toast({
        title: 'Could not create Journal Entry',
        description: getErrorMessage(err),
        variant: 'destructive',
      });
    } finally {
      setCreatingJe(false);
    }
  };

  const partyLinkField: DocField = useMemo(
    () => ({
      fieldname: 'party',
      label: pePartyType || 'Party',
      fieldtype: 'Link',
      options: pePartyType || 'Customer',
    }),
    [pePartyType]
  );

  const editPartyLinkField: DocField = useMemo(
    () => ({
      fieldname: 'edit_party',
      label: editPartyType || 'Party',
      fieldtype: 'Link',
      options: editPartyType || 'Customer',
    }),
    [editPartyType]
  );

  const modeOfPaymentField: DocField = useMemo(
    () => ({
      fieldname: 'mode_of_payment',
      label: 'Mode of Payment',
      fieldtype: 'Link',
      options: 'Mode of Payment',
    }),
    []
  );

  const secondAccountField: DocField = useMemo(
    () => ({
      fieldname: 'second_account',
      label: 'Account',
      fieldtype: 'Link',
      options: 'Account',
    }),
    []
  );

  const reconciliationReportFilters = useMemo(
    () => ({
      company: selectedCompany,
      account: selectedBank?.account ?? '',
      report_date: toDate,
      include_pos_transactions: 1,
    }),
    [selectedCompany, selectedBank?.account, toDate]
  );

  const clearanceReportFilters = useMemo(
    () => ({
      company: selectedCompany,
      account: selectedBank?.account ?? '',
      from_date: fromDate,
      to_date: toDate,
    }),
    [selectedCompany, selectedBank?.account, fromDate, toDate]
  );

  const incorrectlyClearedFilters = useMemo(
    () => ({
      company: selectedCompany,
      account: selectedBank?.account ?? '',
    }),
    [selectedCompany, selectedBank?.account]
  );

  return (
    <div className="flex w-full flex-col gap-6 p-4 md:p-6">
      {/* Header & global controls */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-border bg-primary/10 text-primary">
            <Landmark className="size-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight text-foreground">Banking</h1>
              {selectedBank?.account_currency && (
                <Badge variant="secondary" className="text-xs font-medium">
                  {selectedBank.account_currency}
                </Badge>
              )}
            </div>
            <p className="text-sm text-muted-foreground">
              Reconcile bank statements, match vouchers, and inspect bank clearance reports.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {companies.length > 0 && (
            <Select value={selectedCompany} onValueChange={setSelectedCompany}>
              <SelectTrigger
                aria-label="Company"
                className="h-9 w-full min-w-44 bg-background sm:w-48"
              >
                <Building2 className="mr-1.5 size-4 shrink-0 text-muted-foreground" />
                <SelectValue placeholder="Select company" />
              </SelectTrigger>
              <SelectContent>
                {companies.map((c) => (
                  <SelectItem key={c.name} value={c.name}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          <div className="w-full sm:w-64">
            <DateRangePicker
              aria-label="Reconciliation date range"
              value={[fromDate, toDate]}
              onChange={(range) => {
                if (range?.[0] && range?.[1]) {
                  setDateRange([range[0], range[1]]);
                }
              }}
            />
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9"
            disabled={!selectedBank || autoReconciling || unreconciledCount === 0}
            onClick={() => void handleAutoReconcile()}
          >
            {autoReconciling ? (
              <Loader2 className="mr-1.5 size-4 animate-spin" />
            ) : (
              <Sparkles className="mr-1.5 size-4" />
            )}
            Auto Reconcile
          </Button>

          <Button type="button" variant="outline" size="sm" className="h-9" asChild>
            <Link to="/doctype/Bank%20Statement%20Import/new">
              <Upload className="mr-1.5 size-4" />
              Import Statement
            </Link>
          </Button>

          <Button type="button" size="sm" className="h-9" asChild>
            <Link to="/doctype/Bank%20Transaction/new">
              <Plus className="mr-1.5 size-4" />
              New Transaction
            </Link>
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-9"
            aria-label="Refresh banking data"
            title="Refresh banking data"
            onClick={handleRefreshAll}
          >
            <RefreshCw
              className={cn(
                'size-4',
                (accountsLoading || balancesLoading || transactionsLoading) && 'animate-spin'
              )}
            />
          </Button>
        </div>
      </div>

      {bootstrapError && (
        <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{bootstrapError}</span>
        </div>
      )}

      {/* Bank Account Picker */}
      {bootstrapping || accountsLoading ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
        </div>
      ) : bankAccounts.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <div className="mb-3 flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <Landmark className="size-6" />
            </div>
            <h2 className="text-base font-semibold text-foreground">
              No company bank accounts configured
            </h2>
            <p className="mt-1 max-w-md text-sm text-muted-foreground">
              Create a company Bank Account linked to a Bank GL Account for{' '}
              <span className="font-medium text-foreground">
                {selectedCompany || 'your company'}
              </span>{' '}
              to start reconciling bank transactions.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button asChild>
                <Link to="/doctype/Bank%20Account/new">
                  <Plus className="mr-1.5 size-4" />
                  Create Bank Account
                </Link>
              </Button>
              <Button variant="outline" asChild>
                <Link to="/doctype/Bank">Manage Banks</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {bankAccounts.map((acc) => {
              const isSelected = acc.name === selectedBank?.name;
              const Icon = acc.is_credit_card ? CreditCard : Landmark;
              return (
                <button
                  key={acc.name}
                  type="button"
                  onClick={() => setSelectedBankName(acc.name)}
                  aria-pressed={isSelected}
                  className={cn(
                    'flex flex-col items-start gap-2 rounded-xl border p-4 text-left transition-colors',
                    isSelected
                      ? 'border-primary bg-primary/5 ring-1 ring-primary'
                      : 'border-border bg-card hover:border-primary/40 hover:bg-muted/40'
                  )}
                >
                  <div className="flex w-full items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={cn(
                          'flex size-8 shrink-0 items-center justify-center rounded-md border',
                          isSelected
                            ? 'border-primary/30 bg-primary/10 text-primary'
                            : 'border-border bg-muted text-muted-foreground'
                        )}
                      >
                        <Icon className="size-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-foreground">
                          {acc.account_name || acc.name}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {acc.bank || 'Bank Account'}
                          {acc.bank_account_no ? ` · ${maskAccountNo(acc.bank_account_no)}` : ''}
                        </p>
                      </div>
                    </div>
                    {acc.is_default === 1 && (
                      <Badge variant="secondary" className="shrink-0 text-[10px]">
                        Default
                      </Badge>
                    )}
                  </div>
                  <div className="flex w-full items-center justify-between text-xs text-muted-foreground">
                    <span className="truncate">{acc.account || 'No GL account'}</span>
                    {acc.account_currency && (
                      <span className="ml-2 shrink-0 font-mono text-[11px]">
                        {acc.account_currency}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}

            <Link
              to="/doctype/Bank%20Account/new"
              className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-border bg-card/50 p-4 text-sm text-muted-foreground transition-colors hover:border-primary/50 hover:bg-muted/40 hover:text-foreground"
            >
              <Plus className="size-5" />
              <span className="font-medium">Add Bank Account</span>
            </Link>
          </div>

          {/* KPI Balance Strip */}
          {selectedBank && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
              <Card>
                <CardContent className="p-4">
                  <p className="text-xs font-medium text-muted-foreground">Opening Balance</p>
                  {balancesLoading ? (
                    <Skeleton className="mt-2 h-6 w-32" />
                  ) : (
                    <p className="mt-1 text-lg font-semibold tabular-nums text-foreground">
                      {formatMoney(openingBalance, activeCurrency)}
                    </p>
                  )}
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    As of {formatDate(shiftIsoDays(fromDate, -1))}
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="p-4">
                  <p className="text-xs font-medium text-muted-foreground">
                    Closing Balance (System)
                  </p>
                  {balancesLoading ? (
                    <Skeleton className="mt-2 h-6 w-32" />
                  ) : (
                    <p className="mt-1 text-lg font-semibold tabular-nums text-foreground">
                      {formatMoney(closingBalance, activeCurrency)}
                    </p>
                  )}
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    GL balance cleared as of {formatDate(toDate)}
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="p-4">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-medium text-muted-foreground">
                      Closing Balance (Statement)
                    </p>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-6 text-muted-foreground hover:text-foreground"
                      aria-label="Edit statement closing balance"
                      title="Set closing balance from bank statement"
                      onClick={() => {
                        setStatementInput(
                          statementBalance !== null
                            ? String(statementBalance)
                            : closingBalance !== null
                              ? String(closingBalance)
                              : ''
                        );
                        setStatementDialogOpen(true);
                      }}
                    >
                      <Pencil className="size-3.5" />
                    </Button>
                  </div>
                  {balancesLoading ? (
                    <Skeleton className="mt-2 h-6 w-32" />
                  ) : (
                    <p className="mt-1 text-lg font-semibold tabular-nums text-foreground">
                      {statementBalance !== null
                        ? formatMoney(statementBalance, activeCurrency)
                        : 'Not set'}
                    </p>
                  )}
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {statementBalanceDate
                      ? `Updated ${formatDate(statementBalanceDate)}`
                      : 'Click edit to enter statement balance'}
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="p-4">
                  <p className="text-xs font-medium text-muted-foreground">Difference</p>
                  {balancesLoading ? (
                    <Skeleton className="mt-2 h-6 w-32" />
                  ) : (
                    <p
                      className={cn(
                        'mt-1 text-lg font-semibold tabular-nums',
                        statementDiff === null
                          ? 'text-muted-foreground'
                          : statementDiff === 0
                            ? 'text-success'
                            : 'text-destructive'
                      )}
                    >
                      {statementDiff !== null
                        ? formatMoney(statementDiff, activeCurrency)
                        : '—'}
                    </p>
                  )}
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {statementDiff === 0
                      ? 'Statement matches system'
                      : statementDiff !== null
                        ? 'Statement minus system balance'
                        : 'Set statement balance to compare'}
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="p-4">
                  <div className="flex items-center justify-between text-xs font-medium">
                    <span className="text-muted-foreground">Reconcile Progress</span>
                    <span className="tabular-nums text-foreground">{reconcilePercent}%</span>
                  </div>
                  <Progress value={reconcilePercent} className="mt-2.5 h-2" />
                  <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>
                      {reconciledCount} / {totalTxCount} reconciled
                    </span>
                    {unreconciledCount > 0 && (
                      <span className="font-medium text-warning">
                        {formatMoney(totalUnallocated, activeCurrency)} left
                      </span>
                    )}
                  </div>
                </CardContent>
              </Card>
            </div>
          )}

          {/* Main Workspace Tabs */}
          {selectedBank && (
            <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
              <TabsList className="flex h-auto w-full flex-nowrap justify-start gap-1 overflow-x-auto p-1">
                <TabsTrigger value="match" className="shrink-0 gap-1.5 px-2.5 text-xs sm:text-sm">
                  <Shuffle className="size-3.5" />
                  <span>Match &amp; Reconcile</span>
                  {unreconciledCount > 0 && (
                    <Badge variant="secondary" className="ml-0.5 h-5 px-1.5 text-[11px]">
                      {unreconciledCount}
                    </Badge>
                  )}
                </TabsTrigger>
                <TabsTrigger
                  value="transactions"
                  className="shrink-0 gap-1.5 px-2.5 text-xs sm:text-sm"
                >
                  <List className="size-3.5" />
                  <span>Transactions</span>
                  <Badge variant="secondary" className="ml-0.5 h-5 px-1.5 text-[11px]">
                    {totalTxCount}
                  </Badge>
                </TabsTrigger>
                <TabsTrigger
                  value="statement"
                  className="shrink-0 gap-1.5 px-2.5 text-xs sm:text-sm"
                >
                  <ScrollText className="size-3.5" />
                  <span>Reconciliation Statement</span>
                </TabsTrigger>
                <TabsTrigger
                  value="clearance"
                  className="shrink-0 gap-1.5 px-2.5 text-xs sm:text-sm"
                >
                  <CheckCircle2 className="size-3.5" />
                  <span>Clearance Summary</span>
                </TabsTrigger>
                <TabsTrigger
                  value="incorrect"
                  className="shrink-0 gap-1.5 px-2.5 text-xs sm:text-sm"
                >
                  <AlertTriangle className="size-3.5" />
                  <span>Incorrectly Cleared</span>
                </TabsTrigger>
              </TabsList>

              {/* Tab 1: Match and Reconcile */}
              <TabsContent value="match" className="mt-0 space-y-4">
                {transactionsError && (
                  <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
                    <AlertCircle className="mt-0.5 size-4 shrink-0" />
                    <span>{transactionsError}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                  {/* Left pane: Unreconciled Bank Transactions */}
                  <Card className="lg:col-span-5">
                    <CardHeader className="space-y-3 pb-3">
                      <div className="flex items-center justify-between gap-2">
                        <CardTitle className="text-base">Unreconciled Transactions</CardTitle>
                        <Badge variant="outline" className="tabular-nums">
                          {filteredUnreconciled.length}
                        </Badge>
                      </div>
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <div className="relative flex-1">
                          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
                          <Input
                            value={matchSearch}
                            onChange={(e) => setMatchSearch(e.target.value)}
                            placeholder="Search description, ref, party..."
                            className="h-9 pl-8"
                            aria-label="Search unreconciled transactions"
                          />
                        </div>
                        <Select
                          value={matchTypeFilter}
                          onValueChange={(v) =>
                            setMatchTypeFilter(v as 'all' | 'deposits' | 'withdrawals')
                          }
                        >
                          <SelectTrigger
                            aria-label="Filter transaction direction"
                            className="h-9 w-full sm:w-36"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="all">All Types</SelectItem>
                            <SelectItem value="deposits">Deposits</SelectItem>
                            <SelectItem value="withdrawals">Withdrawals</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </CardHeader>
                    <CardContent className="pt-0">
                      {transactionsLoading ? (
                        <div className="space-y-2">
                          <Skeleton className="h-16 w-full rounded-lg" />
                          <Skeleton className="h-16 w-full rounded-lg" />
                          <Skeleton className="h-16 w-full rounded-lg" />
                        </div>
                      ) : filteredUnreconciled.length === 0 ? (
                        <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border py-12 text-center">
                          <CheckCircle2 className="mb-2 size-8 text-success" />
                          <p className="text-sm font-medium text-foreground">
                            {unreconciledCount === 0
                              ? 'All transactions reconciled'
                              : 'No transactions match your filter'}
                          </p>
                          <p className="mt-1 max-w-xs text-xs text-muted-foreground">
                            {unreconciledCount === 0
                              ? 'Import a bank statement or create a Bank Transaction to reconcile new entries.'
                              : 'Clear your search or change the date range to view other transactions.'}
                          </p>
                        </div>
                      ) : (
                        <div className="max-h-[560px] space-y-2 overflow-y-auto pr-1">
                          {filteredUnreconciled.map((tx) => {
                            const isDeposit = Number(tx.deposit ?? 0) > 0;
                            const txAmount = isDeposit
                              ? Number(tx.deposit ?? 0)
                              : Number(tx.withdrawal ?? 0);
                            const isSelected = tx.name === selectedTx?.name;
                            return (
                              <button
                                key={tx.name}
                                type="button"
                                onClick={() => setSelectedTxName(tx.name)}
                                className={cn(
                                  'w-full rounded-lg border p-3 text-left transition-colors',
                                  isSelected
                                    ? 'border-primary bg-primary/5 ring-1 ring-primary'
                                    : 'border-border bg-card hover:border-primary/40 hover:bg-muted/40'
                                )}
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="flex min-w-0 items-center gap-2">
                                    <span
                                      className={cn(
                                        'flex size-6 shrink-0 items-center justify-center rounded-full',
                                        isDeposit
                                          ? 'bg-success/10 text-success'
                                          : 'bg-destructive/10 text-destructive'
                                      )}
                                    >
                                      {isDeposit ? (
                                        <ArrowDownLeft className="size-3.5" />
                                      ) : (
                                        <ArrowUpRight className="size-3.5" />
                                      )}
                                    </span>
                                    <p className="truncate text-sm font-medium text-foreground">
                                      {tx.description || tx.reference_number || tx.name}
                                    </p>
                                  </div>
                                  <span
                                    className={cn(
                                      'shrink-0 text-sm font-semibold tabular-nums',
                                      isDeposit ? 'text-success' : 'text-destructive'
                                    )}
                                  >
                                    {isDeposit ? '+' : '-'}
                                    {formatMoney(txAmount, tx.currency || activeCurrency)}
                                  </span>
                                </div>
                                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground">
                                  <span>
                                    {formatDate(tx.date)}
                                    {tx.reference_number ? ` · Ref: ${tx.reference_number}` : ''}
                                  </span>
                                  <span className="font-medium text-foreground/80">
                                    Unallocated:{' '}
                                    {formatMoney(
                                      tx.unallocated_amount,
                                      tx.currency || activeCurrency
                                    )}
                                  </span>
                                </div>
                                {tx.party && (
                                  <p className="mt-1 truncate text-xs text-muted-foreground">
                                    {tx.party_type ? `${tx.party_type}: ` : ''}
                                    {tx.party}
                                  </p>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </CardContent>
                  </Card>

                  {/* Right pane: Match Vouchers or Create New Voucher */}
                  <Card className="lg:col-span-7">
                    {!selectedTx ? (
                      <CardContent className="flex min-h-[380px] flex-col items-center justify-center text-center">
                        <Shuffle className="mb-3 size-8 text-muted-foreground/60" />
                        <p className="text-sm font-medium text-foreground">
                          Select a bank transaction to match
                        </p>
                        <p className="mt-1 max-w-sm text-xs text-muted-foreground">
                          Pick an unreconciled bank transaction on the left to view suggested
                          ERPNext vouchers or record a new Payment or Journal Entry.
                        </p>
                      </CardContent>
                    ) : (
                      <>
                        <CardHeader className="space-y-3 pb-3">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <CardTitle className="text-base">
                                  {selectedTx.description || selectedTx.name}
                                </CardTitle>
                                <StatusBadge tone={statusToneForTransaction(selectedTx.status)}>
                                  {selectedTx.status || 'Unreconciled'}
                                </StatusBadge>
                              </div>
                              <CardDescription className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                                <Link
                                  to={`/doctype/Bank%20Transaction/${encodeURIComponent(selectedTx.name)}`}
                                  className="inline-flex items-center gap-1 text-primary hover:underline"
                                >
                                  {selectedTx.name}
                                  <ExternalLink className="size-3" />
                                </Link>
                                <span>Date: {formatDate(selectedTx.date)}</span>
                                <span>
                                  Unallocated:{' '}
                                  <strong className="text-foreground">
                                    {formatMoney(
                                      selectedTx.unallocated_amount,
                                      selectedTx.currency || activeCurrency
                                    )}
                                  </strong>
                                </span>
                              </CardDescription>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => setEditingTxMeta((v) => !v)}
                              >
                                <Pencil className="mr-1.5 size-3.5" />
                                {editingTxMeta ? 'Cancel Edit' : 'Edit Details'}
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={openPaymentEntryDialog}
                              >
                                <Plus className="mr-1.5 size-3.5" />
                                Payment Entry
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={openJournalEntryDialog}
                              >
                                <Plus className="mr-1.5 size-3.5" />
                                Journal Entry
                              </Button>
                            </div>
                          </div>

                          {/* Inline editable Reference / Party block */}
                          {editingTxMeta && (
                            <div className="grid grid-cols-1 gap-3 rounded-lg border border-border bg-muted/30 p-3 sm:grid-cols-3">
                              <div className="space-y-1">
                                <Label htmlFor="tx-edit-ref" className="text-xs">
                                  Reference Number
                                </Label>
                                <Input
                                  id="tx-edit-ref"
                                  value={editRefNumber}
                                  onChange={(e) => setEditRefNumber(e.target.value)}
                                  className="h-8 bg-background"
                                  placeholder="UTR / Cheque / Ref #"
                                />
                              </div>
                              <div className="space-y-1">
                                <Label className="text-xs">Party Type</Label>
                                <Select
                                  value={editPartyType || '__none__'}
                                  onValueChange={(val) => {
                                    setEditPartyType(val === '__none__' ? '' : val);
                                    setEditParty('');
                                  }}
                                >
                                  <SelectTrigger className="h-8 bg-background">
                                    <SelectValue placeholder="None" />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="__none__">None</SelectItem>
                                    {PARTY_TYPES.map((pt) => (
                                      <SelectItem key={pt} value={pt}>
                                        {pt}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </div>
                              <div className="space-y-1">
                                <Label className="text-xs">Party</Label>
                                {editPartyType ? (
                                  <LinkField
                                    field={editPartyLinkField}
                                    value={editParty}
                                    onChange={setEditParty}
                                    compact
                                    hideOpenLink
                                    placeholder={`Select ${editPartyType}...`}
                                  />
                                ) : (
                                  <Input
                                    value={editParty}
                                    onChange={(e) => setEditParty(e.target.value)}
                                    disabled
                                    className="h-8 bg-background"
                                    placeholder="Choose party type first"
                                  />
                                )}
                              </div>
                              <div className="flex justify-end gap-2 sm:col-span-3">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setEditingTxMeta(false)}
                                >
                                  Cancel
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  disabled={savingTxMeta}
                                  onClick={() => void handleSaveTxMeta()}
                                >
                                  {savingTxMeta && (
                                    <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                                  )}
                                  Save Details
                                </Button>
                              </div>
                            </div>
                          )}

                          {/* Voucher Type filter pills */}
                          <div className="flex flex-wrap items-center gap-3 pt-1">
                            <span className="text-xs font-medium text-muted-foreground">
                              Match against:
                            </span>
                            {MATCH_DOCUMENT_TYPES.map((dt) => {
                              const checked = docTypeFilters.includes(dt.id);
                              return (
                                <label
                                  key={dt.id}
                                  className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-foreground"
                                >
                                  <Checkbox
                                    checked={checked}
                                    onCheckedChange={() => toggleDocTypeFilter(dt.id)}
                                  />
                                  <span>{dt.label}</span>
                                </label>
                              );
                            })}
                            <Separator orientation="vertical" className="hidden h-4 sm:block" />
                            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-foreground">
                              <Checkbox
                                checked={exactMatchOnly}
                                onCheckedChange={(checked) => setExactMatchOnly(Boolean(checked))}
                              />
                              <span>Exact amount only</span>
                            </label>
                          </div>
                        </CardHeader>

                        <CardContent className="space-y-3 pt-0">
                          {vouchersError && (
                            <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
                              <AlertCircle className="mt-0.5 size-4 shrink-0" />
                              <span>{vouchersError}</span>
                            </div>
                          )}

                          {vouchersLoading ? (
                            <div className="space-y-2">
                              <Skeleton className="h-11 w-full" />
                              <Skeleton className="h-11 w-full" />
                              <Skeleton className="h-11 w-full" />
                            </div>
                          ) : vouchers.length === 0 ? (
                            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border py-10 text-center">
                              <p className="text-sm font-medium text-foreground">
                                No matching vouchers found
                              </p>
                              <p className="mt-1 max-w-md text-xs text-muted-foreground">
                                Try expanding the date range, turning off exact-amount matching, or
                                record a new voucher directly from this bank transaction.
                              </p>
                              <div className="mt-4 flex flex-wrap justify-center gap-2">
                                <Button size="sm" onClick={openPaymentEntryDialog}>
                                  <Plus className="mr-1.5 size-3.5" />
                                  Record Payment Entry
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={openJournalEntryDialog}
                                >
                                  <Plus className="mr-1.5 size-3.5" />
                                  Record Journal Entry
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <>
                              <div className="overflow-x-auto rounded-md border border-border">
                                <Table>
                                  <TableHeader>
                                    <TableRow>
                                      <TableHead className="w-10" />
                                      <TableHead className="text-xs">Voucher</TableHead>
                                      <TableHead className="text-xs">Party / Reference</TableHead>
                                      <TableHead className="text-xs">Date</TableHead>
                                      <TableHead className="text-right text-xs">Amount</TableHead>
                                      <TableHead className="w-24 text-right text-xs">
                                        Action
                                      </TableHead>
                                    </TableRow>
                                  </TableHeader>
                                  <TableBody>
                                    {vouchers.map((voucher) => {
                                      const key = voucherKey(voucher);
                                      const checked = selectedVoucherKeys.has(key);
                                      const isExactAmount =
                                        Math.abs(
                                          Number(voucher.paid_amount ?? 0) -
                                            Number(selectedTx.unallocated_amount ?? 0)
                                        ) < 0.01;
                                      return (
                                        <TableRow key={key}>
                                          <TableCell className="py-2.5">
                                            <Checkbox
                                              checked={checked}
                                              aria-label={`Select ${voucher.name}`}
                                              onCheckedChange={() => toggleVoucherSelected(voucher)}
                                            />
                                          </TableCell>
                                          <TableCell className="py-2.5">
                                            <div className="flex flex-col">
                                              <Link
                                                to={`/doctype/${encodeURIComponent(voucher.doctype)}/${encodeURIComponent(voucher.name)}`}
                                                className="text-sm font-medium text-primary hover:underline"
                                              >
                                                {voucher.name}
                                              </Link>
                                              <div className="mt-0.5 flex items-center gap-1.5">
                                                <span className="text-xs text-muted-foreground">
                                                  {voucher.doctype}
                                                </span>
                                                {isExactAmount && (
                                                  <StatusBadge
                                                    tone="success"
                                                    className="px-1.5 py-0 text-[10px]"
                                                  >
                                                    Exact match
                                                  </StatusBadge>
                                                )}
                                              </div>
                                            </div>
                                          </TableCell>
                                          <TableCell className="py-2.5 text-sm">
                                            <p className="truncate font-medium text-foreground">
                                              {voucher.party || '—'}
                                            </p>
                                            {voucher.reference_no && (
                                              <p className="truncate text-xs text-muted-foreground">
                                                Ref: {voucher.reference_no}
                                              </p>
                                            )}
                                          </TableCell>
                                          <TableCell className="whitespace-nowrap py-2.5 text-sm text-muted-foreground">
                                            {formatDate(
                                              voucher.posting_date || voucher.reference_date
                                            )}
                                          </TableCell>
                                          <TableCell className="whitespace-nowrap py-2.5 text-right text-sm font-semibold tabular-nums">
                                            {formatMoney(
                                              voucher.paid_amount,
                                              voucher.currency || activeCurrency
                                            )}
                                          </TableCell>
                                          <TableCell className="py-2.5 text-right">
                                            <Button
                                              type="button"
                                              size="sm"
                                              variant="outline"
                                              className="h-7 px-2.5 text-xs"
                                              disabled={reconciling}
                                              onClick={() => void reconcileVoucherList([voucher])}
                                            >
                                              <Check className="mr-1 size-3" />
                                              Match
                                            </Button>
                                          </TableCell>
                                        </TableRow>
                                      );
                                    })}
                                  </TableBody>
                                </Table>
                              </div>

                              {selectedVoucherKeys.size > 0 && (
                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2">
                                  <p className="text-xs text-foreground">
                                    <strong>{selectedVoucherKeys.size}</strong> voucher
                                    {selectedVoucherKeys.size === 1 ? '' : 's'} selected to
                                    reconcile with <strong>{selectedTx.name}</strong>
                                  </p>
                                  <Button
                                    type="button"
                                    size="sm"
                                    disabled={reconciling}
                                    onClick={handleReconcileSelected}
                                  >
                                    {reconciling && (
                                      <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                                    )}
                                    Reconcile Selected
                                  </Button>
                                </div>
                              )}
                            </>
                          )}
                        </CardContent>
                      </>
                    )}
                  </Card>
                </div>
              </TabsContent>

              {/* Tab 2: Bank Transactions */}
              <TabsContent value="transactions" className="mt-0">
                <Card>
                  <CardHeader className="flex flex-col gap-3 pb-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <CardTitle className="text-base">Bank Transactions</CardTitle>
                      <CardDescription>
                        All submitted bank transactions for{' '}
                        {selectedBank.account_name || selectedBank.name} in the selected date range.
                      </CardDescription>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative w-full sm:w-56">
                        <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
                        <Input
                          value={txTableSearch}
                          onChange={(e) => setTxTableSearch(e.target.value)}
                          placeholder="Search transactions..."
                          className="h-9 pl-8"
                          aria-label="Search bank transactions"
                        />
                      </div>
                      <Select value={txStatusFilter} onValueChange={setTxStatusFilter}>
                        <SelectTrigger aria-label="Filter by status" className="h-9 w-36">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">All Statuses</SelectItem>
                          <SelectItem value="unreconciled">Unreconciled</SelectItem>
                          <SelectItem value="reconciled">Reconciled</SelectItem>
                          <SelectItem value="settled">Settled</SelectItem>
                          <SelectItem value="pending">Pending</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </CardHeader>
                  <CardContent>
                    {transactionsLoading ? (
                      <div className="space-y-2">
                        <Skeleton className="h-10 w-full" />
                        <Skeleton className="h-10 w-full" />
                        <Skeleton className="h-10 w-full" />
                      </div>
                    ) : filteredAllTransactions.length === 0 ? (
                      <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border py-12 text-center">
                        <List className="mb-2 size-8 text-muted-foreground/60" />
                        <p className="text-sm font-medium text-foreground">
                          No bank transactions found
                        </p>
                        <p className="mt-1 max-w-md text-xs text-muted-foreground">
                          Import a statement or create a new Bank Transaction to populate this
                          ledger.
                        </p>
                      </div>
                    ) : (
                      <div className="overflow-x-auto rounded-md border border-border">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead className="text-xs">Date</TableHead>
                              <TableHead className="text-xs">Transaction</TableHead>
                              <TableHead className="text-xs">Description / Party</TableHead>
                              <TableHead className="text-right text-xs">Deposit</TableHead>
                              <TableHead className="text-right text-xs">Withdrawal</TableHead>
                              <TableHead className="text-right text-xs">Unallocated</TableHead>
                              <TableHead className="text-xs">Status</TableHead>
                              <TableHead className="text-right text-xs">Actions</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {filteredAllTransactions.map((tx) => {
                              const deposit = Number(tx.deposit ?? 0);
                              const withdrawal = Number(tx.withdrawal ?? 0);
                              const unallocated = Number(tx.unallocated_amount ?? 0);
                              const allocated = Number(tx.allocated_amount ?? 0);
                              const curr = tx.currency || activeCurrency;
                              return (
                                <TableRow key={tx.name}>
                                  <TableCell className="whitespace-nowrap py-2.5 text-sm text-muted-foreground">
                                    {formatDate(tx.date)}
                                  </TableCell>
                                  <TableCell className="whitespace-nowrap py-2.5 text-sm font-medium">
                                    <Link
                                      to={`/doctype/Bank%20Transaction/${encodeURIComponent(tx.name)}`}
                                      className="text-primary hover:underline"
                                    >
                                      {tx.name}
                                    </Link>
                                    {tx.reference_number && (
                                      <p className="text-xs font-normal text-muted-foreground">
                                        Ref: {tx.reference_number}
                                      </p>
                                    )}
                                  </TableCell>
                                  <TableCell className="max-w-xs py-2.5 text-sm">
                                    <p className="truncate text-foreground">
                                      {tx.description || '—'}
                                    </p>
                                    {tx.party && (
                                      <p className="truncate text-xs text-muted-foreground">
                                        {tx.party_type ? `${tx.party_type}: ` : ''}
                                        {tx.party}
                                      </p>
                                    )}
                                  </TableCell>
                                  <TableCell className="whitespace-nowrap py-2.5 text-right text-sm font-medium tabular-nums text-success">
                                    {deposit > 0 ? formatMoney(deposit, curr) : '—'}
                                  </TableCell>
                                  <TableCell className="whitespace-nowrap py-2.5 text-right text-sm font-medium tabular-nums text-destructive">
                                    {withdrawal > 0 ? formatMoney(withdrawal, curr) : '—'}
                                  </TableCell>
                                  <TableCell className="whitespace-nowrap py-2.5 text-right text-sm tabular-nums">
                                    {formatMoney(unallocated, curr)}
                                  </TableCell>
                                  <TableCell className="whitespace-nowrap py-2.5">
                                    <StatusBadge tone={statusToneForTransaction(tx.status)}>
                                      {tx.status || 'Unreconciled'}
                                    </StatusBadge>
                                  </TableCell>
                                  <TableCell className="whitespace-nowrap py-2.5 text-right">
                                    {unallocated > 0 ? (
                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        className="h-7 px-2.5 text-xs"
                                        onClick={() => {
                                          setSelectedTxName(tx.name);
                                          setActiveTab('match');
                                        }}
                                      >
                                        Match
                                      </Button>
                                    ) : allocated > 0 ? (
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        className="h-7 px-2.5 text-xs text-muted-foreground hover:text-destructive"
                                        disabled={unreconcilingName === tx.name}
                                        onClick={() => void handleUnreconcile(tx.name)}
                                      >
                                        {unreconcilingName === tx.name ? (
                                          <Loader2 className="mr-1 size-3 animate-spin" />
                                        ) : (
                                          <Undo2 className="mr-1 size-3" />
                                        )}
                                        Unreconcile
                                      </Button>
                                    ) : null}
                                  </TableCell>
                                </TableRow>
                              );
                            })}
                          </TableBody>
                        </Table>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </TabsContent>

              {/* Tab 3: Bank Reconciliation Statement */}
              <TabsContent value="statement" className="mt-0">
                <EmbeddedBankReport
                  reportName="Bank Reconciliation Statement"
                  filters={reconciliationReportFilters}
                  currency={activeCurrency}
                  refreshTick={refreshTick}
                />
              </TabsContent>

              {/* Tab 4: Bank Clearance Summary */}
              <TabsContent value="clearance" className="mt-0">
                <EmbeddedBankReport
                  reportName="Bank Clearance Summary"
                  filters={clearanceReportFilters}
                  currency={activeCurrency}
                  refreshTick={refreshTick}
                />
              </TabsContent>

              {/* Tab 5: Incorrectly Cleared Entries */}
              <TabsContent value="incorrect" className="mt-0">
                <EmbeddedBankReport
                  reportName="Cheques and Deposits Incorrectly cleared"
                  filters={incorrectlyClearedFilters}
                  currency={activeCurrency}
                  refreshTick={refreshTick}
                />
              </TabsContent>
            </Tabs>
          )}
        </>
      )}

      {/* Statement Closing Balance Dialog */}
      <Dialog open={statementDialogOpen} onOpenChange={setStatementDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Closing Balance as per Bank Statement</DialogTitle>
            <DialogDescription>
              Enter the ending balance shown on your bank statement as of {formatDate(toDate)} to
              compute any reconciliation variance.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="statement-balance-input">
                Closing Balance {activeCurrency ? `(${activeCurrency})` : ''}
              </Label>
              <Input
                id="statement-balance-input"
                type="number"
                step="0.01"
                value={statementInput}
                onChange={(e) => setStatementInput(e.target.value)}
                placeholder="0.00"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setStatementDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={savingStatementBalance}
              onClick={() => void handleSaveStatementBalance()}
            >
              {savingStatementBalance && <Loader2 className="mr-1.5 size-4 animate-spin" />}
              Save Balance
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create & Reconcile Payment Entry Dialog */}
      <Dialog open={peDialogOpen} onOpenChange={setPeDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Record Payment Entry</DialogTitle>
            <DialogDescription>
              Create, submit, and immediately reconcile a{' '}
              {Number(selectedTx?.deposit ?? 0) > 0 ? 'Receive' : 'Pay'} Payment Entry for{' '}
              <strong>
                {formatMoney(selectedTx?.unallocated_amount, selectedTx?.currency || activeCurrency)}
              </strong>
              .
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label>Party Type</Label>
              <Select
                value={pePartyType}
                onValueChange={(val) => {
                  setPePartyType(val);
                  setPeParty('');
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PARTY_TYPES.map((pt) => (
                    <SelectItem key={pt} value={pt}>
                      {pt}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Party</Label>
              <LinkField
                field={partyLinkField}
                value={peParty}
                onChange={setPeParty}
                hideOpenLink
                placeholder={`Select ${pePartyType}...`}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pe-ref-number">Reference Number</Label>
              <Input
                id="pe-ref-number"
                value={peRefNumber}
                onChange={(e) => setPeRefNumber(e.target.value)}
                placeholder="Cheque / UTR / Wire Reference"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Mode of Payment (optional)</Label>
              <LinkField
                field={modeOfPaymentField}
                value={peModeOfPayment}
                onChange={setPeModeOfPayment}
                hideOpenLink
                placeholder="Select Mode of Payment..."
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setPeDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={creatingPe}
              onClick={() => void handleCreatePaymentEntry()}
            >
              {creatingPe && <Loader2 className="mr-1.5 size-4 animate-spin" />}
              Create & Reconcile
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create & Reconcile Journal Entry Dialog */}
      <Dialog open={jeDialogOpen} onOpenChange={setJeDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Record Journal Entry</DialogTitle>
            <DialogDescription>
              Post a Journal Entry for{' '}
              <strong>
                {formatMoney(selectedTx?.unallocated_amount, selectedTx?.currency || activeCurrency)}
              </strong>{' '}
              and reconcile it with {selectedTx?.name}.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label>Entry Type</Label>
              <Select value={jeEntryType} onValueChange={setJeEntryType}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {JOURNAL_ENTRY_TYPES.map((et) => (
                    <SelectItem key={et} value={et}>
                      {et}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Contra Account</Label>
              <LinkField
                field={secondAccountField}
                value={jeSecondAccount}
                onChange={setJeSecondAccount}
                hideOpenLink
                placeholder="Select expense, income, or contra account..."
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="je-ref-number">Reference Number</Label>
              <Input
                id="je-ref-number"
                value={jeRefNumber}
                onChange={(e) => setJeRefNumber(e.target.value)}
                placeholder="Cheque / Bank Reference"
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setJeDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={creatingJe}
              onClick={() => void handleCreateJournalEntry()}
            >
              {creatingJe && <Loader2 className="mr-1.5 size-4 animate-spin" />}
              Create & Reconcile
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default BankingView;
