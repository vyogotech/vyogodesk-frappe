// frappeProxy — the `frappe.*` surface classic Client Scripts call at the top level and inside
// hooks. Preserves the fail-loudly Proxy pattern for unsupported members while covering the
// real-world Frappe Desk Client Script API (options-object `frappe.call`, `frappe.db.*`,
// `frappe.model.*`, `frappe.datetime`, `frappe.utils`, `frappe.set_route`, `frappe.listview_settings`,
// `frappe.msgprint`, `frappe.show_alert`, `frappe.confirm`, `frappe.throw`, `frappe.ui.form.on`).

import type { ClientScriptHooks, FormController } from '../../core/types';
import { registerClientScript } from '../../core/registry/ScriptRegistry';
import { getFrappeClient } from '../api/client';
import { toast } from '../../hooks/use-toast';
import { createFrmProxy } from './frmProxy';
import {
  deskCint,
  deskCstr,
  deskDatetime,
  deskFlt,
  findChildTableRow,
  getActiveScriptController,
  getListViewSettingsStore,
  getScriptSessionUser,
  navigateDeskRoute,
  setActiveScriptForm,
  type ListViewClientSettings,
} from './scriptContext';

export interface FrappeCallOptions {
  method: string;
  args?: Record<string, unknown>;
  callback?: (response: { message: unknown }) => void;
  error?: (err: unknown) => void;
  always?: () => void;
  freeze?: boolean;
  freeze_message?: string;
}

export interface FrappeMsgprintOptions {
  title?: string;
  message: string;
  indicator?: string;
}

export interface FrappeProxy {
  call(methodOrOpts: string | FrappeCallOptions, args?: Record<string, unknown>): Promise<unknown>;
  db: {
    get_value(
      doctype: string,
      filtersOrName: string | Record<string, unknown>,
      fieldname: string | string[],
      callback?: (r: Record<string, unknown> | undefined) => void
    ): Promise<unknown>;
    get_single_value(doctype: string, fieldname: string): Promise<unknown>;
    get_list(doctype: string, options?: Record<string, unknown>): Promise<unknown[]>;
    get_doc(doctype: string, name: string): Promise<Record<string, unknown>>;
    set_value(doctype: string, name: string, fieldname: string | Record<string, unknown>, value?: unknown): Promise<unknown>;
    count(doctype: string, options?: { filters?: unknown }): Promise<number | null>;
    exists(doctype: string, name: string): Promise<boolean>;
  };
  model: {
    set_value(
      cdt: string,
      cdn: string,
      fieldnameOrValues: string | Record<string, unknown>,
      value?: unknown
    ): Promise<void>;
    get_value(cdt: string, cdn: string, fieldname: string): unknown;
  };
  datetime: typeof deskDatetime;
  utils: {
    flt: typeof deskFlt;
    cint: typeof deskCint;
    cstr: typeof deskCstr;
  };
  session: {
    readonly user: string;
  };
  listview_settings: Record<string, ListViewClientSettings>;
  msgprint(msg: string | FrappeMsgprintOptions, title?: string): void;
  show_alert(msg: string | FrappeMsgprintOptions, seconds?: number): void;
  confirm(message: string, ifYes?: () => void, ifNo?: () => void): boolean;
  set_route(...args: unknown[]): void;
  throw(msg: string): never;
  ui: {
    form: {
      on(doctype: string, hooks: Record<string, unknown>): () => void;
    };
  };
}

function wrapClassicHooks(hooks: Record<string, unknown>, scriptName: string): ClientScriptHooks {
  const wrapped: ClientScriptHooks = {};
  for (const [hookName, fn] of Object.entries(hooks)) {
    if (typeof fn !== 'function') continue;
    wrapped[hookName] = (realFrm: FormController, ...rest: unknown[]) => {
      const frmProxy = createFrmProxy(realFrm, scriptName);
      setActiveScriptForm(realFrm, frmProxy);
      return fn(frmProxy, ...rest);
    };
  }
  return wrapped;
}

function normalizeMessage(msg: string | FrappeMsgprintOptions, fallbackTitle: string): {
  title: string;
  description: string;
  variant?: 'destructive';
} {
  if (typeof msg === 'object' && msg !== null) {
    const isError = msg.indicator === 'red' || msg.indicator === 'error';
    return {
      title: msg.title || fallbackTitle,
      description: String(msg.message ?? ''),
      variant: isError ? 'destructive' : undefined,
    };
  }
  return { title: fallbackTitle, description: String(msg ?? '') };
}

const SUPPORTED_FRAPPE_MEMBERS =
  'call, db, model, datetime, utils, session, listview_settings, msgprint, show_alert, confirm, set_route, throw, ui.form.on';

/**
 * Builds the `frappe` global a classic Client Script body executes against.
 */
