/**
 * Per-form Reactive `frm` Adapter bridging Frappe Desk `ScriptManager`, `cur_frm`,
 * `frm.cscript`, and `frappe.ui.form.on` hooks onto Vyogo Desk's `FormController`
 * and Zustand `formStore`.
 */

import type { StoreApi } from 'zustand';
import type { DocField, DocTypeMeta, Document, FormController } from '../../core/types';
import { FormRegistry } from '../../core/registry/FormRegistry';
import type { FormState } from '../../store/formStore';
import { getChildRowCdn } from '../scripts/scriptContext';
import { evaluateDeskScript } from './bootLoader';
import { deskExtendCscript } from './deskGlobals';
import {
  attachJqMethods,
  clearDoctypeHandlers,
  getLocalsStore,
  getOrCreateFrappeRuntime,
  registerDocTypeMeta,
  setActiveDeskFrm,
  getActiveDeskFrm,
  type ActiveFrmHandle,
} from './frappeGlobal';

export interface DeskGridFieldProxy {
  df: DocField;
  get_query?: (...args: unknown[]) => unknown;
  $wrapper: unknown;
}

export interface DeskGridProxy {
  df: DocField;
  meta?: DocTypeMeta;
  docfields: DocField[];
  get_field: (fieldname: string) => DeskGridFieldProxy | undefined;
  fields_map: Record<string, DeskGridFieldProxy>;
  get_selected_children: () => Record<string, unknown>[];
  refresh: () => void;
  reset_grid: () => void;
  refresh_row: (docname?: string) => void;
  update_docfield_property: (fieldname: string, prop: keyof DocField, value: unknown) => void;
  set_column_disp: (fieldnames: string | string[], show: boolean) => void;
  toggle_display: (fieldnames: string | string[], show: boolean) => void;
  toggle_reqd: (fieldname: string, reqd: boolean) => void;
  toggle_enable: (fieldname: string, enable: boolean) => void;
}

export interface DeskFrmFieldProxy {
  df: DocField;
  $wrapper: unknown;
  wrapper: unknown;
  row: { wrapper: unknown };
  grid?: DeskGridProxy;
  get_field?: (fieldname: string) => DeskGridFieldProxy | undefined;
  get_value: () => unknown;
  set_value: (val: unknown) => Promise<void>;
  get_query?: (...args: unknown[]) => unknown;
  set_query?: (query: unknown) => void;
  refresh: () => void;
}

