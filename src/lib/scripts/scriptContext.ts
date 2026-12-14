// Shared runtime helpers and live context for Frappe Client Scripts (`cur_frm`, `locals`,
// `frappe.set_route`, `frappe.listview_settings`, `__()`, `flt`, `cint`, `cstr`, `frappe.datetime`).

import type { Document, FormController } from '../../core/types';
import type { FrmProxy } from './frmProxy';

export interface ListViewProxy {
  doctype: string;
  page: {
    add_inner_button(label: string, handler: () => void, group?: string): void;
    add_action_item(label: string, handler: () => void): void;
  };
  get_checked_items(): Document[];
  refresh(): void;
}

export interface ListViewClientSettings {
  add_fields?: string[];
  onload?: (listview: ListViewProxy) => void | Promise<void>;
  refresh?: (listview: ListViewProxy) => void | Promise<void>;
  get_indicator?: (doc: Document) => [string, string, string?] | null | undefined;
  hide_name_column?: boolean;
}

type NavigateFn = (to: string) => void;

let activeController: FormController | null = null;
let activeFrmProxy: FrmProxy | null = null;
let routerNavigate: NavigateFn | null = null;
let currentSessionUser = 'Administrator';

const listviewSettingsStore: Record<string, ListViewClientSettings> = {};

export function setActiveScriptForm(controller: FormController | null, proxy: FrmProxy | null): void {
  activeController = controller;
  activeFrmProxy = proxy;
}

export function getActiveScriptController(): FormController | null {
  return activeController;
}

export function getActiveScriptFrmProxy(): FrmProxy | null {
  return activeFrmProxy;
}

export function setScriptRouterNavigate(fn: NavigateFn | null): void {
  routerNavigate = fn;
}

export function setScriptSessionUser(user: string | null | undefined): void {
  currentSessionUser = user?.trim() || 'Administrator';
}

export function getScriptSessionUser(): string {
  return currentSessionUser;
}

export function getListViewClientSettings(doctype: string): ListViewClientSettings | undefined {
  return listviewSettingsStore[doctype];
}

export function clearListViewClientSettings(doctype?: string): void {
  if (doctype) {
    delete listviewSettingsStore[doctype];
  } else {
    for (const key of Object.keys(listviewSettingsStore)) {
      delete listviewSettingsStore[key];
    }
  }
}

export function getListViewSettingsStore(): Record<string, ListViewClientSettings> {
  return listviewSettingsStore;
}

/**
 * Translates Desk `frappe.set_route(...)` arguments into a Vyogo Desk SPA route and navigates.
 * Supports:
 *   - `frappe.set_route('Form', 'Sales Order', 'SO-001')`
 *   - `frappe.set_route('List', 'Item')`
 *   - `frappe.set_route('query-report', 'Stock Balance')`
 *   - `frappe.set_route(['Form', 'Item', 'ITEM-1'])`
 *   - `frappe.set_route('/doctype/Item')`
 */
export function resolveDeskRoute(args: unknown[]): string {
  const flat: string[] = [];
  for (const arg of args) {
    if (Array.isArray(arg)) {
      for (const item of arg) {
        if (item !== undefined && item !== null && String(item).trim()) {
          flat.push(String(item).trim());
        }
      }
    } else if (typeof arg === 'string' && arg.trim()) {
      const trimmed = arg.trim();
      if (trimmed.startsWith('/')) return trimmed;
      flat.push(...trimmed.split('/').filter(Boolean));
    }
  }

  if (flat.length === 0) return '/';

  const head = flat[0].toLowerCase();
  if (head === 'form' && flat[1]) {
    const dt = encodeURIComponent(flat[1]);
    return flat[2] ? `/doctype/${dt}/${encodeURIComponent(flat[2])}` : `/doctype/${dt}`;
  }
  if (head === 'list' && flat[1]) {
    const dt = encodeURIComponent(flat[1]);
    const view = flat[2]?.toLowerCase();
    if (view === 'kanban' || view === 'calendar' || view === 'sheet' || view === 'gantt') {
      return `/doctype/${dt}/${view}`;
    }
    return `/doctype/${dt}`;
  }
  if ((head === 'query-report' || head === 'report') && flat[1]) {
    return `/reports/${encodeURIComponent(flat[1])}`;
  }
  if (head === 'page' && flat[1]) {
    return `/page/${encodeURIComponent(flat[1])}`;
  }
  if (head === 'workspaces' || head === 'workspace') {
    return flat[1] ? `/workspace/${encodeURIComponent(flat[1])}` : '/';
  }
  if (head === 'dashboard-view' || head === 'dashboard') {
    return flat[1] ? `/dashboard/${encodeURIComponent(flat[1])}` : '/dashboard';
  }

  // Fallback: `/doctype/<First>/<Second>`
  if (flat.length >= 2) {
    return `/doctype/${encodeURIComponent(flat[0])}/${encodeURIComponent(flat[1])}`;
  }
  return `/doctype/${encodeURIComponent(flat[0])}`;
}

export function navigateDeskRoute(args: unknown[]): void {
  const target = resolveDeskRoute(args);
  if (routerNavigate) {
    routerNavigate(target);
  } else if (typeof window !== 'undefined') {
    window.location.assign(target);
  }
}