export function createFrappeProxy(scriptName: string): FrappeProxy {
  const db: FrappeProxy['db'] = {
    get_value: async (doctype, filtersOrName, fieldname, callback) => {
      const result = await getFrappeClient().call<Record<string, unknown> | undefined>(
        'frappe.client.get_value',
        { doctype, filters: filtersOrName, fieldname }
      );
      if (callback) {
        callback(result);
        return { message: result };
      }
      if (typeof fieldname === 'string') {
        return result ? result[fieldname] : undefined;
      }
      return { message: result ?? {} };
    },

    get_single_value: async (doctype, fieldname) => {
      return getFrappeClient().call('frappe.client.get_single_value', { doctype, field: fieldname });
    },

    get_list: async (doctype, options = {}) => {
      const result = await getFrappeClient().call<unknown[]>('frappe.client.get_list', {
        doctype,
        ...options,
      });
      return Array.isArray(result) ? result : [];
    },

    get_doc: async (doctype, name) => {
      const { doc } = await getFrappeClient().getDoc(doctype, name);
      return doc;
    },

    set_value: async (doctype, name, fieldname, value) => {
      return getFrappeClient().call('frappe.client.set_value', {
        doctype,
        name,
        fieldname,
        ...(value !== undefined ? { value } : {}),
      });
    },

    count: async (doctype, options = {}) => {
      return getFrappeClient().getCount({
        doctype,
        filters: options.filters as never,
      });
    },

    exists: async (doctype, name) => {
      const res = await getFrappeClient().call<Record<string, unknown> | undefined>(
        'frappe.client.get_value',
        { doctype, filters: name, fieldname: 'name' }
      );
      return Boolean(res && res.name);
    },
  };

  const model: FrappeProxy['model'] = {
    set_value: async (cdt, cdn, fieldnameOrValues, value) => {
      const controller = getActiveScriptController();
      if (!controller) return;

      const patch: Record<string, unknown> =
        typeof fieldnameOrValues === 'object' && fieldnameOrValues !== null
          ? fieldnameOrValues
          : { [fieldnameOrValues]: value };

      if (controller.doctype === cdt && controller.docname === cdn) {
        for (const [k, v] of Object.entries(patch)) {
          await controller.set_value(k as never, v as never);
        }
        return;
      }

      const match = findChildTableRow(controller, cdt, cdn);
      if (!match) return;
      const nextRows = [...match.rows];
      nextRows[match.rowIndex] = { ...match.row, ...patch };
      await controller.set_value(match.tableFieldname as never, nextRows as never);
    },

    get_value: (cdt, cdn, fieldname) => {
      const controller = getActiveScriptController();
      if (!controller) return undefined;
      if (controller.doctype === cdt && controller.docname === cdn) {
        return controller.get_value(fieldname as never);
      }
      const match = findChildTableRow(controller, cdt, cdn);
      return match?.row[fieldname];
    },
  };

  const session = {
    get user() {
      return getScriptSessionUser();
    },
  };

  const utils = {
    flt: deskFlt,
    cint: deskCint,
    cstr: deskCstr,
  };

  const proxy = new Proxy({} as FrappeProxy, {
    get(_target, prop) {
      switch (prop) {
        case 'call':
          return async (
            methodOrOpts: string | FrappeCallOptions,
            args: Record<string, unknown> = {}
          ) => {
            if (typeof methodOrOpts === 'object' && methodOrOpts !== null) {
              const opts = methodOrOpts;
              try {
                const message = await getFrappeClient().call(opts.method, opts.args ?? {});
                const wrapped = { message };
                opts.callback?.(wrapped);
                return wrapped;
              } catch (err) {
                opts.error?.(err);
                throw err;
              } finally {
                opts.always?.();
              }
            }
            return getFrappeClient().call(methodOrOpts, args);
          };
        case 'db':
          return db;
        case 'model':
          return model;
        case 'datetime':
          return deskDatetime;
        case 'utils':
          return utils;
        case 'session':
          return session;
        case 'listview_settings':
          return getListViewSettingsStore();
        case 'msgprint':
          return (msg: string | FrappeMsgprintOptions, title?: string) => {
            const payload = normalizeMessage(msg, title || 'Message');
            toast(payload);
          };
        case 'show_alert':
          return (msg: string | FrappeMsgprintOptions) => {
            const payload = normalizeMessage(msg, 'Notice');
            toast(payload);
          };
        case 'confirm':
          return (message: string, ifYes?: () => void, ifNo?: () => void) => {
            const accepted = typeof window !== 'undefined' ? window.confirm(message) : true;
            if (accepted) ifYes?.();
            else ifNo?.();
            return accepted;
          };
        case 'set_route':
          return (...args: unknown[]) => navigateDeskRoute(args);
        case 'throw':
          return (msg: string): never => {
            toast({ title: 'Error', description: msg, variant: 'destructive' });
            throw new Error(msg);
          };
        case 'ui':
          return {
            form: {
              on: (doctype: string, hooks: Record<string, unknown>) =>
                registerClientScript({ doctype, name: scriptName, hooks: wrapClassicHooks(hooks, scriptName) }),
            },
          };
        default:
          throw new Error(
            `[Client Script "${scriptName}"] frappe.${String(prop)} is not supported by the ` +
              `compatibility layer. Supported members: ${SUPPORTED_FRAPPE_MEMBERS}.`
          );
      }
    },
    set(_target, prop) {
      throw new Error(`[Client Script "${scriptName}"] frappe.${String(prop)} cannot be assigned directly.`);
    },
  });

  return proxy;
}
