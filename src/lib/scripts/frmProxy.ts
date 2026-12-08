// frmProxy — wraps a real FormController so that classic, server-stored "Client Script"
// JavaScript (`frappe.ui.form.on('DocType', { validate(frm) {...} })`) can call `frm.*` the
// way it does against Frappe Desk.
//
// Design: a `Proxy` over an empty object — anything not implemented throws loudly, naming
// both the script and the missing member, rather than silently returning `undefined`.
//
// `frm.doc` is a live getter reading `controller.doc` fresh on every access.

import type { DocField, Document, FormController } from '../../core/types';
import { FormRegistry } from '../../core/registry/FormRegistry';
import { getFrappeClient } from '../api/client';

export interface FrmCallOptions {
  method: string;
  doc?: Document;
  args?: Record<string, unknown>;
  callback?: (response: { message: unknown }) => void;
  error?: (err: unknown) => void;
  always?: () => void;
}

export interface FrmFieldDictEntry {
  readonly df: DocField;
  set_value(value: unknown): Promise<void>;
}

/** The `frm.*` surface exposed to classic Client Scripts. */
export interface FrmProxy {
  readonly doc: Document;
  readonly doctype: string;
  readonly docname: string;
  readonly meta: FormController['meta'];
  readonly fields_dict: Record<string, FrmFieldDictEntry>;
  readonly dashboard: {
    set_headline(message: string, color?: string): void;
    clear_headline(): void;
    add_indicator(label: string, color?: string): void;
  };
  is_new(): boolean;
  is_dirty(): boolean;
  set_value(fieldnameOrValues: string | Record<string, unknown>, value?: unknown): Promise<void>;
  get_value(fieldname: string): unknown;
  set_df_property(fieldname: string, property: keyof DocField, value: unknown): void;
  toggle_display(fieldname: string | string[], show: boolean): void;
  toggle_reqd(fieldname: string | string[], reqd: boolean): void;
  toggle_read_only(fieldname: string | string[], read_only: boolean): void;
  add_custom_button(label: string, handler: (frm: FrmProxy) => void, group?: string): void;
  remove_custom_button(label: string, group?: string): void;
  clear_custom_buttons(): void;
  set_query(
    fieldname: string,
    childTableOrFilters: string | unknown,
    filtersOrFn?: unknown
  ): void;
  set_intro(message: string | null, color?: string): void;
  refresh_field(fieldname?: string): void;
  refresh_fields(): void;
  reload_doc(): Promise<void>;
  trigger(event: string, ...args: unknown[]): void;
  enable_save(): void;
  disable_save(): void;
  save(): Promise<void>;
  call(methodOrOpts: string | FrmCallOptions, args?: Record<string, unknown>): Promise<unknown>;
  add_child(tablefieldname: string, values?: Record<string, unknown>): Record<string, unknown>;
  clear_table(tablefieldname: string): void;
}

type HandlerMap = {
  [K in keyof Omit<FrmProxy, 'doc' | 'doctype' | 'docname' | 'meta' | 'fields_dict' | 'dashboard'>]: FrmProxy[K];
};

function asFieldList(fieldname: string | string[]): string[] {
  return Array.isArray(fieldname) ? fieldname : [fieldname];
}

function buildFieldsDict(controller: FormController): Record<string, FrmFieldDictEntry> {
  const dict: Record<string, FrmFieldDictEntry> = {};
  for (const df of controller.meta?.fields ?? []) {
    dict[df.fieldname] = {
      df,
      set_value: (val: unknown) => controller.set_value(df.fieldname as never, val as never),
    };
  }
  return dict;
}