/** Desk `__(txt, replace?)` translator + `{0}`, `{1}` positional placeholder formatter. */
export function deskTranslate(txt: string, replace?: unknown[]): string {
  let out = String(txt ?? '');
  if (Array.isArray(replace)) {
    replace.forEach((val, idx) => {
      out = out.replace(new RegExp(`\\{${idx}\\}`, 'g'), String(val ?? ''));
    });
  }
  return out;
}

/** Desk `flt(val, precision?)` — coerces to finite float, defaulting to 0. */
export function deskFlt(val: unknown, precision?: number): number {
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return 0;
    return precision !== undefined ? Number(val.toFixed(precision)) : val;
  }
  const cleaned = String(val ?? '').replace(/,/g, '').trim();
  const parsed = Number.parseFloat(cleaned);
  if (!Number.isFinite(parsed)) return 0;
  return precision !== undefined ? Number(parsed.toFixed(precision)) : parsed;
}

/** Desk `cint(val)` — coerces to integer, defaulting to 0. */
export function deskCint(val: unknown): number {
  if (typeof val === 'boolean') return val ? 1 : 0;
  const parsed = Number.parseInt(String(val ?? '').replace(/,/g, '').trim(), 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Desk `cstr(val)` — coerces to string, returning `''` for null/undefined. */
export function deskCstr(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val);
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function parseDateInput(input: string | Date): Date {
  if (input instanceof Date) return new Date(input.getTime());
  const str = String(input ?? '').trim();
  const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
  }
  const parsed = new Date(str);
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

export const deskDatetime = {
  nowdate: (): string => toIsoDate(new Date()),
  get_today: (): string => toIsoDate(new Date()),
  now_datetime: (): string => {
    const d = new Date();
    return `${toIsoDate(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
  },
  str_to_obj: (dateStr: string): Date => parseDateInput(dateStr),
  add_days: (date: string | Date, days: number): string => {
    const d = parseDateInput(date);
    d.setDate(d.getDate() + deskCint(days));
    return toIsoDate(d);
  },
  add_months: (date: string | Date, months: number): string => {
    const d = parseDateInput(date);
    d.setMonth(d.getMonth() + deskCint(months));
    return toIsoDate(d);
  },
  get_diff: (dateA: string | Date, dateB: string | Date): number => {
    const a = parseDateInput(dateA);
    const b = parseDateInput(dateB);
    return Math.round((a.getTime() - b.getTime()) / (1000 * 60 * 60 * 24));
  },
};

/**
 * Resolves a child table row inside the active form controller by `(cdt, cdn)` where `cdn`
 * matches either `row.name`, `String(row.idx)`, or `__row_<index>`.
 */
export function findChildTableRow(
  controller: FormController,
  cdt: string,
  cdn: string
): { tableFieldname: string; rows: Record<string, unknown>[]; rowIndex: number; row: Record<string, unknown> } | null {
  const tableFields = (controller.meta?.fields ?? []).filter(
    (f) => f.fieldtype === 'Table' && f.options === cdt
  );
  for (const tf of tableFields) {
    const raw = controller.get_value(tf.fieldname as never);
    if (!Array.isArray(raw)) continue;
    const rows = raw as Record<string, unknown>[];
    const rowIndex = rows.findIndex((r, idx) => {
      if (r.name !== undefined && String(r.name) === cdn) return true;
      if (r.idx !== undefined && String(r.idx) === cdn) return true;
      return `__row_${idx}` === cdn;
    });
    if (rowIndex >= 0) {
      return { tableFieldname: tf.fieldname, rows, rowIndex, row: rows[rowIndex] };
    }
  }
  return null;
}

/** Stable identifier for a child row (prefers real `row.name`, falls back to `idx` without mutating `row.name`). */
export function getChildRowCdn(row: Record<string, unknown>, rowIndex: number): string {
  if (row.name !== undefined && row.name !== null && String(row.name).trim()) {
    return String(row.name);
  }
  if (row.idx !== undefined && row.idx !== null) {
    return String(row.idx);
  }
  return `__row_${rowIndex}`;
}

/**
 * Live `locals` Proxy matching Frappe Desk's `locals[cdt][cdn]` lookup pattern in child-table
 * scripts (`const row = locals[cdt][cdn];`).
 */
export function createLocalsProxy(): Record<string, Record<string, Record<string, unknown>>> {
  return new Proxy({} as Record<string, Record<string, Record<string, unknown>>>, {
    get(_target, cdtProp) {
      if (typeof cdtProp !== 'string') return undefined;
      return new Proxy({} as Record<string, Record<string, unknown>>, {
        get(_inner, cdnProp) {
          if (typeof cdnProp !== 'string' || !activeController) return undefined;
          if (activeController.doctype === cdtProp && activeController.docname === cdnProp) {
            return activeController.doc as Record<string, unknown>;
          }
          const match = findChildTableRow(activeController, cdtProp, cdnProp);
          return match?.row;
        },
      });
    },
  });
}

/**
 * Live `cur_frm` Proxy forwarding property reads to whichever form's hook is currently active.
 */
export function createCurFrmProxy(): FrmProxy {
  return new Proxy({} as FrmProxy, {
    get(_target, prop) {
      if (!activeFrmProxy) return undefined;
      return (activeFrmProxy as unknown as Record<PropertyKey, unknown>)[prop];
    },
  });
}
