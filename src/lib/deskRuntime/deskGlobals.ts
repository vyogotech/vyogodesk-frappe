/**
 * Global utility functions expected in window scope by Frappe & ERPNext Desk bundles
 * (`erpnext.bundle.js`, `taxes_and_totals.js`, `transaction.js`, `sales_invoice.js`,
 * `script_manager.js`).
 */

import { deskCint, deskCstr, deskFlt, deskTranslate } from '../scripts/scriptContext';

export interface DeskMoment {
  _d: Date;
  format(fmt?: string): string;
  add(amount: number | string | Record<string, number>, unit?: string): DeskMoment;
  subtract(amount: number | string | Record<string, number>, unit?: string): DeskMoment;
  diff(other: unknown, unit?: string, precise?: boolean): number;
  isBefore(other: unknown, unit?: string): boolean;
  isAfter(other: unknown, unit?: string): boolean;
  isSame(other: unknown, unit?: string): boolean;
  isSameOrBefore(other: unknown, unit?: string): boolean;
  isSameOrAfter(other: unknown, unit?: string): boolean;
  startOf(unit: string): DeskMoment;
  endOf(unit: string): DeskMoment;
  toDate(): Date;
  valueOf(): number;
  unix(): number;
  year(val?: number): number | DeskMoment;
  month(val?: number): number | DeskMoment;
  date(val?: number): number | DeskMoment;
  day(): number;
  hour(val?: number): number | DeskMoment;
  minute(val?: number): number | DeskMoment;
  second(val?: number): number | DeskMoment;
  clone(): DeskMoment;
  isValid(): boolean;
  toISOString(): string;
}