function buildHandlers(controller: FormController, getProxy: () => FrmProxy): HandlerMap {
  return {
    is_new: () => Boolean(controller.is_new || controller.doc.__islocal),

    is_dirty: () => Boolean(controller.is_dirty),

    set_value: async (fieldnameOrValues, value) => {
      if (fieldnameOrValues && typeof fieldnameOrValues === 'object' && !Array.isArray(fieldnameOrValues)) {
        for (const [key, val] of Object.entries(fieldnameOrValues)) {
          await controller.set_value(key as never, val as never);
        }
        return;
      }
      await controller.set_value(fieldnameOrValues as never, value as never);
    },

    get_value: (fieldname) => controller.get_value(fieldname as never),

    set_df_property: (fieldname, property, value) => controller.set_df_property(fieldname, property, value),

    toggle_display: (fieldname, show) => {
      for (const f of asFieldList(fieldname)) controller.toggle_display(f, show);
    },

    toggle_reqd: (fieldname, reqd) => {
      for (const f of asFieldList(fieldname)) controller.toggle_reqd(f, reqd);
    },

    toggle_read_only: (fieldname, read_only) => {
      for (const f of asFieldList(fieldname)) controller.toggle_read_only(f, read_only);
    },

    add_custom_button: (label, handler, group) => {
      FormRegistry.addButton(controller.doctype, {
        label,
        group,
        onClick: () => handler(getProxy()),
      });
    },

    remove_custom_button: (label, group) => {
      FormRegistry.removeButton(controller.doctype, label, group);
    },

    clear_custom_buttons: () => {
      FormRegistry.clearButtons(controller.doctype);
    },

    // Supports both 2-arg parent field `frm.set_query('customer', fn)` and 3-arg child-table
    // field `frm.set_query('item_code', 'items', fn)` (stored under `items.item_code`).
    set_query: (fieldname, childTableOrFilters, filtersOrFn) => {
      if (typeof childTableOrFilters === 'string' && filtersOrFn !== undefined) {
        controller.set_df_property(`${childTableOrFilters}.${fieldname}`, 'link_filters', filtersOrFn);
      } else {
        controller.set_df_property(fieldname, 'link_filters', childTableOrFilters);
      }
    },

    set_intro: (message, color) => {
      controller.set_intro?.(message, color);
    },

    refresh_field: () => {
      // Zustand subscribers re-render automatically on store mutations.
    },

    refresh_fields: () => {
      controller.refresh_fields();
    },

    reload_doc: () => controller.reload(),

    trigger: (event, ...args) => {
      controller.trigger(event, ...args);
    },

    enable_save: () => {
      controller.set_save_disabled?.(false);
    },

    disable_save: () => {
      controller.set_save_disabled?.(true);
    },

    save: () => controller.save(),

    call: async (methodOrOpts, args = {}) => {
      if (typeof methodOrOpts === 'object' && methodOrOpts !== null) {
        const opts = methodOrOpts;
        try {
          const message = await getFrappeClient().call(opts.method, {
            ...(opts.args ?? {}),
            doc: opts.doc ?? controller.doc,
          });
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
      return getFrappeClient().call(methodOrOpts, { ...args, doc: controller.doc });
    },

    // Child rows must NEVER get a fabricated `name` — real Frappe relies on `__islocal: 1`
    // until saved. Any `name` passed in `values` is explicitly stripped.
    add_child: (tablefieldname, values = {}) => {
      const field = controller.meta.fields.find((f) => f.fieldname === tablefieldname);
      const childDoctype = field?.options;
      const table = ((controller.get_value(tablefieldname as never) as unknown[] | undefined) ?? []) as Record<
        string,
        unknown
      >[];

      const { name: _discardedFakeName, ...rest } = values;
      void _discardedFakeName;
      const newRow: Record<string, unknown> = {
        ...rest,
        doctype: childDoctype,
        parent: controller.docname,
        parentfield: tablefieldname,
        parenttype: controller.doctype,
        __islocal: 1,
        idx: table.length + 1,
      };

      controller.set_value(tablefieldname as never, [...table, newRow] as never);
      return newRow;
    },

    clear_table: (tablefieldname) => {
      controller.set_value(tablefieldname as never, [] as never);
    },
  };
}

const SUPPORTED_MEMBERS_MSG =
  'doc, doctype, docname, meta, fields_dict, dashboard, is_new, is_dirty, set_value, get_value, ' +
  'set_df_property, toggle_display, toggle_reqd, toggle_read_only, add_custom_button, ' +
  'remove_custom_button, clear_custom_buttons, set_query, set_intro, refresh_field, refresh_fields, ' +
  'reload_doc, trigger, enable_save, disable_save, save, call, add_child, clear_table';

/**
 * Wraps `controller` in the classic `frm.*` surface. Unsupported member access throws loudly
 * naming both `scriptName` and the missing member.
 */
export function createFrmProxy(controller: FormController, scriptName: string): FrmProxy {
  const proxyHolder: { current: FrmProxy | null } = { current: null };
  const handlers = buildHandlers(controller, () => proxyHolder.current!);
  const dashboard = {
    set_headline: (message: string, color?: string) => controller.set_intro?.(message, color),
    clear_headline: () => controller.set_intro?.(null),
    add_indicator: (_label: string, _color?: string) => {
      // Non-blocking indicator no-op (avoids crashing scripts that annotate dashboard badges)
    },
  };

  const proxy: FrmProxy = new Proxy({} as FrmProxy, {
    get(_target, prop) {
      if (prop === 'doc') return controller.doc;
      if (prop === 'doctype') return controller.doctype;
      if (prop === 'docname') return controller.docname;
      if (prop === 'meta') return controller.meta;
      if (prop === 'dashboard') return dashboard;
      if (prop === 'fields_dict') return buildFieldsDict(controller);

      if (typeof prop === 'string' && Object.prototype.hasOwnProperty.call(handlers, prop)) {
        return handlers[prop as keyof HandlerMap];
      }

      throw new Error(
        `[Client Script "${scriptName}"] frm.${String(prop)} is not supported by the compatibility ` +
          `layer. Supported members: ${SUPPORTED_MEMBERS_MSG}.`
      );
    },
    set(_target, prop) {
      throw new Error(
        `[Client Script "${scriptName}"] frm.${String(prop)} cannot be assigned directly — use ` +
          `frm.set_value() (or the matching frm.* method) instead.`
      );
    },
  });

  proxyHolder.current = proxy;
  return proxy;
}