export interface DeskFrmAdapter extends ActiveFrmHandle {
  script_manager: {
    frm: DeskFrmAdapter;
    make: (ControllerClass: new (opts: { frm: DeskFrmAdapter }) => unknown) => void;
    setup: () => void;
    trigger: (eventName: string, doctype?: string, name?: string) => Promise<void>;
    has_handler: (eventName: string) => boolean;
    has_handlers: (eventName: string, doctype?: string) => boolean;
    copy_from_first_row: (parentfield: string, currentRow: Record<string, unknown>, fieldnames: string | string[]) => void;
    validate_and_trigger_fetch?: () => void;
  };
  selected_doc?: Record<string, unknown>;
  fields: DocField[];
  fields_dict: Record<string, DeskFrmFieldProxy>;
  docstatus: number;
  perm: Record<string, number>[];
  __isalreadysetup: boolean;
  page: {
    btn_primary: Record<string, unknown>;
    btn_secondary: Record<string, unknown>;
    current_view_name: string;
    set_primary_action: (label: string, fn: () => void) => void;
    set_secondary_action: (label: string, fn: () => void) => void;
    clear_primary_action: () => void;
    clear_secondary_action: () => void;
    set_indicator: (label: string, color?: string) => void;
    clear_indicator: () => void;
    set_inner_btn_group_as_primary: (label: string) => void;
    add_inner_button: (label: string, fn: () => void, group?: string) => void;
    remove_inner_button: (label: string, group?: string) => void;
    change_inner_button_type: (label: string, group?: string, type?: string) => void;
    add_menu_item: (label: string, fn: () => void) => void;
    add_action_item: (label: string, fn: () => void) => void;
    clear_inner_button: () => void;
    clear_menu: () => void;
    hide_icon_group: () => void;
    set_title: (title: string, color?: string) => void;
    set_title_sub: (txt: string) => void;
  };
  dashboard: {
    stats_area: Record<string, unknown>;
    stats_area_row: Record<string, unknown>;
    add_indicator: (label: string, color?: string) => void;
    set_headline: (html: string, color?: string) => void;
    set_headline_alert: (text: string, color?: string) => void;
    clear_headline: () => void;
    add_progress: (title: string, percent: unknown, message?: string) => unknown;
    show_progress: (title: string, percent: unknown, message?: string) => unknown;
    hide_progress: () => void;
    add_section: (html?: string, heading?: string) => unknown;
    add_comment: (text: string, alertClass?: string, permanent?: boolean) => void;
    clear_comment: () => void;
    render_graph: (args?: unknown) => void;
    show: () => void;
    hide: () => void;
    refresh: () => void;
    reset: () => void;
  };
  get_selected: () => Record<string, string[]>;
  is_new: () => number;
  is_dirty: () => boolean;
  dirty: () => void;
  get_value: (fieldname: string) => unknown;
  set_value: (
    fieldnameOrDict: string | Record<string, unknown>,
    value?: unknown,
    skipDirtyTrigger?: boolean,
  ) => Promise<void>;
  get_doc: () => Record<string, unknown>;
  get_field: (fieldname: string) => DeskFrmFieldProxy | undefined;
  get_docfield: (fieldname: string, childFieldname?: string) => DocField | undefined;
  set_df_property: (
    fieldname: string,
    prop: keyof DocField,
    value: unknown,
    docname?: string,
    tableFieldname?: string,
  ) => void;
  toggle_display: (fieldnames: string | string[], show: boolean) => void;
  toggle_reqd: (fieldnames: string | string[], reqd: boolean) => void;
  toggle_enable: (fieldnames: string | string[], enable: boolean) => void;
  set_intro: (message: string | null, color?: string) => void;
  set_read_only: () => void;
  disable_save: () => void;
  enable_save: () => void;
  add_custom_button: (label: string, action: () => void, group?: string) => void;
  remove_custom_button: (label: string, group?: string) => void;
  clear_custom_buttons: () => void;
  add_child: (tableField: string, values?: Record<string, unknown>, idx?: number) => Record<string, unknown>;
  clear_table: (tableField: string) => void;
  set_query: (fieldname: string, opt1?: unknown, opt2?: unknown) => void;
  add_fetch: (linkField: string, sourceField: string, targetField: string) => void;
  set_currency_labels: (fieldsList: string[], currency: string, parentfield?: string) => void;
  set_indicator_formatter: (fieldname: string, formatter: (doc: Record<string, unknown>) => string) => void;
  call: (
    methodOrOpts: string | { method: string; args?: Record<string, unknown>; callback?: (r: { message: unknown; docs?: unknown[] }) => void; freeze?: boolean },
    args?: Record<string, unknown>,
    callback?: (r: { message: unknown; docs?: unknown[] }) => void,
  ) => Promise<unknown>;
  trigger: (eventName: string, cdt?: string, cdn?: string) => Promise<void>;
  save: (saveAction?: string) => Promise<void>;
  savesubmitted: () => Promise<void>;
  reload_doc: () => Promise<void>;
  refresh: (docname?: string) => Promise<void>;
  refresh_header: () => void;
  get_perm: (permlevel?: number, accessType?: string) => boolean;
  has_perm: (ptype: string) => boolean;
  email_doc: () => void;
  print_doc: () => void;
  syncWorkingDocFromStore: (draft: Document) => void;
  flushToStore: (markDirty?: boolean) => void;
  runLifecycleEvent: (event: 'onload' | 'onload_post_render' | 'refresh' | 'validate' | 'before_save' | 'after_save' | 'before_submit' | 'after_submit' | 'before_cancel' | 'after_cancel', options?: { markDirty?: boolean }) => Promise<boolean>;
  dispose: () => void;
}

interface FetchMapping {
  linkField: string;
  linkDoctype: string;
  sourceField: string;
  targetField: string;
  fetchIfEmpty: boolean;
}

function createNoopJqWrapper() {
  const jq = (globalThis as Record<string, unknown>).$ as ((sel?: unknown) => unknown) | undefined;
  return jq ? jq() : { length: 0 };
}

