// Extracts a query report's filter definitions.
//
// `frappe.desk.query_report.get_script` returns a `filters` key, but for script reports it comes
// back EMPTY — the filters are declared inside the returned JavaScript:
//
//     frappe.query_reports["Accounts Payable"] = {
//       filters: [ { fieldname: "company", fieldtype: "Link", reqd: 1,
//                    default: frappe.defaults.get_user_default("Company") }, ... ] }
//
// Desk evals that script and reads frappe.query_reports[name].filters (query_report.js). Without
// doing the same, a report runs with NO filters at all — and a report whose mandatory filters are
// missing quietly returns zero rows, which is exactly how "Accounts Payable" appeared broken.
//
// The script is executed in a scope holding only a small `frappe`/`erpnext` stub. These scripts
// are app-authored (same trust boundary as Client Scripts and depends_on, both already evaluated
// in this codebase), and only their declarative `filters` array is read back.

import { getFrappeClient } from '../api/client';
import { getFrappeEvalContext, type DynamicFilterContext } from './dynamicFilters';
import { getOrCreateFrappeRuntime, isDeskRuntimeEnabled, isDeskRuntimeReady } from '../deskRuntime';

export interface ReportFilter {
  fieldname: string;
  label?: string;
  fieldtype?: string;
  options?: string | (string | { label?: string; value?: string })[];
  reqd?: 0 | 1 | boolean;
  default?: unknown;
  hidden?: 0 | 1 | boolean;
  depends_on?: string;
  get_query?: unknown;
  get_options?: unknown;
  get_data?: unknown;
  on_change?: (queryReport?: unknown) => void | Promise<void>;
}

export interface ReportControllerBridge {
  get_filter_value: (fieldname: string) => unknown;
  get_values?: () => Record<string, unknown>;
  set_filter_value: (fieldnameOrDict: string | Record<string, unknown>, value?: unknown) => void;
  refresh: () => void;
  filters?: ReportFilter[];
}

/** Live filter values of the currently rendered ReportRunner, read by `frappe.query_report.get_filter_value`. */
let activeReportFilters: Record<string, unknown> = {};
let activeReportBridge: ReportControllerBridge | null = null;

export function setActiveReportFilters(values: Record<string, unknown>): void {
  activeReportFilters = values;
}

export function setActiveReportBridge(bridge: ReportControllerBridge | null): void {
  activeReportBridge = bridge;
  if (isDeskRuntimeEnabled() && isDeskRuntimeReady()) {
    const frappe = getOrCreateFrappeRuntime();
    frappe.query_report = bridge as unknown as Record<string, unknown> | null;
  }
}

export function getActiveReportFilterValue(fieldname: string): unknown {
  return activeReportFilters[fieldname];
}

