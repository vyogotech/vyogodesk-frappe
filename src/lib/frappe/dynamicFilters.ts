// Evaluates a Dashboard Chart's `dynamic_filters_json`.
//
// Frappe stores these as a map of filter name -> JavaScript SOURCE, e.g.
//   {"company": "frappe.defaults.get_user_default(\"Company\")",
//    "from_fiscal_year": "erpnext.utils.get_fiscal_year()"}
// Desk evaluates each string against its live globals (dashboard_chart.js / chart_widget.js).
//
// They are not optional decoration: several standard charts put a MANDATORY filter here and leave
// `filters_json` holding only stale literals from whenever the chart was authored. Skipping them
// makes the report throw outright — verified on this bench, where "Profit and Loss" answered
// "Start Year and End Year are mandatory" and "Budget Variance" raised KeyError 'from_fiscal_year'.
//
// A standalone SPA has no `erpnext` bundle and no boot payload, so the two values these
// expressions actually reach for are fetched from the server once and injected into the eval
// scope. Anything referencing something we can't supply fails closed for that ONE filter (it is
// dropped, with a warning) rather than taking down the whole chart.

import { getFrappeClient } from '../api/client';
import { getOrCreateFrappeRuntime, isDeskRuntimeEnabled } from '../deskRuntime';

export interface DynamicFilterContext {
  defaultCompany: string | null;
  currentFiscalYear: string | null;
  fiscalYearStartDate: string | null;
  fiscalYearEndDate: string | null;
}

interface FiscalYearRow {
  name: string;
  year_start_date?: string;
  year_end_date?: string;
}

let contextPromise: Promise<DynamicFilterContext> | null = null;

/** Fetched once per session — these change rarely and every chart on a page wants the same two. */
function loadContext(): Promise<DynamicFilterContext> {
  if (contextPromise) return contextPromise;

  contextPromise = (async () => {
    const client = getFrappeClient();

    const [globalCompany, firstCompany, activeFiscalYear, latestFiscalYear] = await Promise.all([
      client
        .call<{ default_company?: string }>('frappe.client.get_value', {
          doctype: 'Global Defaults',
          filters: 'Global Defaults',
          fieldname: 'default_company',
        })
        .then((r) => r?.default_company ?? null)
        .catch(() => null),
      client
        .call<{ name: string }[]>('frappe.client.get_list', {
          doctype: 'Company',
          fields: ['name'],
          order_by: 'creation asc',
          limit_page_length: 1,
        })
        .then((rows) => rows?.[0]?.name ?? null)
        .catch(() => null),
      // erpnext.utils.get_fiscal_year() resolves to the fiscal year containing today
      // (plus year_start_date / year_end_date for `get_fiscal_year(date, true)`).
      client
        .call<FiscalYearRow[]>('frappe.client.get_list', {
          doctype: 'Fiscal Year',
          fields: ['name', 'year_start_date', 'year_end_date'],
          filters: [
            ['year_start_date', '<=', new Date().toISOString().slice(0, 10)],
            ['year_end_date', '>=', new Date().toISOString().slice(0, 10)],
          ],
          order_by: 'year_start_date desc',
          limit_page_length: 1,
        })
        .then((rows) => rows?.[0] ?? null)
        .catch(() => null),
      client
        .call<FiscalYearRow[]>('frappe.client.get_list', {
          doctype: 'Fiscal Year',
          fields: ['name', 'year_start_date', 'year_end_date'],
          order_by: 'year_end_date desc',
          limit_page_length: 1,
        })
        .then((rows) => rows?.[0] ?? null)
        .catch(() => null),
    ]);

    const fy = activeFiscalYear || latestFiscalYear;
    const todayYear = new Date().toISOString().slice(0, 4);

    return {
      defaultCompany: globalCompany || firstCompany || null,
      currentFiscalYear: fy?.name ?? null,
      fiscalYearStartDate: fy?.year_start_date ?? (fy?.name ? `${todayYear}-01-01` : null),
      fiscalYearEndDate: fy?.year_end_date ?? (fy?.name ? `${todayYear}-12-31` : null),
    };
  })();

  return contextPromise;
}