export function createDeskFrmAdapter(
  controller: FormController & { submit?: () => Promise<void>; cancel?: () => Promise<void> },
  store: StoreApi<FormState>,
): DeskFrmAdapter {
  const frappe = getOrCreateFrappeRuntime();
  const locals = getLocalsStore();
  const meta = controller.meta;
  const childMetas = store.getState().childMetas ?? {};
  registerDocTypeMeta(meta, childMetas);

  let workingDoc: Record<string, unknown> = {
    ...store.getState().draft,
    doctype: meta.name,
  };
  let dirtyExplicitlyCalled = false;
  let flushQueued = false;
  let isFlushing = false;
  const activeTriggers = new Set<string>();
  const registeredButtonDisposers: (() => void)[] = [];
  const fetchMappings: FetchMapping[] = [];
  const fetchRegisteredKeys = new Set<string>();

  const tableFieldMetas = (meta.fields ?? []).filter(
    (f) => f.fieldtype === 'Table' || f.fieldtype === 'Table MultiSelect',
  );

  // Desk always guarantees child table arrays exist on `frm.doc` (even for prefilled/mapped docs).
  for (const tf of tableFieldMetas) {
    if (!Array.isArray(workingDoc[tf.fieldname])) {
      workingDoc[tf.fieldname] = [];
    }
  }

  function syncLocalsReferences(): void {
    const dt = meta.name;
    const dn = String(workingDoc.name ?? controller.docname ?? '');
    if (!locals[dt]) locals[dt] = {};
    if (dn) {
      locals[dt][dn] = workingDoc;
    }

    for (const tf of tableFieldMetas) {
      const childDt = tf.options;
      if (!childDt) continue;
      const rows = workingDoc[tf.fieldname];
      if (!Array.isArray(rows)) continue;
      if (!locals[childDt]) locals[childDt] = {};
      rows.forEach((rawRow, idx) => {
        if (!rawRow || typeof rawRow !== 'object') return;
        const row = rawRow as Record<string, unknown>;
        if (!row.doctype) row.doctype = childDt;
        const cdn = getChildRowCdn(row, idx);
        locals[childDt][cdn] = row;
      });
    }
  }

  function syncWorkingDocFromStore(draft: Document): void {
    const next: Record<string, unknown> = {
      ...draft,
      doctype: meta.name,
    };
    for (const key of Object.keys(workingDoc)) {
      if (!(key in next)) {
        delete workingDoc[key];
      }
    }
    for (const [k, v] of Object.entries(next)) {
      if (Array.isArray(v)) {
        workingDoc[k] = v.map((row) =>
          row && typeof row === 'object' ? { ...(row as Record<string, unknown>) } : row,
        );
      } else {
        workingDoc[k] = v;
      }
    }
    syncLocalsReferences();
  }

  function flushToStore(markDirty?: boolean): void {
    isFlushing = true;
    try {
      syncLocalsReferences();
      store.getState().syncFromScript(workingDoc as Document, markDirty);
    } finally {
      isFlushing = false;
    }
  }

  function scheduleFlush(markDirty?: boolean): void {
    if (flushQueued) return;
    flushQueued = true;
    queueMicrotask(() => {
      flushQueued = false;
      flushToStore(markDirty);
    });
  }

  function findRow(
    cdt: string,
    cdn: string,
  ): { tableField: string; rows: Record<string, unknown>[]; rowIndex: number; row: Record<string, unknown> } | null {
    for (const tf of tableFieldMetas) {
      if (tf.options !== cdt) continue;
      const rows = workingDoc[tf.fieldname];
      if (!Array.isArray(rows)) continue;
      const typedRows = rows as Record<string, unknown>[];
      const idx = typedRows.findIndex((r, i) => getChildRowCdn(r, i) === cdn || r.name === cdn);
      if (idx >= 0) {
        return { tableField: tf.fieldname, rows: typedRows, rowIndex: idx, row: typedRows[idx] };
      }
    }
    return null;
  }

  const fieldsDict: Record<string, DeskFrmFieldProxy> = {};

  function applyQueryOverride(fieldname: string, queryResolver: unknown): void {
    if (typeof queryResolver === 'function') {
      try {
        const result = (queryResolver as (doc: Record<string, unknown>) => unknown)(workingDoc);
        if (result && typeof result === 'object' && 'filters' in result) {
          controller.set_df_property(
            fieldname as never,
            'link_filters' as keyof DocField,
            (result as { filters: unknown }).filters as never,
          );
        }
      } catch {
        // Query callback may depend on fields not yet populated
      }
    } else if (queryResolver && typeof queryResolver === 'object' && 'filters' in queryResolver) {
      controller.set_df_property(
        fieldname as never,
        'link_filters' as keyof DocField,
        (queryResolver as { filters: unknown }).filters as never,
      );
    }
  }

  function buildFieldsDict(): void {
    for (const df of meta.fields ?? []) {
      let queryFn: ((...args: unknown[]) => unknown) | undefined;
      const proxy: DeskFrmFieldProxy = {
        df,
        $wrapper: createNoopJqWrapper(),
        wrapper: createNoopJqWrapper(),
        row: { wrapper: createNoopJqWrapper() },
        get_value: () => workingDoc[df.fieldname],
        set_value: (val: unknown) => adapter.set_value(df.fieldname, val),
        refresh: () => flushToStore(),
        set_query: (query: unknown) => adapter.set_query(df.fieldname, query),
        get get_query() {
          return queryFn;
        },
        set get_query(val: ((...args: unknown[]) => unknown) | undefined) {
          queryFn = val;
          if (val !== undefined) {
            applyQueryOverride(df.fieldname, val);
          }
        },
      };

      if ((df.fieldtype === 'Table' || df.fieldtype === 'Table MultiSelect') && df.options) {
        const childMeta =
          childMetas[df.options] ??
          (locals.DocType?.[df.options] as unknown as DocTypeMeta | undefined);
        const childFieldMap: Record<string, DeskGridFieldProxy> = {};
        for (const cdf of childMeta?.fields ?? []) {
          childFieldMap[cdf.fieldname] = {
            df: cdf,
            $wrapper: createNoopJqWrapper(),
          };
        }
        const getOrCreateChildField = (fn: string): DeskGridFieldProxy => {
          if (!childFieldMap[fn]) {
            // Some ERPNext DocType scripts assign `grid.get_field("optional_field").get_query = ...`
            // unconditionally even when that field isn't on the child DocType schema.
            childFieldMap[fn] = {
              df: { fieldname: fn, fieldtype: 'Data' },
              $wrapper: createNoopJqWrapper(),
            };
          }
          return childFieldMap[fn];
        };
        const gridProxy: DeskGridProxy = {
          df,
          meta: childMeta,
          docfields: childMeta?.fields ?? [],
          fields_map: childFieldMap,
          get_field: getOrCreateChildField,
          get_selected_children: () => [],
          refresh: () => flushToStore(),
          reset_grid: () => flushToStore(),
          refresh_row: () => flushToStore(),
          update_docfield_property: (fn: string, prop: keyof DocField, value: unknown) => {
            const target = childFieldMap[fn];
            if (target) {
              (target.df as unknown as Record<string, unknown>)[prop] = value;
            }
          },
          set_column_disp: () => undefined,
          toggle_display: (fn: string | string[], show: boolean) => {
            const list = Array.isArray(fn) ? fn : [fn];
            for (const f of list) {
              const target = childFieldMap[f];
              if (target) target.df.hidden = !show;
            }
          },
          toggle_reqd: (fn: string, reqd: boolean) => {
            const target = childFieldMap[fn];
            if (target) target.df.reqd = reqd;
          },
          toggle_enable: (fn: string, enable: boolean) => {
            const target = childFieldMap[fn];
            if (target) target.df.read_only = !enable;
          },
        };
        proxy.grid = gridProxy;
        proxy.get_field = getOrCreateChildField;
      }

      fieldsDict[df.fieldname] = proxy;
    }
  }

  async function runFetchForLink(targetCdt: string, targetCdn: string, linkField: string, linkValue: unknown): Promise<void> {
    if (!linkValue || typeof linkValue !== 'string') return;
    const matching = fetchMappings.filter((m) => m.linkField === linkField);
    if (matching.length === 0) return;

    const targetRow = targetCdt === meta.name ? workingDoc : findRow(targetCdt, targetCdn)?.row;
    if (!targetRow) return;

    const byDoctype = new Map<string, FetchMapping[]>();
    for (const m of matching) {
      if (m.fetchIfEmpty && targetRow[m.targetField] !== undefined && targetRow[m.targetField] !== null && targetRow[m.targetField] !== '') {
        continue;
      }
      const list = byDoctype.get(m.linkDoctype) ?? [];
      list.push(m);
      byDoctype.set(m.linkDoctype, list);
    }

    for (const [linkDt, list] of byDoctype.entries()) {
      const sourceFields = Array.from(new Set(list.map((m) => m.sourceField)));
      const res = (await frappe.db.get_value(linkDt, linkValue, sourceFields)) as
        | { message?: Record<string, unknown> }
        | undefined;
      const fetched = res?.message;
      if (!fetched) continue;

      const patch: Record<string, unknown> = {};
      for (const m of list) {
        if (m.sourceField in fetched && !Object.is(targetRow[m.targetField], fetched[m.sourceField])) {
          patch[m.targetField] = fetched[m.sourceField];
        }
      }
      if (Object.keys(patch).length > 0) {
        await adapter._setModelValue!(targetCdt, targetCdn, patch);
      }
    }
  }

  function addFetchInternal(linkField: string, sourceField: string, targetField: string, linkDoctypeOverride?: string, fetchIfEmpty = false): void {
    const key = `${linkField}::${sourceField}::${targetField}`;
    if (fetchRegisteredKeys.has(key)) return;
    const linkDf = meta.fields?.find((f) => f.fieldname === linkField);
    const linkDoctype = linkDoctypeOverride ?? linkDf?.options;
    if (!linkDoctype) return;
    fetchRegisteredKeys.add(key);
    fetchMappings.push({
      linkField,
      linkDoctype,
      sourceField,
      targetField,
      fetchIfEmpty,
    });
  }

  function setupAddFetch(): void {
    for (const df of meta.fields ?? []) {
      if (df.fetch_from && typeof df.fetch_from === 'string' && df.fetch_from.includes('.')) {
        const [linkField, sourceField] = df.fetch_from.split('.');
        if (linkField && sourceField) {
          addFetchInternal(
            linkField,
            sourceField,
            df.fieldname,
            undefined,
            Boolean((df as unknown as { fetch_if_empty?: unknown }).fetch_if_empty),
          );
        }
      }
    }
  }

  async function triggerHandlers(eventName: string, doctypeArg?: string, nameArg?: string): Promise<void> {
    const cdt = doctypeArg ?? meta.name;
    const cdn = nameArg ?? String(workingDoc.name ?? controller.docname ?? '');
    const triggerKey = `${cdt}::${cdn}::${eventName}`;

    // Allow lifecycle events or child triggers unless exact same (cdt, cdn, event) is already on stack
    if (activeTriggers.has(triggerKey)) return;
    activeTriggers.add(triggerKey);
    setActiveDeskFrm(adapter);
    adapter.selected_doc =
      cdt === meta.name ? workingDoc : findRow(cdt, cdn)?.row ?? locals[cdt]?.[cdn];

    try {
      const promises: Promise<unknown>[] = [];

      // 1. New-style handlers (`frappe.ui.form.on` + wildcard `*`)
      const handlers = frappe.ui.form.get_handlers(cdt, eventName);
      for (const entry of handlers) {
        try {
          const result = entry.fn(adapter, cdt, cdn);
          if (result && typeof (result as Promise<unknown>).then === 'function') {
            promises.push(result as Promise<unknown>);
          }
        } catch (err) {
          console.warn(`[DeskRuntime] ${cdt}.${eventName} handler failed:`, err);
        }
      }

      // 2. Old-style controller / cscript handlers (`extend_cscript` / `script_manager.make`)
      for (const fnKey of [eventName, `custom_${eventName}`]) {
        const cscriptFn = adapter.cscript[fnKey];
        if (typeof cscriptFn === 'function') {
          try {
            const result = (cscriptFn as (...args: unknown[]) => unknown).call(
              adapter.cscript,
              workingDoc,
              cdt,
              cdn,
            );
            if (result && typeof (result as Promise<unknown>).then === 'function') {
              promises.push(result as Promise<unknown>);
            }
          } catch (err) {
            console.warn(`[DeskRuntime] cscript.${fnKey} (${cdt}) failed:`, err);
          }
        }
      }

      // 3. Auto fetch_from on link field changes
      if (cdt === meta.name && eventName in workingDoc) {
        void runFetchForLink(cdt, cdn, eventName, workingDoc[eventName]);
      }

      // Flush synchronous mutations immediately to React store
      flushToStore(dirtyExplicitlyCalled ? true : undefined);

      if (promises.length > 0) {
        await Promise.allSettled(promises);
        flushToStore(dirtyExplicitlyCalled ? true : undefined);
      }
    } finally {
      activeTriggers.delete(triggerKey);
    }
  }

  const adapter: DeskFrmAdapter = {
    get doctype() {
      return meta.name;
    },
    get docname() {
      return String(workingDoc.name ?? controller.docname ?? '');
    },
    get doc() {
      return workingDoc;
    },
    meta,
    cscript: {},
    events: new Proxy<Record<string, unknown>>(
      {},
      {
        get(target, prop) {
          if (typeof prop === 'string') {
            if (prop in target) return target[prop];
            return (...args: unknown[]) => {
              const handlers = frappe.ui.form.get_handlers(meta.name, prop);
              let last: unknown;
              for (const entry of handlers) {
                try {
                  last = entry.fn(...(args.length > 0 ? args : [adapter]));
                } catch (err) {
                  console.warn(`[DeskRuntime] events.${prop} (${meta.name}) failed:`, err);
                }
              }
              return last;
            };
          }
          return undefined;
        },
        set(target, prop, value) {
          if (typeof prop === 'string') {
            target[prop] = value;
          }
          return true;
        },
      },
    ),
    fields: meta.fields ?? [],
    fields_dict: fieldsDict,
    get docstatus() {
      return Number(workingDoc.docstatus ?? 0);
    },
    perm: [{ read: 1, write: 1, create: 1, submit: 1, cancel: 1, amend: 1 }],
    __isalreadysetup: false,

    script_manager: {
      get frm() {
        return adapter;
      },
      make(ControllerClass) {
        if (typeof ControllerClass !== 'function') return;
        const instance = new ControllerClass({ frm: adapter });
        adapter.cscript = deskExtendCscript(adapter.cscript, instance);
      },
      setup() {
        if (adapter.__isalreadysetup) return;
        adapter.__isalreadysetup = true;
        setActiveDeskFrm(adapter);
        clearDoctypeHandlers(meta.name);
        if (meta.__js) {
          evaluateDeskScript(meta.__js, `${meta.name}.__js`, 'doctype_js', meta.name);
        }
        if (meta.__custom_js) {
          evaluateDeskScript(meta.__custom_js, `${meta.name}.__custom_js`, 'doctype_js', meta.name);
        }
        setupAddFetch();
        void triggerHandlers('setup', meta.name, adapter.docname);
      },
      trigger: triggerHandlers,
      has_handler(eventName: string) {
        return frappe.ui.form.get_handlers(meta.name, eventName).length > 0;
      },
      has_handlers(eventName: string, doctypeArg?: string) {
        const dt = doctypeArg ?? meta.name;
        return (
          frappe.ui.form.get_handlers(dt, eventName).length > 0 ||
          typeof adapter.cscript[eventName] === 'function' ||
          typeof adapter.cscript[`custom_${eventName}`] === 'function'
        );
      },
      copy_from_first_row(parentfield: string, currentRow: Record<string, unknown>, fieldnames: string | string[]) {
        const rows = workingDoc[parentfield];
        if (!Array.isArray(rows) || rows.length <= 1 || rows[0] === currentRow) return;
        const firstRow = rows[0] as Record<string, unknown>;
        const list = Array.isArray(fieldnames) ? fieldnames : [fieldnames];
        const cdt = String(currentRow.doctype ?? '');
        const cdn = String(currentRow.name ?? '');
        for (const fn of list) {
          if (cdt && cdn) {
            void frappe.model.set_value(cdt, cdn, fn, firstRow[fn]);
          } else {
            currentRow[fn] = firstRow[fn];
          }
        }
      },
    },

    page: {
      btn_primary: createNoopJqWrapper() as Record<string, unknown>,
      btn_secondary: createNoopJqWrapper() as Record<string, unknown>,
      current_view_name: 'main',
      set_primary_action: () => undefined,
      set_secondary_action: () => undefined,
      clear_primary_action: () => undefined,
      clear_secondary_action: () => undefined,
      set_indicator: () => undefined,
      clear_indicator: () => undefined,
      set_inner_btn_group_as_primary: () => undefined,
      add_inner_button: (label, fn, group) => adapter.add_custom_button(label, fn, group),
      remove_inner_button: (label, group) => adapter.remove_custom_button(label, group),
      change_inner_button_type: () => undefined,
      add_menu_item: (label, fn) => adapter.add_custom_button(label, fn, 'Actions'),
      add_action_item: (label, fn) => adapter.add_custom_button(label, fn, 'Actions'),
      clear_inner_button: () => adapter.clear_custom_buttons(),
      clear_menu: () => undefined,
      hide_icon_group: () => undefined,
      set_title: () => undefined,
      set_title_sub: () => undefined,
    },

    dashboard: {
      stats_area: createNoopJqWrapper() as Record<string, unknown>,
      stats_area_row: createNoopJqWrapper() as Record<string, unknown>,
      add_indicator: () => undefined,
      set_headline: (html, color) => adapter.set_intro(html ? String(html).replace(/<[^>]*>/g, ' ').trim() : null, color),
      set_headline_alert: (text, color) => adapter.set_intro(text, color),
      clear_headline: () => adapter.set_intro(null),
      add_progress: () => createNoopJqWrapper(),
      show_progress: () => createNoopJqWrapper(),
      hide_progress: () => undefined,
      add_section: () => createNoopJqWrapper(),
      add_comment: (text, alertClass) => adapter.set_intro(text ? String(text).replace(/<[^>]*>/g, ' ').trim() : null, alertClass),
      clear_comment: () => adapter.set_intro(null),
      render_graph: () => undefined,
      show: () => undefined,
      hide: () => undefined,
      refresh: () => undefined,
      reset: () => adapter.set_intro(null),
    },

    get_selected() {
      const selected: Record<string, string[]> = {};
      for (const tf of tableFieldMetas) {
        const rows = workingDoc[tf.fieldname];
        if (!Array.isArray(rows)) continue;
        const checked = (rows as Record<string, unknown>[])
          .filter((r) => Boolean(r.__checked))
          .map((r) => String(r.name ?? ''))
          .filter(Boolean);
        if (checked.length > 0) {
          selected[tf.fieldname] = checked;
        }
      }
      return selected;
    },

    is_new() {
      return workingDoc.__islocal || !workingDoc.creation ? 1 : 0;
    },

    is_dirty() {
      return store.getState().isDirty || dirtyExplicitlyCalled;
    },

    dirty() {
      dirtyExplicitlyCalled = true;
    },

    get_value(fieldname: string) {
      return workingDoc[fieldname];
    },

    async set_value(fieldnameOrDict, valueArg, skipDirtyTrigger) {
      const updates: Record<string, unknown> =
        typeof fieldnameOrDict === 'string'
          ? { [fieldnameOrDict]: valueArg }
          : fieldnameOrDict && typeof fieldnameOrDict === 'object'
            ? fieldnameOrDict
            : {};

      const changedKeys: string[] = [];
      for (const [k, v] of Object.entries(updates)) {
        if (Object.is(workingDoc[k], v)) continue;
        workingDoc[k] = v;
        changedKeys.push(k);
      }

      if (changedKeys.length === 0) return;

      dirtyExplicitlyCalled = true;
      flushToStore(true);

      if (!skipDirtyTrigger) {
        for (const key of changedKeys) {
          await triggerHandlers(key, meta.name, adapter.docname);
        }
      }
    },

    get_doc() {
      return workingDoc;
    },

    get_field(fieldname: string) {
      return fieldsDict[fieldname];
    },

    get_docfield(fieldname: string, childFieldname?: string) {
      if (childFieldname) {
        const childDt = fieldsDict[fieldname]?.df.options;
        if (childDt) {
          return frappe.meta.get_docfield(childDt, childFieldname);
        }
      }
      return frappe.meta.get_docfield(meta.name, fieldname, adapter.docname);
    },

    set_df_property(fieldname, prop, value, _docname, _tableFieldname) {
      controller.set_df_property(fieldname as never, prop as never, value as never);
      const fp = fieldsDict[fieldname];
      if (fp) {
        (fp.df as unknown as Record<string, unknown>)[prop] = value;
      }
    },

    toggle_display(fieldnames, show) {
      const list = Array.isArray(fieldnames) ? fieldnames : [fieldnames];
      for (const fn of list) {
        controller.set_df_property(fn as never, 'hidden' as never, (!show) as never);
      }
    },

    toggle_reqd(fieldnames, reqd) {
      const list = Array.isArray(fieldnames) ? fieldnames : [fieldnames];
      for (const fn of list) {
        controller.set_df_property(fn as never, 'reqd' as never, reqd as never);
      }
    },

    toggle_enable(fieldnames, enable) {
      const list = Array.isArray(fieldnames) ? fieldnames : [fieldnames];
      for (const fn of list) {
        controller.set_df_property(fn as never, 'read_only' as never, (!enable) as never);
      }
    },

    set_intro(message, color) {
      controller.set_intro?.(message, color);
    },

    set_read_only() {
      controller.set_save_disabled?.(true);
    },

    disable_save() {
      controller.set_save_disabled?.(true);
    },

    enable_save() {
      controller.set_save_disabled?.(false);
    },

    add_custom_button(label, action, group) {
      const disposer = FormRegistry.addButton(meta.name, {
        label,
        group,
        onClick: () => {
          setActiveDeskFrm(adapter);
          action();
        },
      });
      registeredButtonDisposers.push(disposer);
    },

    remove_custom_button(label, group) {
      FormRegistry.removeButton(meta.name, label, group);
    },

    clear_custom_buttons() {
      while (registeredButtonDisposers.length > 0) {
        const d = registeredButtonDisposers.pop();
        d?.();
      }
      FormRegistry.clearButtons(meta.name);
    },

    add_child(tableField, values, idx) {
      const tf = meta.fields?.find((f) => f.fieldname === tableField);
      const childDt = tf?.options ?? tableField;
      const row = frappe.model.add_child(workingDoc, childDt, tableField, idx);
      if (values && typeof values === 'object') {
        Object.assign(row, values);
      }
      dirtyExplicitlyCalled = true;
      flushToStore(true);
      return row;
    },

    clear_table(tableField) {
      workingDoc[tableField] = [];
      dirtyExplicitlyCalled = true;
      flushToStore(true);
    },

    set_query(fieldname: string, opt1?: unknown, opt2?: unknown) {
      // 3-arg form: frm.set_query(childField, tableField, queryFn)
      if (typeof opt1 === 'string' && opt2 !== undefined) {
        const tableProxy = fieldsDict[opt1];
        const childProxy = tableProxy?.grid?.get_field(fieldname);
        if (childProxy) {
          childProxy.get_query = typeof opt2 === 'function'
            ? (opt2 as (...args: unknown[]) => unknown)
            : () => opt2;
        }
        return;
      }

      // 2-arg form: frm.set_query(fieldname, queryOrFn)
      const queryResolver = opt1;
      const fp = fieldsDict[fieldname];
      if (fp) {
        fp.get_query = typeof queryResolver === 'function'
          ? (queryResolver as (...args: unknown[]) => unknown)
          : () => queryResolver;
      } else {
        applyQueryOverride(fieldname, queryResolver);
      }
    },

    add_fetch(linkField, sourceField, targetField) {
      addFetchInternal(linkField, sourceField, targetField);
    },

    set_currency_labels(fieldsList, _currency, parentfield) {
      if (!Array.isArray(fieldsList)) return;
      if (parentfield && fieldsDict[parentfield]?.grid) {
        const grid = fieldsDict[parentfield].grid;
        for (const fn of fieldsList) {
          const cf = grid?.get_field(fn);
          if (cf) {
            cf.df = { ...cf.df };
          }
        }
      }
    },

    set_indicator_formatter() {
      // Child-row indicator styling handled declaratively in React components
    },

    call(methodOrOpts, argsArg, callbackArg) {
      const opts =
        typeof methodOrOpts === 'string'
          ? { method: methodOrOpts, args: argsArg, callback: callbackArg }
          : { ...methodOrOpts };

      return attachJqMethods(
        frappe
          .call({
            ...opts,
            doc: workingDoc,
          })
          .then((res) => {
            flushToStore();
            return res;
          }),
      );
    },

    trigger: triggerHandlers,

    async save(saveAction?: string) {
      if (saveAction === 'Submit' && controller.submit) {
        await controller.submit();
      } else if (saveAction === 'Cancel' && controller.cancel) {
        await controller.cancel();
      } else {
        await controller.save();
      }
    },

    async savesubmitted() {
      await controller.save();
    },

    async reload_doc() {
      await controller.reload();
    },

    async refresh() {
      flushToStore(dirtyExplicitlyCalled ? true : undefined);
      await triggerHandlers('refresh', meta.name, adapter.docname);
    },

    refresh_field(fieldname: string, cdn?: string, _parentfield?: string) {
      if (cdn) {
        syncLocalsReferences();
      }
      // Always flush workingDoc mutations to React when a script calls refresh_field
      void fieldname;
      flushToStore(dirtyExplicitlyCalled ? true : undefined);
    },

    refresh_fields() {
      flushToStore(dirtyExplicitlyCalled ? true : undefined);
    },

    refresh_header() {
      flushToStore(dirtyExplicitlyCalled ? true : undefined);
    },

    get_perm: () => true,
    has_perm: () => true,
    email_doc: () => undefined,
    print_doc: () => {
      frappe.set_route(`/doctype/${encodeURIComponent(meta.name)}/print/${encodeURIComponent(adapter.docname)}`);
    },

    _syncFromModel(docs: Record<string, unknown>[]) {
      for (const doc of docs) {
        const matchesActive =
          doc.doctype === meta.name &&
          (String(doc.name ?? '') === adapter.docname || (!doc.name && Boolean(workingDoc.__islocal)));
        if (matchesActive) {
          const prevName = adapter.docname;
          const wasLocal = workingDoc.__islocal;
          Object.assign(workingDoc, doc);
          if (wasLocal) {
            workingDoc.name = prevName;
            workingDoc.__islocal = wasLocal;
          }
          // Keep every table field guaranteed to be an array after mapping
          for (const tf of tableFieldMetas) {
            if (!Array.isArray(workingDoc[tf.fieldname])) {
              workingDoc[tf.fieldname] = [];
            }
          }
          syncLocalsReferences();
          dirtyExplicitlyCalled = true;
          flushToStore(true);
          break;
        }
      }
    },

    async _setModelValue(cdt, cdn, fieldnameOrDict, valueArg) {
      const updates: Record<string, unknown> =
        typeof fieldnameOrDict === 'string'
          ? { [fieldnameOrDict]: valueArg }
          : fieldnameOrDict && typeof fieldnameOrDict === 'object'
            ? fieldnameOrDict
            : {};

      if (cdt === meta.name && (cdn === adapter.docname || !cdn)) {
        await adapter.set_value(updates);
        return;
      }

      const match = findRow(cdt, cdn);
      const targetRow = match?.row ?? locals[cdt]?.[cdn];
      if (!targetRow) return;

      const changedKeys: string[] = [];
      for (const [k, v] of Object.entries(updates)) {
        if (Object.is(targetRow[k], v)) continue;
        targetRow[k] = v;
        changedKeys.push(k);
      }

      if (changedKeys.length === 0) return;

      dirtyExplicitlyCalled = true;
      flushToStore(true);

      for (const key of changedKeys) {
        await triggerHandlers(key, cdt, cdn);
      }
    },

    _getModelValue(cdt, cdn, fieldname) {
      if (cdt === meta.name && cdn === adapter.docname) {
        return workingDoc[fieldname];
      }
      return findRow(cdt, cdn)?.row[fieldname] ?? locals[cdt]?.[cdn]?.[fieldname];
    },

    _scheduleFlush: scheduleFlush,

    syncWorkingDocFromStore,
    flushToStore,

    async runLifecycleEvent(event, options) {
      frappe.validated = true;
      setActiveDeskFrm(adapter);
      dirtyExplicitlyCalled = Boolean(options?.markDirty);
      await triggerHandlers(event, meta.name, adapter.docname);
      flushToStore(dirtyExplicitlyCalled ? true : options?.markDirty);
      return Boolean(frappe.validated);
    },

    dispose() {
      unsubscribeStore();
      while (registeredButtonDisposers.length > 0) {
        const d = registeredButtonDisposers.pop();
        d?.();
      }
      if (getActiveDeskFrm() === adapter) {
        setActiveDeskFrm(null);
      }
    },
  };

  const unsubscribeStore = store.subscribe((state) => {
    if (!isFlushing) {
      syncWorkingDocFromStore(state.draft);
    }
  });

  adapter.cscript.frm = adapter;
  buildFieldsDict();
  syncLocalsReferences();
  return adapter;
}