export async function triggerReportFilterChange(
  defs: ReportFilter[],
  fieldname: string,
): Promise<void> {
  const def = defs.find((f) => f.fieldname === fieldname);
  if (!def || typeof def.on_change !== 'function') return;
  try {
    const queryReportArg =
      activeReportBridge ??
      (isDeskRuntimeEnabled() ? getOrCreateFrappeRuntime().query_report : null) ?? {
        get_filter_value: getActiveReportFilterValue,
        set_filter_value: () => undefined,
        refresh: () => undefined,
      };
    await def.on_change(queryReportArg);
  } catch (err) {
    console.warn(`[reportScript] Filter on_change error (${fieldname}):`, err);
  }
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * A deep, self-stubbing stand-in for a Frappe global.
 *
 * Report scripts touch far more of the client than their filter declarations need — this one
 * report alone reaches frappe.db.get_link_options, frappe.query_report.*, frappe.model.can_create,
 * frappe.utils.escape_html and erpnext.utils.add_dimensions, and calls
 * `frappe.db.get_list(...).then(...)` at load time. Enumerating those is a losing game: any
 * missing one throws and costs the WHOLE filter list. So unknown property reads resolve to a
 * callable stub instead, while the values supplied in `base` (query_reports, real defaults, real
 * dates) still win. Assignments write through to `base`, which is how
 * `frappe.query_reports["X"] = {...}` is captured.
 */
// `any` is the honest type here: the returned proxy stands in for arbitrary Frappe globals and is
// read, called and indexed in ways no narrower type can describe.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function autoStub(base: Record<string, unknown> = {}): any {
  const target = function () {};
  return new Proxy(target, {
    get(_t, prop) {
      if (prop === Symbol.toPrimitive) return () => '';
      // Scripts chain off async calls. Return a chainable no-op and deliberately DON'T invoke the
      // callback — it would run report logic against stub data. Filters added asynchronously are
      // simply absent, which is a smaller loss than the script throwing.
      if (prop === 'then' || prop === 'catch' || prop === 'finally') return () => autoStub();
      if (Object.prototype.hasOwnProperty.call(base, prop)) {
        const value = base[prop as string];
        if (value && typeof value === 'object' && !Array.isArray(value)) {
          return autoStub(value as Record<string, unknown>);
        }
        return value;
      }
      return autoStub();
    },
    set(_t, prop, value) {
      base[prop as string] = value;
      return true;
    },
    apply() {
      return autoStub();
    },
    has() {
      return true;
    },
  });
}

function buildScope(
  ctx: DynamicFilterContext,
  state: { loading: boolean }
) {
  const queryReports: Record<string, { filters?: ReportFilter[] }> = {};

  const getLinkOptions = (doctype: string, txt = '', filters?: Record<string, unknown>) => {
    if (state.loading) return autoStub();
    return getFrappeClient().searchLink({ doctype, txt, filters });
  };

  const frappeBase: Record<string, unknown> = {
    query_reports: queryReports,
    query_report: {
      filters: [] as ReportFilter[],
      get_filter_value: (fieldname: string) => {
        if (state.loading) return undefined;
        return activeReportBridge ? activeReportBridge.get_filter_value(fieldname) : activeReportFilters[fieldname];
      },
      get_values: () => {
        if (state.loading) return {};
        return activeReportBridge?.get_values ? activeReportBridge.get_values() : { ...activeReportFilters };
      },
      set_filter_value: (fieldnameOrDict: string | Record<string, unknown>, value?: unknown) => {
        if (state.loading) return;
        activeReportBridge?.set_filter_value(fieldnameOrDict, value);
      },
      refresh: () => {
        if (state.loading) return;
        activeReportBridge?.refresh();
      },
    },
    call: (methodOrOpts: unknown, args?: Record<string, unknown>) => {
      if (state.loading) return autoStub();
      if (typeof methodOrOpts === 'object' && methodOrOpts !== null) {
        const opts = methodOrOpts as {
          method: string;
          args?: Record<string, unknown>;
          callback?: (r: { message: unknown }) => void;
        };
        return getFrappeClient()
          .call(opts.method, opts.args ?? {})
          .then((message) => {
            const wrapped = { message };
            opts.callback?.(wrapped);
            return wrapped;
          });
      }
      if (typeof methodOrOpts === 'string') {
        return getFrappeClient().call(methodOrOpts, args ?? {});
      }
      return Promise.resolve({ message: [] });
    },
    db: {
      get_link_options: getLinkOptions,
    },
    defaults: {
      get_user_default: (key?: string) =>
        typeof key === 'string' && key.toLowerCase() === 'company' ? ctx.defaultCompany ?? undefined : undefined,
      get_default: (key?: string) =>
        typeof key === 'string' && key.toLowerCase() === 'company' ? ctx.defaultCompany ?? undefined : undefined,
    },
    sys_defaults: { fiscal_year: ctx.currentFiscalYear, company: ctx.defaultCompany },
    boot: {
      sysdefaults: { fiscal_year: ctx.currentFiscalYear, company: ctx.defaultCompany },
      current_fiscal_year: ctx.currentFiscalYear
        ? [
            ctx.currentFiscalYear,
            ctx.fiscalYearStartDate ?? `${today().slice(0, 4)}-01-01`,
            ctx.fiscalYearEndDate ?? `${today().slice(0, 4)}-12-31`,
          ]
        : undefined,
      developer_mode: 0,
      party_account_types: {
        Customer: 'Receivable',
        Supplier: 'Payable',
        Employee: 'Payable',
        Shareholder: 'Payable',
      },
    },
    datetime: {
      get_today: today,
      now_date: today,
      nowdate: today,
      month_start: () => `${today().slice(0, 7)}-01`,
      month_end: () => today(),
      year_start: () => `${today().slice(0, 4)}-01-01`,
      year_end: () => `${today().slice(0, 4)}-12-31`,
      add_months: (date: string, months: number) => {
        const d = new Date(date || today());
        d.setMonth(d.getMonth() + (Number(months) || 0));
        return d.toISOString().slice(0, 10);
      },
      add_days: (date: string, days: number) => {
        const d = new Date(date || today());
        d.setDate(d.getDate() + (Number(days) || 0));
        return d.toISOString().slice(0, 10);
      },
    },
  };

  // Mirrors erpnext/public/js/utils.js:517:
  //   get_fiscal_year(date, false) -> "2026-2027"
  //   get_fiscal_year(date, true)  -> ["2026-2027", "2026-04-01", "2027-03-31"]
  const getFiscalYear = (_date?: unknown, withDates?: unknown) => {
    if (withDates) {
      return [
        ctx.currentFiscalYear ?? '',
        ctx.fiscalYearStartDate ?? `${today().slice(0, 4)}-01-01`,
        ctx.fiscalYearEndDate ?? `${today().slice(0, 4)}-12-31`,
      ];
    }
    return ctx.currentFiscalYear;
  };

  const erpnextBase: Record<string, unknown> = {
    utils: {
      get_fiscal_year: getFiscalYear,
      get_link_options: getLinkOptions,
    },
    get_fiscal_year: getFiscalYear,
  };

  return {
    queryReports,
    names: ['frappe', 'erpnext', '__', 'locals'],
    values: [autoStub(frappeBase), autoStub(erpnextBase), (s: string) => s, autoStub({})],
  };
}