/**
 * The default Company's own defaults, shaped like Frappe's `locals[":Company"][name]` entry.
 * Chart Source configs read filter defaults straight out of that cache (Account Balance Timeline
 * takes its required `account` from `default_bank_account`), and the server rejects the call when
 * such a filter is missing.
 */
export async function getDefaultCompanyDefaults(): Promise<{ name: string; defaults: Record<string, unknown> } | null> {
  const ctx = await loadContext();
  if (!ctx.defaultCompany) return null;

  try {
    const row = await getFrappeClient().call<Record<string, unknown>>('frappe.client.get_value', {
      doctype: 'Company',
      filters: { name: ctx.defaultCompany },
      fieldname: ['default_bank_account', 'default_cash_account', 'default_receivable_account', 'cost_center'],
    });
    return { name: ctx.defaultCompany, defaults: row ?? {} };
  } catch {
    return { name: ctx.defaultCompany, defaults: {} };
  }
}

/** The resolved values other evaluators need (report scripts, chart source configs). */
export async function getFrappeEvalContext(): Promise<DynamicFilterContext> {
  return loadContext();
}

/** Test seam — clears the memoised context. */
export function resetDynamicFilterContext(): void {
  contextPromise = null;
}

function formatIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseDateObj(val: unknown): Date {
  if (val instanceof Date) return new Date(val.getTime());
  if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim())) {
    const [y, m, d] = val.trim().split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  const parsed = new Date(String(val ?? ''));
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

/** Strips trailing JS statement semicolons (e.g. HRMS's `...getFullYear();`) so `return (<expr>)` parses cleanly. */
function normalizeDynamicExpr(expression: string): string {
  return expression.trim().replace(/;+\s*$/, '');
}

function buildScope(ctx: DynamicFilterContext) {
  const fiscalYear = ctx.currentFiscalYear;
  const todayStr = () => formatIsoDate(new Date());
  const readDefault = (key?: string): unknown => {
    if (typeof key !== 'string' || !key.trim()) return undefined;
    if (isDeskRuntimeEnabled()) {
      try {
        const live = getOrCreateFrappeRuntime().defaults.get_user_default(key);
        if (live !== undefined && live !== null && live !== '') return live;
      } catch {
        // Fall back to preloaded context
      }
    }
    const lower = key.toLowerCase();
    if (lower === 'company') return ctx.defaultCompany;
    if (lower === 'fiscal_year' || lower === 'fiscal year') return fiscalYear;
    return undefined;
  };
  const frappe = {
    defaults: {
      get_user_default: readDefault,
      get_default: readDefault,
    },
    sys_defaults: { fiscal_year: fiscalYear, company: ctx.defaultCompany },
    boot: {
      sysdefaults: { fiscal_year: fiscalYear, company: ctx.defaultCompany },
      current_fiscal_year: fiscalYear
        ? [fiscalYear, ctx.fiscalYearStartDate, ctx.fiscalYearEndDate]
        : undefined,
    },
    datetime: {
      now_date: todayStr,
      nowdate: todayStr,
      get_today: todayStr,
      now_time: () => new Date().toTimeString().slice(0, 8),
      now_datetime: () => `${todayStr()} ${new Date().toTimeString().slice(0, 8)}`,
      str_to_obj: (dateStr?: string) => parseDateObj(dateStr || todayStr()),
      obj_to_str: (dateObj?: Date | string) => formatIsoDate(parseDateObj(dateObj || todayStr())),
      month_start: (dateStr?: string) => `${formatIsoDate(parseDateObj(dateStr || todayStr())).slice(0, 7)}-01`,
      month_end: (dateStr?: string) => {
        const d = parseDateObj(dateStr || todayStr());
        return formatIsoDate(new Date(d.getFullYear(), d.getMonth() + 1, 0));
      },
      year_start: (dateStr?: string) => `${parseDateObj(dateStr || todayStr()).getFullYear()}-01-01`,
      year_end: (dateStr?: string) => `${parseDateObj(dateStr || todayStr()).getFullYear()}-12-31`,
      add_months: (date: string, months: number) => {
        const d = parseDateObj(date || todayStr());
        d.setMonth(d.getMonth() + (Number(months) || 0));
        return formatIsoDate(d);
      },
      add_days: (date: string, days: number) => {
        const d = parseDateObj(date || todayStr());
        d.setDate(d.getDate() + (Number(days) || 0));
        return formatIsoDate(d);
      },
      get_diff: (a: string | Date, b: string | Date) => {
        const da = parseDateObj(a);
        const db = parseDateObj(b);
        return Math.round((da.getTime() - db.getTime()) / 86_400_000);
      },
    },
  };

  // Matches erpnext/public/js/utils.js:517:
  //   with_dates = false -> "2026-2027"
  //   with_dates = true  -> ["2026-2027", "2026-04-01", "2027-03-31"]
  const getFiscalYear = (_date?: unknown, withDates?: unknown) => {
    if (withDates) {
      return [
        fiscalYear ?? '',
        ctx.fiscalYearStartDate ?? `${todayStr().slice(0, 4)}-01-01`,
        ctx.fiscalYearEndDate ?? `${todayStr().slice(0, 4)}-12-31`,
      ];
    }
    return fiscalYear;
  };
  const erpnext = { utils: { get_fiscal_year: getFiscalYear } };

  return { names: ['frappe', 'erpnext'], values: [frappe, erpnext] };
}

/**
 * Evaluates tuple-shaped `dynamic_filters_json` used by standard `Count`/`Sum`/`Group By` charts:
 * `[["Sales Invoice", "company", "=", "frappe.defaults.get_user_default(\"Company\")"]]`.
 */
export async function resolveDynamicFilterTuples(
  dynamicFiltersJson: string | undefined | null
): Promise<unknown[][]> {
  if (!dynamicFiltersJson) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(dynamicFiltersJson);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed) || parsed.length === 0) return [];

  const ctx = await loadContext();
  const { names, values } = buildScope(ctx);
  const resolved: unknown[][] = [];

  for (const tuple of parsed) {
    if (!Array.isArray(tuple) || tuple.length < 4) continue;
    const expr = tuple[3];
    if (typeof expr !== 'string' || !expr.trim()) continue;
    const cleanExpr = normalizeDynamicExpr(expr);
    if (!cleanExpr) continue;
    try {
      // eslint-disable-next-line @typescript-eslint/no-implied-eval
      const fn = new Function(...names, `"use strict"; return (${cleanExpr});`);
      const val = fn(...values);
      if (val !== undefined && val !== null && val !== '') {
        resolved.push([tuple[0], tuple[1], tuple[2], val]);
      }
    } catch (error) {
      console.warn(`[dynamicFilters] Could not resolve tuple filter (${expr}) — skipping.`, error);
    }
  }

  return resolved;
}