export interface DeskRuntimeAccessors {
  getActiveFrm: () => {
    doc?: Record<string, unknown>;
    doctype?: string;
    refresh_field?: (fn: string, cdn?: string, pf?: string) => void;
    toggle_display?: (fn: string | string[], show: boolean) => void;
  } | null;
  getMessages: () => Record<string, string>;
  getSysDefaults: () => Record<string, unknown>;
  getDocField: (doctype: string, fieldname: string, docname?: string) => Record<string, unknown> | undefined;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function pad2(n: number): string {
  return String(Math.floor(Math.abs(n))).padStart(2, '0');
}

function parseToDate(input?: unknown): Date {
  if (input === undefined || input === null || input === '') return new Date();
  if (input instanceof Date) return new Date(input.getTime());
  if (typeof input === 'object' && input !== null && '_d' in input && (input as { _d: unknown })._d instanceof Date) {
    return new Date(((input as { _d: Date })._d).getTime());
  }
  if (typeof input === 'number') return new Date(input);
  const str = String(input).trim();
  const ymd = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
  if (ymd) {
    return new Date(
      Number(ymd[1]),
      Number(ymd[2]) - 1,
      Number(ymd[3]),
      ymd[4] ? Number(ymd[4]) : 0,
      ymd[5] ? Number(ymd[5]) : 0,
      ymd[6] ? Number(ymd[6]) : 0,
    );
  }
  const dmy = str.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (dmy) {
    return new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
  }
  return new Date(str);
}

function normalizeMomentUnit(unit?: string): string {
  const u = (unit ?? 'days').toLowerCase();
  if (u === 'y' || u === 'year' || u === 'years') return 'years';
  if (u === 'm' || u === 'month' || u === 'months') return 'months';
  if (u === 'w' || u === 'week' || u === 'weeks') return 'weeks';
  if (u === 'd' || u === 'day' || u === 'days') return 'days';
  if (u === 'h' || u === 'hour' || u === 'hours') return 'hours';
  if (u === 'min' || u === 'minute' || u === 'minutes') return 'minutes';
  if (u === 's' || u === 'second' || u === 'seconds') return 'seconds';
  if (u === 'ms' || u === 'millisecond' || u === 'milliseconds') return 'milliseconds';
  return 'days';
}

function createMomentWrapper(input?: unknown): DeskMoment {
  const d = parseToDate(input);

  const api: DeskMoment = {
    _d: d,
    isValid: () => !Number.isNaN(d.getTime()),
    toDate: () => new Date(d.getTime()),
    valueOf: () => d.getTime(),
    unix: () => Math.floor(d.getTime() / 1000),
    toISOString: () => d.toISOString(),
    clone: () => createMomentWrapper(d),
    day: () => d.getDay(),
    year(val?: number) {
      if (val === undefined) return d.getFullYear();
      d.setFullYear(val);
      return api;
    },
    month(val?: number) {
      if (val === undefined) return d.getMonth();
      d.setMonth(val);
      return api;
    },
    date(val?: number) {
      if (val === undefined) return d.getDate();
      d.setDate(val);
      return api;
    },
    hour(val?: number) {
      if (val === undefined) return d.getHours();
      d.setHours(val);
      return api;
    },
    minute(val?: number) {
      if (val === undefined) return d.getMinutes();
      d.setMinutes(val);
      return api;
    },
    second(val?: number) {
      if (val === undefined) return d.getSeconds();
      d.setSeconds(val);
      return api;
    },
    format(fmt = 'YYYY-MM-DD') {
      if (Number.isNaN(d.getTime())) return 'Invalid date';
      const tokens: Record<string, string> = {
        YYYY: String(d.getFullYear()),
        YY: String(d.getFullYear()).slice(-2),
        MMMM: MONTH_NAMES[d.getMonth()],
        MMM: MONTH_SHORT[d.getMonth()],
        MM: pad2(d.getMonth() + 1),
        M: String(d.getMonth() + 1),
        DD: pad2(d.getDate()),
        D: String(d.getDate()),
        dddd: DAY_NAMES[d.getDay()],
        ddd: DAY_SHORT[d.getDay()],
        HH: pad2(d.getHours()),
        H: String(d.getHours()),
        mm: pad2(d.getMinutes()),
        m: String(d.getMinutes()),
        ss: pad2(d.getSeconds()),
        s: String(d.getSeconds()),
      };
      return fmt.replace(/YYYY|YY|MMMM|MMM|MM|M|DD|D|dddd|ddd|HH|H|mm|m|ss|s/g, (m) => tokens[m] ?? m);
    },
    add(amount, unit) {
      if (typeof amount === 'object' && amount !== null) {
        for (const [k, v] of Object.entries(amount)) {
          api.add(v, k);
        }
        return api;
      }
      const n = Number(amount) || 0;
      const norm = normalizeMomentUnit(unit);
      if (norm === 'years') d.setFullYear(d.getFullYear() + n);
      else if (norm === 'months') d.setMonth(d.getMonth() + n);
      else if (norm === 'weeks') d.setDate(d.getDate() + n * 7);
      else if (norm === 'days') d.setDate(d.getDate() + n);
      else if (norm === 'hours') d.setHours(d.getHours() + n);
      else if (norm === 'minutes') d.setMinutes(d.getMinutes() + n);
      else if (norm === 'seconds') d.setSeconds(d.getSeconds() + n);
      else if (norm === 'milliseconds') d.setTime(d.getTime() + n);
      return api;
    },
    subtract(amount, unit) {
      if (typeof amount === 'object' && amount !== null) {
        for (const [k, v] of Object.entries(amount)) {
          api.subtract(v, k);
        }
        return api;
      }
      return api.add(-(Number(amount) || 0), unit);
    },
    diff(other, unit = 'milliseconds', precise = false) {
      const otherDate = parseToDate(other);
      const msDiff = d.getTime() - otherDate.getTime();
      const norm = normalizeMomentUnit(unit);
      let raw = msDiff;
      if (norm === 'seconds') raw = msDiff / 1000;
      else if (norm === 'minutes') raw = msDiff / (1000 * 60);
      else if (norm === 'hours') raw = msDiff / (1000 * 60 * 60);
      else if (norm === 'days') raw = msDiff / (1000 * 60 * 60 * 24);
      else if (norm === 'weeks') raw = msDiff / (1000 * 60 * 60 * 24 * 7);
      else if (norm === 'months') {
        raw = (d.getFullYear() - otherDate.getFullYear()) * 12 + (d.getMonth() - otherDate.getMonth());
      } else if (norm === 'years') {
        raw = d.getFullYear() - otherDate.getFullYear();
      }
      return precise ? raw : raw < 0 ? Math.ceil(raw) : Math.floor(raw);
    },
    startOf(unit) {
      const norm = normalizeMomentUnit(unit);
      if (norm === 'years') d.setMonth(0, 1);
      if (norm === 'years' || norm === 'months') {
        if (norm === 'months') d.setDate(1);
        d.setHours(0, 0, 0, 0);
      } else if (norm === 'weeks') {
        d.setDate(d.getDate() - d.getDay());
        d.setHours(0, 0, 0, 0);
      } else if (norm === 'days') {
        d.setHours(0, 0, 0, 0);
      } else if (norm === 'hours') {
        d.setMinutes(0, 0, 0);
      } else if (norm === 'minutes') {
        d.setSeconds(0, 0);
      }
      return api;
    },
    endOf(unit) {
      const norm = normalizeMomentUnit(unit);
      if (norm === 'years') {
        d.setMonth(11, 31);
        d.setHours(23, 59, 59, 999);
      } else if (norm === 'months') {
        d.setMonth(d.getMonth() + 1, 0);
        d.setHours(23, 59, 59, 999);
      } else if (norm === 'weeks') {
        d.setDate(d.getDate() + (6 - d.getDay()));
        d.setHours(23, 59, 59, 999);
      } else if (norm === 'days') {
        d.setHours(23, 59, 59, 999);
      } else if (norm === 'hours') {
        d.setMinutes(59, 59, 999);
      } else if (norm === 'minutes') {
        d.setSeconds(59, 999);
      }
      return api;
    },
    isBefore(other, unit) {
      if (unit) {
        return api.clone().startOf(unit).valueOf() < createMomentWrapper(other).startOf(unit).valueOf();
      }
      return d.getTime() < parseToDate(other).getTime();
    },
    isAfter(other, unit) {
      if (unit) {
        return api.clone().startOf(unit).valueOf() > createMomentWrapper(other).startOf(unit).valueOf();
      }
      return d.getTime() > parseToDate(other).getTime();
    },
    isSame(other, unit) {
      if (unit) {
        return api.clone().startOf(unit).valueOf() === createMomentWrapper(other).startOf(unit).valueOf();
      }
      return d.getTime() === parseToDate(other).getTime();
    },
    isSameOrBefore(other, unit) {
      return api.isSame(other, unit) || api.isBefore(other, unit);
    },
    isSameOrAfter(other, unit) {
      return api.isSame(other, unit) || api.isAfter(other, unit);
    },
  };

  return api;
}

export interface DeskMomentFn {
  (input?: unknown, _format?: string): DeskMoment;
  utc: (input?: unknown) => DeskMoment;
  defaultFormat: string;
}

export const deskMoment: DeskMomentFn = Object.assign(
  (input?: unknown) => createMomentWrapper(input),
  {
    utc: (input?: unknown) => createMomentWrapper(input),
    defaultFormat: 'YYYY-MM-DD',
  },
);

export function roundNumber(num: unknown, precision = 0): number {
  const n = deskFlt(num);
  const p = deskCint(precision);
  if (p <= 0) return Math.round(n);
  const factor = Math.pow(10, p);
  const sign = n < 0 ? -1 : 1;
  return (sign * Math.round(Math.abs(n) * factor + 1e-12)) / factor;
}

export function roundBasedOnSmallestCurrencyFraction(
  number: unknown,
  currency?: string,
  decimals?: number,
): number {
  const n = deskFlt(number);
  const prec = decimals !== undefined && decimals !== null ? deskCint(decimals) : 2;
  const g = globalThis as Record<string, unknown>;
  const locals = g.locals as Record<string, Record<string, Record<string, unknown>>> | undefined;
  const currencyDoc = currency ? locals?.[':Currency']?.[currency] : undefined;
  const fraction = deskFlt(currencyDoc?.smallest_currency_fraction_value);
  if (!fraction) {
    return roundNumber(n, prec);
  }
  const inverse = 1 / fraction;
  const rounded = Math.round(n * inverse) / inverse;
  return roundNumber(rounded, prec);
}

export function deskExtendCscript(
  cscript: Record<string, unknown>,
  controllerObj: unknown,
): Record<string, unknown> {
  if (!cscript || typeof cscript !== 'object' || !controllerObj || typeof controllerObj !== 'object') {
    return cscript;
  }

  // Collect prototype chain from controller instance up to Object.prototype so ES6 class
  // controller methods (SalesInvoiceController -> SellingController -> TransactionController -> TaxesAndTotals)
  // are copied in base-to-subclass order onto `cscript`.
  const chain: object[] = [];
  let cursor: object | null = controllerObj as object;
  while (cursor && cursor !== Object.prototype) {
    chain.push(cursor);
    cursor = Object.getPrototypeOf(cursor);
  }

  for (let i = chain.length - 1; i >= 0; i -= 1) {
    const layer = chain[i];
    for (const key of Object.getOwnPropertyNames(layer)) {
      if (key === 'constructor' || key === '__proto__') continue;
      const descriptor = Object.getOwnPropertyDescriptor(layer, key);
      if (!descriptor) continue;
      if (typeof descriptor.value === 'function') {
        cscript[key] = descriptor.value;
      } else if ('value' in descriptor && descriptor.value !== undefined) {
        cscript[key] = descriptor.value;
      }
    }
  }

  return cscript;
}

export function installDeskGlobals(
  accessors: DeskRuntimeAccessors,
  target: Record<string, unknown> = globalThis as Record<string, unknown>,
): void {
  const translateFn = (txt: string, replace?: unknown[]): string => {
    const messages = accessors.getMessages();
    const translated = messages[txt] ?? txt;
    return deskTranslate(translated, replace);
  };

  const precisionFn = (fieldname: string, doc?: Record<string, unknown>): number => {
    const effectiveDoc = doc ?? accessors.getActiveFrm()?.doc;
    const doctype = (effectiveDoc?.doctype as string | undefined) ?? accessors.getActiveFrm()?.doctype;
    const df = doctype ? accessors.getDocField(doctype, fieldname, effectiveDoc?.name as string | undefined) : undefined;
    if (df && df.precision !== undefined && df.precision !== null && df.precision !== '') {
      return deskCint(df.precision);
    }
    const sysdefaults = accessors.getSysDefaults();
    const fieldtype = String(df?.fieldtype ?? '');
    if (fieldtype === 'Float') {
      const fp = sysdefaults.float_precision;
      if (fp !== undefined && fp !== null && fp !== '') return deskCint(fp);
      return 3;
    }
    const cp = sysdefaults.currency_precision;
    if (cp !== undefined && cp !== null && cp !== '') return deskCint(cp);
    return 2;
  };

  const fltFn = (val: unknown, prec?: number): number => {
    const num = deskFlt(val);
    if (prec === undefined || prec === null) return num;
    return roundNumber(num, prec);
  };

  const formatNumberFn = (val: unknown, _format?: string, decimals?: number): string => {
    const prec = decimals ?? 2;
    const num = fltFn(val, prec);
    return num.toLocaleString('en-US', {
      minimumFractionDigits: prec,
      maximumFractionDigits: prec,
    });
  };

  const formatCurrencyFn = (val: unknown, currency?: string, decimals?: number): string => {
    const formatted = formatNumberFn(val, undefined, decimals ?? 2);
    return currency ? `${currency} ${formatted}` : formatted;
  };

  const inListFn = (list: unknown, item: unknown): boolean => {
    return Array.isArray(list) ? list.includes(item) : false;
  };

  const hasCommonFn = (arr1: unknown, arr2: unknown): boolean => {
    if (!Array.isArray(arr1) || !Array.isArray(arr2)) return false;
    const set2 = new Set(arr2);
    return arr1.some((x) => set2.has(x));
  };

  const copyDictFn = <T extends Record<string, unknown>>(obj: T): T => {
    if (!obj || typeof obj !== 'object') return obj;
    return { ...obj };
  };

  const keysFn = (obj: unknown): string[] => {
    return obj && typeof obj === 'object' ? Object.keys(obj as Record<string, unknown>) : [];
  };

  const isNullFn = (val: unknown): boolean => {
    return val === null || val === undefined || val === '';
  };

  const replFn = (str: unknown, dict?: Record<string, unknown>): string => {
    if (!str) return '';
    let out = String(str);
    if (dict && typeof dict === 'object') {
      for (const [k, v] of Object.entries(dict)) {
        out = out.replace(new RegExp(`%\\(${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\)s`, 'g'), String(v ?? ''));
      }
    }
    return out;
  };

  const refreshFieldFn = (fieldname: string, cdn?: string, parentfield?: string): void => {
    const frm = accessors.getActiveFrm();
    frm?.refresh_field?.(fieldname, cdn, parentfield);
  };

  const hideFieldFn = (fieldname: string | string[]): void => {
    accessors.getActiveFrm()?.toggle_display?.(fieldname, false);
  };

  const unhideFieldFn = (fieldname: string | string[]): void => {
    accessors.getActiveFrm()?.toggle_display?.(fieldname, true);
  };

  target.__ = translateFn;
  target.flt = fltFn;
  target.cint = deskCint;
  target.cstr = deskCstr;
  target.roundNumber = roundNumber;
  target.precision = precisionFn;
  target.in_list = inListFn;
  target.has_common = hasCommonFn;
  target.copy_dict = copyDictFn;
  target.keys = keysFn;
  target.is_null = isNullFn;
  target.repl = replFn;
  target.format_number = formatNumberFn;
  target.format_currency = formatCurrencyFn;
  target.round_based_on_smallest_currency_fraction = roundBasedOnSmallestCurrencyFraction;
  target.get_number_format_info = () => ({ decimal_str: '.', group_sep: ',', precision: 2 });
  target.extend_cscript = deskExtendCscript;
  target.refresh_field = refreshFieldFn;
  target.hide_field = hideFieldFn;
  target.unhide_field = unhideFieldFn;
  if (!target.moment) {
    target.moment = deskMoment;
  }
}