const cache = new Map<string, Promise<ReportFilter[]>>();

/** Test seam. */
export function resetReportFilterCache(): void {
  cache.clear();
}

/**
 * The report's filter definitions, with their `default` expressions already evaluated.
 * Returns [] when the script can't be executed — the report still runs, just unfiltered.
 */
export function getReportFilterDefs(reportName: string): Promise<ReportFilter[]> {
  const cached = cache.get(reportName);
  if (cached) return cached;

  const promise = (async () => {
    const client = getFrappeClient();
    const res = await client.call<{ script?: string; filters?: ReportFilter[] }>(
      'frappe.desk.query_report.get_script',
      { report_name: reportName }
    );

    // Server-parsed filters win when present (some reports do return them).
    if (Array.isArray(res?.filters) && res.filters.length > 0) return res.filters;
    if (!res?.script) return [];

    const ctx = await getFrappeEvalContext();
    const scopeState = { loading: true };
    const { queryReports, names, values } = buildScope(ctx, scopeState);

    // When DeskRuntime is booted, expose live frappe.boot / erpnext.utils / frappe.query_report
    // so report scripts (including `on_change` handlers) share live app helpers and defaults.
    let liveFrappe: ReturnType<typeof getOrCreateFrappeRuntime> | null = null;
    if (isDeskRuntimeEnabled() && isDeskRuntimeReady()) {
      liveFrappe = getOrCreateFrappeRuntime();
      const globalScope = globalThis as Record<string, unknown>;
      const liveErpnext = globalScope.erpnext as Record<string, unknown> | undefined;

      liveFrappe.query_report = {
        filters: [],
        get_filter_value: (fn: string) =>
          activeReportBridge ? activeReportBridge.get_filter_value(fn) : activeReportFilters[fn],
        set_filter_value: (fnOrDict: string | Record<string, unknown>, val?: unknown) => {
          activeReportBridge?.set_filter_value(fnOrDict, val);
        },
        refresh: () => {
          activeReportBridge?.refresh();
        },
      };

      const frappeProxy = values[0] as Record<string, unknown>;
      if (liveFrappe.boot) {
        const bootWithFy = {
          ...liveFrappe.boot,
          current_fiscal_year:
            liveFrappe.boot.current_fiscal_year ??
            (ctx.currentFiscalYear
              ? [
                  ctx.currentFiscalYear,
                  ctx.fiscalYearStartDate ?? `${today().slice(0, 4)}-01-01`,
                  ctx.fiscalYearEndDate ?? `${today().slice(0, 4)}-12-31`,
                ]
              : undefined),
        };
        Object.assign(frappeProxy, {
          boot: bootWithFy,
          sys_defaults: liveFrappe.sys_defaults,
          user_defaults: liveFrappe.user_defaults,
        });
      }
      if (liveErpnext && typeof liveErpnext === 'object') {
        values[1] = autoStub(liveErpnext);
      }
    }

    try {
      // eslint-disable-next-line @typescript-eslint/no-implied-eval
      const fn = new Function(...names, res.script);
      fn(...values);
    } catch (error) {
      // If a live `erpnext` helper threw during static filter extraction (e.g. `add_dimensions`),
      // retry once with the clean sandboxed scope so the report's filter list still loads.
      if (liveFrappe) {
        try {
          const fallback = buildScope(ctx, scopeState);
          // eslint-disable-next-line @typescript-eslint/no-implied-eval
          const retryFn = new Function(...fallback.names, res.script);
          retryFn(...fallback.values);
          const fallbackRegistered = fallback.queryReports[reportName]?.filters;
          if (Array.isArray(fallbackRegistered) && fallbackRegistered.length > 0) {
            return fallbackRegistered.filter((f) => f && f.fieldname);
          }
        } catch {
          // Fall through to warning below
        }
      }
      console.warn(`[reportScript] Could not evaluate the script for "${reportName}".`, error);
      return [];
    } finally {
      scopeState.loading = false;
    }

    const registered = queryReports[reportName]?.filters;
    if (liveFrappe && Array.isArray(registered)) {
      liveFrappe.query_reports[reportName] = queryReports[reportName];
    }
    return Array.isArray(registered) ? registered.filter((f) => f && f.fieldname) : [];
  })();

  cache.set(reportName, promise);
  // A failed lookup shouldn't be cached forever.
  promise.catch(() => cache.delete(reportName));
  return promise;
}

/** Seed values from the filter defaults, then let URL params override them. */
export function buildInitialFilterValues(
  defs: ReportFilter[],
  urlParams: URLSearchParams
): Record<string, unknown> {
  const values: Record<string, unknown> = {};

  for (const def of defs) {
    if (def.default !== undefined && def.default !== null && def.default !== '') {
      values[def.fieldname] = def.default;
    }
  }

  const defByName = new Map(defs.map((d) => [d.fieldname, d]));

  urlParams.forEach((value, key) => {
    // Desk links can carry literal "undefined" for an unset filter; sending that as a value makes
    // the report filter on the string "undefined" and return nothing.
    if (value === '' || value === 'undefined' || value === 'null') return;
    const def = defByName.get(key);
    if (def?.fieldtype === 'MultiSelectList') {
      try {
        const parsed = JSON.parse(value);
        if (Array.isArray(parsed)) {
          values[key] = parsed.map(String);
          return;
        }
      } catch {
        // Comma-separated fallback
      }
      values[key] = value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      return;
    }
    values[key] = value;
  });

  return values;
}