/**
 * Returns the resolved dynamic filters. Filters whose expression can't be evaluated are omitted,
 * so the caller merges only what genuinely resolved.
 */
export async function resolveDynamicFilters(
  dynamicFiltersJson: string | undefined | null
): Promise<Record<string, unknown>> {
  if (!dynamicFiltersJson) return {};

  let parsed: unknown;
  try {
    parsed = JSON.parse(dynamicFiltersJson);
  } catch {
    return {};
  }
  // Charts with no dynamic filters store "[]" rather than "{}".
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};

  const entries = Object.entries(parsed as Record<string, unknown>);
  if (entries.length === 0) return {};

  const ctx = await loadContext();
  const { names, values } = buildScope(ctx);
  const resolved: Record<string, unknown> = {};

  for (const [fieldname, expression] of entries) {
    if (typeof expression !== 'string' || !expression.trim()) continue;
    const cleanExpr = normalizeDynamicExpr(expression);
    if (!cleanExpr) continue;
    try {
      // eslint-disable-next-line @typescript-eslint/no-implied-eval
      const fn = new Function(...names, `"use strict"; return (${cleanExpr});`);
      const value = fn(...values);
      if (value !== undefined && value !== null && value !== '') {
        resolved[fieldname] = value;
      }
    } catch (error) {
      console.warn(`[dynamicFilters] Could not resolve "${fieldname}" (${expression}) — skipping.`, error);
    }
  }

  return resolved;
}
