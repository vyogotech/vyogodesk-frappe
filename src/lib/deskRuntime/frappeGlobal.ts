/**
 * Core headless `window.frappe` runtime shared across Forms, Child Tables, Lists,
 * Calendars, Reports, and Dialogs.
 *
 * Implements the Frappe Desk namespaces and APIs required by app bundles (`erpnext.bundle.js`),
 * `ScriptManager`, `meta.__js`, `meta.__list_js`, `meta.__calendar_js`, and `frappe.query_reports`.
 */

import type { DocField, DocTypeMeta, Document, FrappeFilter } from '../../core/types';
import { getFrappeClient } from '../api/client';
import { withCsrfHeader } from '../api/csrf';
import { getFrappeApp } from '../frappe';
import { toast } from '../../hooks/use-toast';
import { setPermissionSession } from '../perm/evaluate';
import {
  deskCint,
  deskCstr,
  deskDatetime,
  deskFlt,
  deskTranslate,
  getListViewSettingsStore,
  getScriptSessionUser,
  navigateDeskRoute,
  resolveDeskRoute,
  type ListViewClientSettings,
} from '../scripts/scriptContext';
import { installJQueryShim } from './jqueryShim';
import { deskExtendCscript, deskMoment, installDeskGlobals, roundNumber } from './deskGlobals';
import { createDeskDialog, type DeskDialogInstance, type DeskDialogOptions } from './dialogBridge';
import {
  createDeskMultiSelectDialog,
  type DeskMultiSelectDialogInstance,
  type DeskMultiSelectDialogOptions,
} from './multiSelectDialogBridge';

export type HandlerSource = 'bundle' | 'doctype_js' | 'client_script';

export interface ActiveFrmHandle {
  doctype: string;
  docname: string;
  doc: Record<string, unknown>;
  meta?: DocTypeMeta;
  cscript: Record<string, unknown>;
  events: Record<string, unknown>;
  refresh_field: (fieldname: string, cdn?: string, parentfield?: string) => void;
  refresh_fields: (fieldnames?: string | string[]) => void;
  _syncFromModel?: (docs: Record<string, unknown>[]) => void;
  _setModelValue?: (
    cdt: string,
    cdn: string,
    fieldnameOrDict: string | Record<string, unknown>,
    value?: unknown,
  ) => Promise<void>;
  _getModelValue?: (cdt: string, cdn: string, fieldname: string) => unknown;
  _scheduleFlush?: (markDirty?: boolean) => void;
}

interface RegisteredHandlerEntry {
  source: HandlerSource;
  ownerDoctype?: string;
  fn: (...args: unknown[]) => unknown;
}

type HandlerMap = Record<string, Record<string, RegisteredHandlerEntry[]>>;

export interface DeskBootPayload {
  user?: {
    name?: string;
    full_name?: string;
    roles?: string[];
    can_create?: string[];
    in_create?: string[];
    can_read?: string[];
    can_write?: string[];
    can_delete?: string[];
    defaults?: Record<string, unknown>;
    [key: string]: unknown;
  };
  sysdefaults?: Record<string, unknown>;
  versions?: Record<string, { version?: string; title?: string; branch?: string }>;
  user_info?: Record<string, { fullname?: string; image?: string }>;
  assets_json?: Record<string, string>;
  __messages?: Record<string, string>;
  docs?: unknown[];
  party_account_types?: Record<string, string>;
  [key: string]: unknown;
}

export interface FrappeCallOpts {
  method: string;
  args?: Record<string, unknown>;
  doc?: Record<string, unknown>;
  btn?: unknown;
  freeze?: boolean;
  freeze_message?: string;
  async?: boolean;
  silent?: boolean;
  use_json?: boolean;
  callback?: (r: { message: unknown; docs?: unknown[]; exc?: unknown }) => void;
  error?: (err: unknown) => void;
  always?: () => void;
}

const localsStore: Record<string, Record<string, Record<string, unknown>>> = {
  DocType: {},
};

const handlerRegistry: HandlerMap = {};
const docfieldMap: Record<string, Record<string, DocField>> = {};
const pendingMappedDocs = new Map<string, Document>();
const pendingAjaxPromises = new Set<Promise<unknown>>();
const afterAjaxCallbacks: (() => void)[] = [];

let currentRegistrationContext: { source: HandlerSource; ownerDoctype?: string } = {
  source: 'bundle',
};

let activeFrm: ActiveFrmHandle | null = null;
let curListShim: unknown = null;
let routeHistory: string[] = [];
let localTempCounter = 0;

function nextLocalName(doctype: string): string {
  localTempCounter += 1;
  return `new-${scrub(doctype)}-${localTempCounter}`;
}

export function scrub(txt: unknown): string {
  return String(txt ?? '')
    .trim()
    .toLowerCase()
    .replace(/ /g, '_')
    .replace(/-/g, '_');
}

export function unscrub(txt: unknown): string {
  return String(txt ?? '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function getLocalsStore(): Record<string, Record<string, Record<string, unknown>>> {
  return localsStore;
}

export function setActiveDeskFrm(frm: ActiveFrmHandle | null): void {
  activeFrm = frm;
  if (typeof globalThis !== 'undefined') {
    const g = globalThis as Record<string, unknown>;
    g.cur_frm = frm;
  }
}

export function getActiveDeskFrm(): ActiveFrmHandle | null {
  return activeFrm;
}

export function setActiveDeskList(list: unknown): void {
  curListShim = list;
  if (typeof globalThis !== 'undefined') {
    (globalThis as Record<string, unknown>).cur_list = list;
  }
}

function cloneMappedDoc(doc: Record<string, unknown>): Document {
  const copy: Record<string, unknown> = { ...doc };
  for (const [k, v] of Object.entries(copy)) {
    if (Array.isArray(v)) {
      copy[k] = v.map((row) => (row && typeof row === 'object' ? { ...(row as Record<string, unknown>) } : row));
    }
  }
  return copy as Document;
}

/**
 * Retrieves an unsaved mapped document staged by `frappe.model.sync` / `open_mapped_doc`.
 * Non-destructive so React `<StrictMode>` double-mounts (and back/forward navigation before save)
 * never lose the mapped document; call `clearPendingMappedDoc` once saved.
 */
export function consumePendingMappedDoc(doctype: string, docname: string): Document | undefined {
  const key = `${doctype}::${docname}`;
  const staged = pendingMappedDocs.get(key);
  if (staged) {
    return cloneMappedDoc(staged as Record<string, unknown>);
  }
  const localDoc = localsStore[doctype]?.[docname];
  if (localDoc && (Boolean(localDoc.__islocal) || docname.startsWith('new-'))) {
    return cloneMappedDoc(localDoc);
  }
  return undefined;
}

export function clearPendingMappedDoc(doctype: string, docname: string): void {
  pendingMappedDocs.delete(`${doctype}::${docname}`);
}

export function clearDoctypeHandlers(ownerDoctype: string): void {
  for (const dt of Object.keys(handlerRegistry)) {
    const events = handlerRegistry[dt];
    for (const eventName of Object.keys(events)) {
      events[eventName] = events[eventName].filter(
        (entry) => !(entry.source === 'doctype_js' && entry.ownerDoctype === ownerDoctype),
      );
      if (events[eventName].length === 0) {
        delete events[eventName];
      }
    }
    if (Object.keys(events).length === 0) {
      delete handlerRegistry[dt];
    }
  }
}

export function withHandlerRegistrationContext<T>(
  source: HandlerSource,
  ownerDoctype: string | undefined,
  fn: () => T,
): T {
  const prev = currentRegistrationContext;
  currentRegistrationContext = { source, ownerDoctype };
  try {
    return fn();
  } finally {
    currentRegistrationContext = prev;
  }
}

export function registerDocTypeMeta(meta: DocTypeMeta, childMetas?: Record<string, DocTypeMeta>): void {
  const registerOne = (m: DocTypeMeta | undefined) => {
    if (!m?.name) return;
    if (!localsStore.DocType) localsStore.DocType = {};
    localsStore.DocType[m.name] = m as unknown as Record<string, unknown>;
    const fieldMap: Record<string, DocField> = {};
    for (const f of m.fields ?? []) {
      if (f.fieldname) {
        fieldMap[f.fieldname] = f;
      }
    }
    docfieldMap[m.name] = fieldMap;
  };

  registerOne(meta);
  if (childMetas) {
    for (const cm of Object.values(childMetas)) {
      registerOne(cm);
    }
  }
}

export function getRegisteredDocField(doctype: string, fieldname: string, _docname?: string): DocField | undefined {
  return docfieldMap[doctype]?.[fieldname];
}

function getAllHandlers(doctype: string, eventName: string): RegisteredHandlerEntry[] {
  const wildcard = handlerRegistry['*']?.[eventName] ?? [];
  const specific = handlerRegistry[doctype]?.[eventName] ?? [];
  return [...wildcard, ...specific];
}

function registerFormHandler(
  doctype: string,
  fieldnameOrHooks: string | Record<string, unknown>,
  fn?: (...args: unknown[]) => unknown,
): void {
  if (!doctype) return;
  if (!handlerRegistry[doctype]) {
    handlerRegistry[doctype] = {};
  }

  const addOne = (eventName: string, handler: (...args: unknown[]) => unknown) => {
    if (!handlerRegistry[doctype][eventName]) {
      handlerRegistry[doctype][eventName] = [];
    }
    handlerRegistry[doctype][eventName].push({
      source: currentRegistrationContext.source,
      ownerDoctype: currentRegistrationContext.ownerDoctype,
      fn: handler,
    });
  };

  if (typeof fieldnameOrHooks === 'string') {
    if (typeof fn === 'function') {
      addOne(fieldnameOrHooks, fn);
    }
    return;
  }

  if (fieldnameOrHooks && typeof fieldnameOrHooks === 'object') {
    for (const [key, val] of Object.entries(fieldnameOrHooks)) {
      if (typeof val === 'function') {
        addOne(key, val as (...args: unknown[]) => unknown);
      }
    }
  }
}

function syncDocsIntoLocals(docs: unknown): Record<string, unknown>[] {
  if (!docs) return [];
  const list = Array.isArray(docs) ? docs : [docs];
  const synced: Record<string, unknown>[] = [];

  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const dt = typeof rec.doctype === 'string' ? rec.doctype : undefined;
    if (!dt) continue;
    let dn = rec.name !== undefined && rec.name !== null && String(rec.name).trim() !== ''
      ? String(rec.name)
      : undefined;

    // Mapped docs returned by `frappe.model.mapper.map_docs` on an unsaved target form often
    // carry `name: null` or a server-generated temp name; anchor them to the active local doc.
    // Unsaved cross-DocType mapped docs (e.g. `get_payment_entry` returning a new `Payment Entry`
    // with `name: null` from a submitted `Sales Invoice`) get a local name and are staged in
    // `pendingMappedDocs` so the immediately following `frappe.set_route("Form", dt, name)`
    // opens the fully prefilled form.
    const isSameAsActive = Boolean(activeFrm && dt === activeFrm.doctype);
    const activeIsLocal = Boolean(
      activeFrm && (activeFrm.doc.__islocal || String(activeFrm.docname ?? '').startsWith('new-')),
    );
    if (isSameAsActive && activeFrm && activeIsLocal && (!dn || dn.startsWith('new-'))) {
      dn = activeFrm.docname;
      rec.name = dn;
      rec.__islocal = activeFrm.doc.__islocal ?? 1;
    } else if (!dn) {
      dn = nextLocalName(dt);
      rec.name = dn;
      rec.__islocal = 1;
      rec.__unsaved = 1;
    }

    if (!localsStore[dt]) localsStore[dt] = {};
    const existing = localsStore[dt][dn];
    const target = existing ? Object.assign(existing, rec) : { ...rec };
    localsStore[dt][dn] = target;

    const isUnsavedMappedDoc =
      Boolean(target.__islocal) || dn.startsWith('new-');
    if (isUnsavedMappedDoc && (!isSameAsActive || dn !== activeFrm?.docname)) {
      pendingMappedDocs.set(`${dt}::${dn}`, target as Document);
    }

    // Sync any child-table arrays embedded inside the document, ensuring unsaved mapped rows
    // have stable local names so React TableField keys & Desk child triggers work cleanly.
    for (const [parentfield, val] of Object.entries(target)) {
      if (!Array.isArray(val)) continue;
      for (let i = 0; i < val.length; i += 1) {
        const row = val[i];
        if (!row || typeof row !== 'object') continue;
        const r = row as Record<string, unknown>;
        const cdt = typeof r.doctype === 'string' ? r.doctype : undefined;
        let cdn = r.name !== undefined && r.name !== null && String(r.name).trim() !== ''
          ? String(r.name)
          : undefined;
        if (!cdn) {
          cdn = nextLocalName(cdt || parentfield);
          r.name = cdn;
          r.__islocal = 1;
        }
        if (r.idx === undefined || r.idx === null) {
          r.idx = i + 1;
        }
        if (!r.parent) r.parent = dn;
        if (!r.parenttype) r.parenttype = dt;
        if (!r.parentfield) r.parentfield = parentfield;
        if (cdt && cdn) {
          if (!localsStore[cdt]) localsStore[cdt] = {};
          localsStore[cdt][cdn] = r;
        }
      }
    }

    synced.push(target);
  }

  if (synced.length > 0 && activeFrm?._syncFromModel) {
    activeFrm._syncFromModel(synced);
  }

  return synced;
}

function flushAfterAjaxIfIdle(): void {
  if (pendingAjaxPromises.size > 0) return;
  while (afterAjaxCallbacks.length > 0) {
    const cb = afterAjaxCallbacks.shift();
    if (!cb) continue;
    try {
      cb();
    } catch (err) {
      console.warn('[DeskRuntime] after_ajax callback failed:', err);
    }
  }
}

function normalizeFrappeFilters(raw: unknown): FrappeFilter[] | undefined {
  if (!raw) return undefined;
  if (Array.isArray(raw)) {
    return raw as FrappeFilter[];
  }
  if (typeof raw === 'object') {
    const out: FrappeFilter[] = [];
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (Array.isArray(v) && v.length >= 2) {
        out.push([k, v[0], v[1]] as FrappeFilter);
      } else {
        out.push([k, '=', v]);
      }
    }
    return out;
  }
  return undefined;
}

async function callRawEndpoint(
  method: string,
  args: Record<string, unknown>,
): Promise<{ message: unknown; docs?: unknown[]; _server_messages?: string; exc?: unknown }> {
  // Methods that return top-level `docs` (such as `run_doc_method` or `make_mapped_doc`)
  // need direct JSON parsing because FrappeClient.call strips everything outside `.message`.
  if (typeof fetch === 'function') {
    try {
      let base = '';
      try {
        base = getFrappeApp().getBaseUrl().replace(/\/$/, '');
      } catch {
        base = '';
      }
      const res = await fetch(`${base}/api/method/${method}`, {
        method: 'POST',
        credentials: 'include',
        headers: withCsrfHeader({
          Accept: 'application/json',
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify(args),
      });
      if (res.ok) {
        const text = await res.text();
        if (!text) return { message: undefined };
        return JSON.parse(text) as { message: unknown; docs?: unknown[]; _server_messages?: string; exc?: unknown };
      }
    } catch {
      // Fall through to FrappeClient when relative fetch is unsupported (e.g., jsdom tests)
    }
  }
  const message = await getFrappeClient().call<unknown>(method, args);
  if (message && typeof message === 'object' && ('docs' in message || 'message' in message)) {
    const obj = message as { message?: unknown; docs?: unknown[] };
    return { message: obj.message ?? message, docs: obj.docs };
  }
  return { message };
}

function emitServerMessages(raw?: string): void {
  if (!raw) return;
  try {
    const outer = JSON.parse(raw) as unknown[];
    for (const item of outer) {
      let msgText = typeof item === 'string' ? item : JSON.stringify(item);
      let title: string | undefined;
      try {
        const parsed = JSON.parse(msgText) as { message?: string; title?: string };
        if (parsed && typeof parsed === 'object') {
          msgText = parsed.message ?? msgText;
          title = parsed.title;
        }
      } catch {
        // plain string message
      }
      if (msgText) {
        toast({
          title: title || 'Notice',
          description: stripHtmlTags(msgText),
        });
      }
    }
  } catch {
    // Ignore malformed _server_messages
  }
}

function stripHtmlTags(html: unknown): string {
  return String(html ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

function provideNamespace(target: Record<string, unknown>, ns: string): Record<string, unknown> {
  const parts = String(ns ?? '').split('.').filter(Boolean);
  let cursor: Record<string, unknown> = target;
  for (const part of parts) {
    if (!cursor[part] || typeof cursor[part] !== 'object') {
      cursor[part] = {};
    }
    cursor = cursor[part] as Record<string, unknown>;
  }
  return cursor;
}

export interface DeskFrappeRuntime {
  boot: DeskBootPayload;
  sys_defaults: Record<string, unknown>;
  user_defaults: Record<string, unknown>;
  _messages: Record<string, string>;
  flags: Record<string, unknown>;
  route_options: Record<string, unknown> | null;
  validated: boolean;
  session: {
    user: string;
    logged_in_user: string;
    user_fullname: string;
  };
  user: {
    name: string;
    full_name: string;
    has_role: (role: string) => boolean;
  };
  user_roles: string[];
  perm: {
    rights: string[];
    doctype_perm: Record<string, Array<Record<string, unknown>>>;
    get_rights: (doctype?: string) => string[];
    has_perm: (doctype: string, permlevel?: number, ptype?: string, doc?: Record<string, unknown>) => boolean;
    get_perm: (doctype: string, doc?: Record<string, unknown>) => Array<Record<string, unknown>>;
    _get_perm: (doctype: string, doc?: Record<string, unknown>) => Array<Record<string, unknown>>;
    get_role_permissions: (meta: DocTypeMeta) => Array<Record<string, unknown>>;
    get_allowed_docs_for_doctype: (userPermissions?: unknown[], doctype?: string) => string[];
    filter_allowed_docs_for_doctype: (
      userPermissions?: unknown[],
      doctype?: string,
      withDefaultDoc?: boolean,
    ) => { allowed_records: string[]; default_doc: string | null };
    get_field_display_status: (
      df: DocField,
      doc?: Record<string, unknown>,
      perm?: Array<Record<string, unknown>>,
    ) => 'Read' | 'Write' | 'None';
    is_visible: (df: DocField, doc?: Record<string, unknown>, perm?: Array<Record<string, unknown>>) => boolean;
    get_match_rules: (doctype: string, ptype?: string) => Record<string, unknown>[];
  };
  defaults: {
    get_default: (key: string) => unknown;
    get_user_default: (key: string) => unknown;
    get_user_defaults: (key: string) => unknown[];
    get_global_default: (key: string) => unknown;
    get_user_permissions: (doctype?: string) => Record<string, unknown[]>;
    set_user_default_local: (key: string, value: unknown) => void;
    is_a_user_permission_key: (key: string) => boolean;
    in_user_permission: (key: string, value: unknown) => boolean;
    load_user_permission_from_boot: () => void;
    _user_permissions?: Record<string, unknown[]>;
  };
  templates: Record<string, string>;
  render_template: (nameOrHtml: string, context?: Record<string, unknown>) => string;
  provide: (ns: string) => Record<string, unknown>;
  after_ajax: (cb: () => void) => void;
  run_serially: (tasks: ((...args: unknown[]) => unknown)[]) => Promise<void>;
  call: (methodOrOpts: string | FrappeCallOpts, args?: Record<string, unknown>) => Promise<unknown>;
  xcall: (method: string, args?: Record<string, unknown>) => Promise<unknown>;
  meta: {
    docfield_map: Record<string, Record<string, DocField>>;
    get_docfield: (dt: string, fieldname: string, docname?: string) => DocField | undefined;
    get_docfields: (dt: string, docname?: string, filter?: ((df: DocField) => boolean) | Record<string, unknown>) => DocField[];
    get_fieldnames: (dt: string, docname?: string) => string[];
    get_label: (dt: string, fieldname: string, docname?: string) => string;
    get_translated_label: (dt: string, fieldname: string) => string;
    get_parentfield: (dt: string, parentDt: string) => string | undefined;
    has_field: (dt: string, fieldname: string) => boolean;
    make_docfield_copy_for: (dt: string, docname: string, fieldname?: string) => void;
  };
  get_meta: (dt: string) => DocTypeMeta | undefined;
  get_doc: (cdtOrFilters: string | Record<string, unknown>, cdn?: string) => Record<string, unknown> | undefined;
  model: {
    table_fields: string[];
    all_fieldtypes: string[];
    sync: (docs: unknown) => Record<string, unknown>[];
    set_value: (
      cdt: string,
      cdn: string,
      fieldnameOrDict: string | Record<string, unknown>,
      value?: unknown,
    ) => Promise<void>;
    get_value: (cdt: string, cdn: string, fieldname: string, callback?: (val: unknown) => void) => unknown;
    get_doc: (cdtOrFilters: string | Record<string, unknown>, cdn?: string) => Record<string, unknown> | undefined;
    get_list: (cdt: string, filters?: Record<string, unknown>) => Record<string, unknown>[];
    get_new_doc: (doctype: string, parentDoc?: Record<string, unknown>, parentfield?: string) => Record<string, unknown>;
    add_child: (
      doc: Record<string, unknown>,
      childDt: string,
      tableField: string,
      idx?: number,
    ) => Record<string, unknown>;
    clear_table: (doc: Record<string, unknown>, tableField: string) => void;
    remove_from_locals: (doctype: string, name: string) => void;
    round_floats_in: (doc: Record<string, unknown>, fieldnames?: string[]) => void;
    scrub: typeof scrub;
    unscrub: typeof unscrub;
    with_doctype: (doctype: string, callback?: () => void) => Promise<DocTypeMeta | undefined>;
    with_doc: (doctype: string, name: string, callback?: (doc: Record<string, unknown>) => void) => Promise<Record<string, unknown> | undefined>;
    can_create: (dt: string) => boolean;
    can_read: (dt: string) => boolean;
    can_write: (dt: string) => boolean;
    can_delete: (dt: string) => boolean;
    on: (doctype: string, fieldname: string, fn: (...args: unknown[]) => unknown) => void;
    open_mapped_doc: (opts: {
      method: string;
      source_name?: string;
      frm?: { docname?: string; doc?: Record<string, unknown>; get_selected?: () => Record<string, string[]> };
      args?: Record<string, unknown>;
      freeze_message?: string;
      run_link_triggers?: boolean;
    }) => Promise<Document | null>;
    mapper: {
      open_mapped_doc: (opts: {
        method: string;
        source_name?: string;
        frm?: { docname?: string; doc?: Record<string, unknown>; get_selected?: () => Record<string, string[]> };
        args?: Record<string, unknown>;
        freeze_message?: string;
        run_link_triggers?: boolean;
      }) => Promise<Document | null>;
      map_docs: (opts: Record<string, unknown>) => void;
    };
  };
  db: {
    get_value: (
      doctype: string,
      filtersOrName: string | Record<string, unknown>,
      fieldname: string | string[],
      callback?: (r: Record<string, unknown> | undefined) => void,
    ) => Promise<{ message: Record<string, unknown> | undefined } | Record<string, unknown> | undefined>;
    get_single_value: (doctype: string, fieldname: string) => Promise<unknown>;
    get_list: (doctype: string, options?: Record<string, unknown>) => Promise<unknown[]>;
    get_link_options: (doctype: string, txt?: string, filters?: unknown) => Promise<unknown[]>;
    get_doc: (doctype: string, name?: string) => Promise<Record<string, unknown>>;
    set_value: (
      doctype: string,
      name: string,
      fieldname: string | Record<string, unknown>,
      value?: unknown,
    ) => Promise<unknown>;
    count: (doctype: string, options?: { filters?: unknown }) => Promise<number | null>;
    exists: (doctype: string, name: string) => Promise<boolean>;
  };
  datetime: typeof deskDatetime & {
    now_date: () => string;
    now_time: () => string;
    obj_to_str: (d: Date) => string;
    get_day_diff: (a: string | Date, b: string | Date) => number;
    month_start: (d?: string | Date) => string;
    month_end: (d?: string | Date) => string;
    year_start: (d?: string | Date) => string;
    year_end: (d?: string | Date) => string;
    moment: typeof deskMoment;
  };
  utils: {
    flt: typeof deskFlt;
    cint: typeof deskCint;
    cstr: typeof deskCstr;
    roundNumber: typeof roundNumber;
    sum: (arr: unknown[]) => number;
    comma_and: (arr: unknown[], addQuotes?: boolean) => string;
    comma_or: (arr: unknown[], addQuotes?: boolean) => string;
    escape_html: (str: unknown) => string;
    strip_html: typeof stripHtmlTags;
    html2text: typeof stripHtmlTags;
    get_form_link: (doctype: string, name: string, html?: boolean, display?: string) => string;
    icon: (name: string, size?: string) => string;
    play_sound: (name: string) => void;
    bind_actions_with_object: ($el: unknown, obj: unknown) => void;
    is_empty: (val: unknown) => boolean;
    unique: <T>(arr: T[]) => T[];
    filter_dict: <T extends Record<string, unknown>>(list: T[], filters: Record<string, unknown>) => T[];
    sleep: (ms: number) => Promise<void>;
  };
  ui: {
    Controller: new (opts?: Record<string, unknown>) => Record<string, unknown>;
    Dialog: new (opts?: DeskDialogOptions) => DeskDialogInstance;
    toolbar: Record<string, unknown>;
    keys: {
      on: (...args: unknown[]) => void;
      add_shortcut: (...args: unknown[]) => void;
    };
    form: {
      Controller: new (opts?: Record<string, unknown>) => Record<string, unknown>;
      ControlData: new (...args: unknown[]) => Record<string, unknown>;
      ControlLink: new (...args: unknown[]) => Record<string, unknown>;
      ControlSelect: new (...args: unknown[]) => Record<string, unknown>;
      ControlInt: new (...args: unknown[]) => Record<string, unknown>;
      ControlFloat: new (...args: unknown[]) => Record<string, unknown>;
      ControlCurrency: new (...args: unknown[]) => Record<string, unknown>;
      ControlDate: new (...args: unknown[]) => Record<string, unknown>;
      QuickEntryForm: new (...args: unknown[]) => Record<string, unknown>;
      MultiSelectDialog: new (opts: DeskMultiSelectDialogOptions) => DeskMultiSelectDialogInstance;
      handlers: HandlerMap;
      link_formatters: Record<string, (value: string, doc?: Record<string, unknown>) => string>;
      on: (doctype: string, fieldnameOrHooks: string | Record<string, unknown>, fn?: (...args: unknown[]) => unknown) => void;
      on_change: (doctype: string, fieldnameOrHooks: string | Record<string, unknown>, fn?: (...args: unknown[]) => unknown) => void;
      trigger: (doctype: string, event: string, cdt?: string, cdn?: string) => void;
      get_handlers: typeof getAllHandlers;
    };
  };
  form: {
    link_formatters: Record<string, (value: string, doc?: Record<string, unknown>) => string>;
  };
  help: {
    help_links: Record<string, unknown[]>;
  };
  msgprint: (msg: string | Record<string, unknown>, title?: string) => void;
  show_alert: (msg: string | { message: string; indicator?: string }, seconds?: number) => void;
  confirm: (message: string, ifYes?: () => void, ifNo?: () => void) => boolean;
  prompt: (
    fields: DeskDialogOptions['fields'] | Record<string, unknown>,
    callback: (values: Record<string, unknown>) => void,
    title?: string,
    primaryLabel?: string,
  ) => DeskDialogInstance;
  throw: (msg: string) => never;
  set_route: (...args: unknown[]) => void;
  get_route: () => string[];
  get_prev_route: () => string[];
  new_doc: (doctype: string, opts?: Record<string, unknown>, initCallback?: (doc: Record<string, unknown>) => void) => void;
  listview_settings: Record<string, ListViewClientSettings>;
  views: {
    calendar: Record<string, Record<string, unknown>>;
  };
  treeview_settings: Record<string, Record<string, unknown>>;
  query_reports: Record<string, Record<string, unknown>>;
  query_report: Record<string, unknown> | null;
}

export interface JqAjaxPromise<T = unknown> extends Promise<T> {
  done: (cb: (res: T) => void) => JqAjaxPromise<T>;
  fail: (cb: (err: unknown) => void) => JqAjaxPromise<T>;
  always: (cb: () => void) => JqAjaxPromise<T>;
}

export function attachJqMethods<T>(promise: Promise<T>): JqAjaxPromise<T> {
  const jq = promise as JqAjaxPromise<T>;
  jq.done = (cb) => {
    void promise.then((res) => {
      try {
        cb(res);
      } catch (err) {
        console.warn('[DeskRuntime] .done callback failed:', err);
      }
    });
    return jq;
  };
  jq.fail = (cb) => {
    void promise.catch((err) => {
      try {
        cb(err);
      } catch (inner) {
        console.warn('[DeskRuntime] .fail callback failed:', inner);
      }
    });
    return jq;
  };
  jq.always = (cb) => {
    void promise.finally(() => {
      try {
        cb();
      } catch (err) {
        console.warn('[DeskRuntime] .always callback failed:', err);
      }
    });
    return jq;
  };
  return jq;
}

class DeskControlBase {
  [key: string]: unknown;
  constructor(...args: unknown[]) {
    if (args[0] && typeof args[0] === 'object') {
      Object.assign(this, args[0]);
    }
  }
  make() {}
  make_input() {}
  set_input() {}
  refresh() {}
  get_value() {
    return undefined;
  }
  set_value() {
    return Promise.resolve();
  }
}

class DeskQuickEntryFormBase {
  [key: string]: unknown;
  mandatory: unknown[] = [];
  constructor(...args: unknown[]) {
    if (args[0] && typeof args[0] === 'object') {
      Object.assign(this, args[0]);
    }
  }
  render_dialog() {}
  insert() {
    return Promise.resolve();
  }
}

class DeskUiControllerBase {
  [key: string]: unknown;
  constructor(opts?: Record<string, unknown>) {
    if (opts && typeof opts === 'object') {
      Object.assign(this, opts);
    }
  }
}

class DeskDialogCtor {
  constructor(opts?: DeskDialogOptions) {
    return createDeskDialog(opts);
  }
}

class DeskMultiSelectDialogCtor {
  constructor(opts: DeskMultiSelectDialogOptions) {
    return createDeskMultiSelectDialog(opts);
  }
}

let singletonFrappe: DeskFrappeRuntime | null = null;

export function getOrCreateFrappeRuntime(
  target: Record<string, unknown> = globalThis as Record<string, unknown>,
): DeskFrappeRuntime {
  if (singletonFrappe) {
    target.frappe = singletonFrappe;
    target.locals = localsStore;
    return singletonFrappe;
  }

  installJQueryShim(target);
  installDeskGlobals(
    {
      getActiveFrm: () => activeFrm,
      getMessages: () => runtime._messages,
      getSysDefaults: () => runtime.sys_defaults,
      getDocField: (dt, fn, dn) =>
        getRegisteredDocField(dt, fn, dn) as unknown as Record<string, unknown> | undefined,
    },
    target,
  );

  const linkFormatters: Record<string, (value: string, doc?: Record<string, unknown>) => string> = {};

  const runtime: DeskFrappeRuntime = {
    boot: {
      user: {
        name: getScriptSessionUser(),
        full_name: getScriptSessionUser(),
        roles: [],
        in_create: [],
        defaults: {},
      },
      sysdefaults: {},
      versions: {},
      docs: [],
      __messages: {},
    },
    sys_defaults: {},
    user_defaults: {},
    _messages: {},
    flags: {},
    route_options: null,
    validated: true,

    get session() {
      const user = (runtime.boot.user?.name as string | undefined) || getScriptSessionUser();
      return {
        user,
        logged_in_user: user,
        user_fullname: (runtime.boot.user?.full_name as string | undefined) || user,
      };
    },

    get user() {
      const name = (runtime.boot.user?.name as string | undefined) || getScriptSessionUser();
      const roles = Array.isArray(runtime.boot.user?.roles) ? runtime.boot.user.roles : [];
      return {
        name,
        full_name: (runtime.boot.user?.full_name as string | undefined) || name,
        has_role: (role: string) =>
          name === 'Administrator' || roles.includes(role) || roles.includes('System Manager'),
      };
    },

    get user_roles() {
      return Array.isArray(runtime.boot.user?.roles) ? runtime.boot.user.roles : [];
    },

    perm: {
      rights: [
        'select',
        'read',
        'write',
        'create',
        'delete',
        'submit',
        'cancel',
        'amend',
        'report',
        'import',
        'export',
        'print',
        'email',
        'share',
      ],
      doctype_perm: {},
      get_rights(doctype?: string) {
        const customMap = runtime.boot.doctype_ptype_map as Record<string, string[]> | undefined;
        const customRights = (doctype && customMap?.[doctype]) || [];
        return customRights.length
          ? [...runtime.perm.rights, ...customRights]
          : runtime.perm.rights;
      },
      has_perm(doctype: string, permlevel = 0, ptype = 'read', doc?: Record<string, unknown>) {
        const perms = runtime.perm.get_perm(doctype, doc);
        return Boolean(perms?.[permlevel]?.[ptype]);
      },
      get_perm(doctype: string, doc?: Record<string, unknown>) {
        if (doc && !doc.__islocal) {
          return runtime.perm._get_perm(doctype, doc);
        }
        if (runtime.perm.doctype_perm[doctype]) {
          return runtime.perm.doctype_perm[doctype];
        }
        const perm = runtime.perm._get_perm(doctype);
        if (runtime.get_meta(doctype)) {
          runtime.perm.doctype_perm[doctype] = perm;
        }
        return perm;
      },
      _get_perm(doctype: string, doc?: Record<string, unknown>) {
        const user = runtime.session.user;
        const roles = runtime.user_roles;
        const isAdmin = user === 'Administrator' || roles.includes('Administrator');
        const meta = runtime.get_meta(doctype) as (DocTypeMeta & { permissions?: Array<Record<string, unknown>> }) | undefined;

        if (isAdmin) {
          const fullPerm: Record<string, unknown> = {
            permlevel: 0,
            rights_without_if_owner: new Set(runtime.perm.get_rights(doctype)),
          };
          for (const r of runtime.perm.get_rights(doctype)) {
            fullPerm[r] = 1;
          }
          return [fullPerm];
        }

        const bootUser = runtime.boot.user as Record<string, unknown> | undefined;
        const bootBacked = ['select', 'read', 'write', 'create', 'delete', 'submit', 'cancel', 'print', 'email', 'import', 'export'];

        if (!meta || !Array.isArray(meta.permissions) || meta.permissions.length === 0) {
          const base: Record<string, unknown> = {
            read: 0,
            permlevel: 0,
            rights_without_if_owner: new Set<string>(),
          };
          const allRead = bootUser?.all_read;
          if (Array.isArray(allRead) && allRead.includes(doctype)) {
            base.read = 1;
          }
          let anyBootList = false;
          for (const right of bootBacked) {
            const list = bootUser?.[`can_${right}`];
            if (Array.isArray(list)) {
              anyBootList = true;
              if (list.includes(doctype)) {
                base[right] = 1;
                (base.rights_without_if_owner as Set<string>).add(right);
              }
            }
          }
          // If boot payload has not populated user permission arrays yet (e.g. unit tests),
          // stay permissive so list/form scripts don't spuriously hide standard buttons.
          if (!anyBootList) {
            for (const r of runtime.perm.get_rights(doctype)) {
              base[r] = 1;
              (base.rights_without_if_owner as Set<string>).add(r);
            }
          }
          return [base];
        }

        const perm = runtime.perm.get_role_permissions(meta);
        const basePerm = perm[0] ?? { read: 0, permlevel: 0, rights_without_if_owner: new Set<string>() };
        if (doc && doc.owner && doc.owner !== user && basePerm.rights_without_if_owner instanceof Set) {
          for (const right of runtime.perm.get_rights(doctype)) {
            if (basePerm[right] && !basePerm.rights_without_if_owner.has(right)) {
              basePerm[right] = 0;
            }
          }
        }
        if (!basePerm.read && runtime.model.can_read(doctype)) {
          basePerm.read = 1;
        }
        return perm;
      },
      get_role_permissions(meta: DocTypeMeta) {
        const perm: Array<Record<string, unknown>> = [
          { read: 0, permlevel: 0, rights_without_if_owner: new Set<string>() },
        ];
        const rights = runtime.perm.get_rights(meta.name);
        const roles = runtime.user_roles;
        const perms = ((meta as unknown as { permissions?: Array<Record<string, unknown>> }).permissions ?? []);
        for (const p of perms) {
          const permlevel = deskCint(p.permlevel);
          if (!perm[permlevel]) {
            perm[permlevel] = { permlevel };
          }
          const current = perm[permlevel];
          if (permlevel === 0 && !(current.rights_without_if_owner instanceof Set)) {
            current.rights_without_if_owner = new Set<string>();
          }
          if (typeof p.role === 'string' && roles.includes(p.role)) {
            for (const right of rights) {
              if (!p[right]) continue;
              current[right] = 1;
              if (permlevel === 0 && !p.if_owner) {
                (current.rights_without_if_owner as Set<string>).add(right);
              }
            }
          }
        }
        return perm.map((entry) => entry || {});
      },
      get_allowed_docs_for_doctype(userPermissions?: unknown[], doctype?: string) {
        return runtime.perm.filter_allowed_docs_for_doctype(userPermissions, doctype, false).allowed_records;
      },
      filter_allowed_docs_for_doctype(userPermissions?: unknown[], doctype?: string, _withDefaultDoc = true) {
        const allowed: string[] = [];
        let defaultDoc: string | null = null;
        if (!Array.isArray(userPermissions)) {
          return { allowed_records: allowed, default_doc: defaultDoc };
        }
        for (const entry of userPermissions) {
          if (!entry || typeof entry !== 'object') continue;
          const rec = entry as { doc?: string; applicable_for?: string; is_default?: number | boolean };
          if (!rec.doc) continue;
          if (!rec.applicable_for || rec.applicable_for === doctype) {
            allowed.push(rec.doc);
            if (rec.is_default) {
              defaultDoc = rec.doc;
            }
          }
        }
        return { allowed_records: allowed, default_doc: defaultDoc };
      },
      get_field_display_status(df: DocField, doc?: Record<string, unknown>, perm?: Array<Record<string, unknown>>) {
        const resolvedPerm = perm ?? (doc?.doctype ? runtime.perm.get_perm(String(doc.doctype), doc) : undefined);
        if (!resolvedPerm) {
          if (df?.hidden) return 'None';
          return df?.read_only || df?.is_virtual ? 'Read' : 'Write';
        }
        const level = deskCint((df as unknown as Record<string, unknown>)?.permlevel);
        const p = resolvedPerm[level];
        if (!p || !p.read) return 'None';
        if (df?.hidden) return 'None';
        if (df?.read_only || df?.is_virtual || !p.write) return 'Read';
        return 'Write';
      },
      is_visible(df: DocField, doc?: Record<string, unknown>, perm?: Array<Record<string, unknown>>) {
        return runtime.perm.get_field_display_status(df, doc, perm) !== 'None';
      },
      get_match_rules() {
        return [];
      },
    },

    defaults: {
      _user_permissions: undefined,
      is_a_user_permission_key(key: string) {
        return typeof key === 'string' && !key.includes(':') && key !== scrub(key);
      },
      in_user_permission(key: string, value: unknown) {
        const perms = runtime.defaults.get_user_permissions();
        const list = perms[unscrub(key)] ?? perms[key];
        if (Array.isArray(list) && list.length > 0) {
          return list.some((entry) => {
            if (typeof entry === 'string') return entry === value;
            return (entry as { doc?: unknown })?.doc === value;
          });
        }
        return true;
      },
      get_default(key: string) {
        const scrubbed = scrub(key);
        const raw =
          runtime.user_defaults[key] ??
          runtime.boot.user?.defaults?.[key] ??
          runtime.user_defaults[scrubbed] ??
          runtime.boot.user?.defaults?.[scrubbed] ??
          runtime.sys_defaults[key] ??
          runtime.sys_defaults[scrubbed] ??
          runtime.sys_defaults[`default_${scrubbed}`];
        const value = Array.isArray(raw) ? raw[0] : raw;
        if (value === undefined || value === null) return undefined;
        if (!runtime.defaults.in_user_permission(key, value)) return undefined;
        return value;
      },
      get_user_default(key: string) {
        const scrubbed = scrub(key);
        const raw =
          runtime.user_defaults[key] ??
          runtime.boot.user?.defaults?.[key] ??
          runtime.user_defaults[scrubbed] ??
          runtime.boot.user?.defaults?.[scrubbed] ??
          runtime.sys_defaults[key] ??
          runtime.sys_defaults[scrubbed] ??
          runtime.sys_defaults[`default_${scrubbed}`];
        const value = Array.isArray(raw) ? raw[0] : raw;
        if (value === undefined || value === null) return undefined;
        if (!runtime.defaults.in_user_permission(key, value)) return undefined;
        return value;
      },
      get_user_defaults(key: string) {
        const scrubbed = scrub(key);
        const raw =
          runtime.user_defaults[key] ??
          runtime.boot.user?.defaults?.[key] ??
          runtime.user_defaults[scrubbed] ??
          runtime.boot.user?.defaults?.[scrubbed];
        if (raw === undefined || raw === null) return [];
        const list = Array.isArray(raw) ? raw : [raw];
        return list.filter((item) => item !== undefined && item !== null && runtime.defaults.in_user_permission(key, item));
      },
      get_global_default(key: string) {
        const scrubbed = scrub(key);
        return (
          runtime.sys_defaults[key] ??
          runtime.sys_defaults[scrubbed] ??
          runtime.sys_defaults[`default_${scrubbed}`] ??
          runtime.boot.sysdefaults?.[key] ??
          runtime.boot.sysdefaults?.[scrubbed] ??
          runtime.boot.sysdefaults?.[`default_${scrubbed}`]
        );
      },
      get_user_permissions(_doctype?: string) {
        const fromBoot = runtime.boot.user?.user_permissions as Record<string, unknown[]> | undefined;
        return runtime.defaults._user_permissions ?? fromBoot ?? {};
      },
      set_user_default_local(key: string, value: unknown) {
        runtime.user_defaults[key] = value;
        if (runtime.boot.user?.defaults) {
          runtime.boot.user.defaults[key] = value;
        }
      },
      load_user_permission_from_boot() {
        const fromBoot = runtime.boot.user?.user_permissions as Record<string, unknown[]> | undefined;
        if (fromBoot && typeof fromBoot === 'object') {
          runtime.defaults._user_permissions = { ...fromBoot };
        }
      },
    },

    templates: {},
    render_template(nameOrHtml: string, _context?: Record<string, unknown>) {
      return runtime.templates[nameOrHtml] ?? nameOrHtml ?? '';
    },

    provide(ns: string) {
      return provideNamespace(target, ns);
    },

    after_ajax(cb: () => void) {
      if (typeof cb !== 'function') return;
      if (pendingAjaxPromises.size === 0) {
        try {
          cb();
        } catch (err) {
          console.warn('[DeskRuntime] after_ajax callback failed:', err);
        }
        return;
      }
      afterAjaxCallbacks.push(cb);
    },

    async run_serially(tasks: ((...args: unknown[]) => unknown)[]) {
      if (!Array.isArray(tasks)) return;
      for (const task of tasks) {
        if (typeof task !== 'function') continue;
        await task();
      }
    },

    call(methodOrOpts: string | FrappeCallOpts, argsArg?: Record<string, unknown>) {
      const opts: FrappeCallOpts =
        typeof methodOrOpts === 'string'
          ? { method: methodOrOpts, args: argsArg }
          : { ...methodOrOpts };

      let method = opts.method;
      let payload = { ...(opts.args ?? {}) };

      if (opts.doc && !method.includes('.')) {
        payload = {
          docs: typeof opts.doc === 'string' ? opts.doc : JSON.stringify(opts.doc),
          method,
          ...(Object.keys(payload).length > 0 ? { args: JSON.stringify(payload) } : {}),
        };
        method = 'run_doc_method';
      } else if (!opts.use_json) {
        // Mirror Frappe Desk `frappe/public/js/frappe/request.js:422-428` (`frappe.request.prepare`):
        // Desk stringifies plain objects & arrays inside `args` before posting; Frappe v16's
        // Pydantic type validation on `@frappe.whitelist()` methods (e.g. `map_docs` `source_names: str`)
        // strictly requires JSON strings rather than raw arrays/objects.
        const prepared: Record<string, unknown> = {};
        for (const [key, val] of Object.entries(payload)) {
          if (val === undefined) continue;
          if (val !== null && typeof val === 'object') {
            prepared[key] = JSON.stringify(val);
          } else {
            prepared[key] = val;
          }
        }
        payload = prepared;
      }

      const promise = (async () => {
        try {
          const needsRawDocs =
            method === 'run_doc_method' ||
            method === 'frappe.desk.form.load.getdoc' ||
            method === 'frappe.model.mapper.make_mapped_doc';

          const rawResponse = needsRawDocs
            ? await callRawEndpoint(method, payload)
            : { message: await getFrappeClient().call<unknown>(method, payload) };

          if (rawResponse._server_messages) {
            emitServerMessages(rawResponse._server_messages);
          }

          if (Array.isArray(rawResponse.docs) && rawResponse.docs.length > 0) {
            syncDocsIntoLocals(rawResponse.docs);
          } else if (
            rawResponse.message &&
            typeof rawResponse.message === 'object' &&
            'docs' in rawResponse.message &&
            Array.isArray((rawResponse.message as { docs?: unknown[] }).docs)
          ) {
            syncDocsIntoLocals((rawResponse.message as { docs: unknown[] }).docs);
          }

          const responseWrapper = {
            message: rawResponse.message,
            docs: rawResponse.docs,
            exc: rawResponse.exc,
          };

          if (typeof opts.callback === 'function') {
            opts.callback(responseWrapper);
          }

          return responseWrapper;
        } catch (err) {
          if (typeof opts.error === 'function') {
            opts.error(err);
          } else if (!opts.silent) {
            console.warn(`[DeskRuntime] frappe.call("${method}") error:`, err);
          }
          if (!opts.error) throw err;
          return undefined;
        } finally {
          if (typeof opts.always === 'function') {
            opts.always();
          }
        }
      })();

      pendingAjaxPromises.add(promise);
      promise.finally(() => {
        pendingAjaxPromises.delete(promise);
        flushAfterAjaxIfIdle();
      });

      return attachJqMethods(promise);
    },

    async xcall(method: string, args: Record<string, unknown> = {}) {
      const res = (await runtime.call({ method, args })) as { message?: unknown } | undefined;
      return res?.message;
    },

    meta: {
      docfield_map: docfieldMap,
      get_docfield(dt: string, fieldname: string, _docname?: string) {
        return docfieldMap[dt]?.[fieldname];
      },
      get_docfields(dt: string, _docname?: string, filter?: ((df: DocField) => boolean) | Record<string, unknown>) {
        const meta = localsStore.DocType?.[dt] as unknown as DocTypeMeta | undefined;
        const fields = meta?.fields ?? [];
        if (typeof filter === 'function') return fields.filter(filter);
        if (filter && typeof filter === 'object') {
          return fields.filter((df) =>
            Object.entries(filter).every(([k, v]) => (df as unknown as Record<string, unknown>)[k] === v),
          );
        }
        return fields;
      },
      get_fieldnames(dt: string, docname?: string) {
        return runtime.meta.get_docfields(dt, docname).map((f) => f.fieldname);
      },
      get_label(dt: string, fieldname: string, docname?: string) {
        const df = runtime.meta.get_docfield(dt, fieldname, docname);
        return df?.label ?? unscrub(fieldname);
      },
      get_translated_label(dt: string, fieldname: string) {
        return deskTranslate(runtime.meta.get_label(dt, fieldname));
      },
      get_parentfield(dt: string, parentDt: string) {
        const parentMeta = localsStore.DocType?.[parentDt] as unknown as DocTypeMeta | undefined;
        const match = (parentMeta?.fields ?? []).find((f) => f.fieldtype === 'Table' && f.options === dt);
        return match?.fieldname;
      },
      has_field(dt: string, fieldname: string) {
        return Boolean(docfieldMap[dt]?.[fieldname]);
      },
      make_docfield_copy_for() {
        // React renders per-row overrides from formStore/meta directly
      },
    },

    get_meta(dt: string) {
      return localsStore.DocType?.[dt] as unknown as DocTypeMeta | undefined;
    },

    get_doc(cdtOrFilters: string | Record<string, unknown>, cdn?: string) {
      return runtime.model.get_doc(cdtOrFilters, cdn);
    },

    model: {
      table_fields: ['Table', 'Table MultiSelect'],
      all_fieldtypes: [
        'Data', 'Link', 'Select', 'Int', 'Float', 'Currency', 'Percent', 'Check',
        'Date', 'Datetime', 'Time', 'Text', 'Small Text', 'Long Text', 'Text Editor',
        'Code', 'HTML', 'Table', 'Table MultiSelect', 'Attach', 'Attach Image', 'Read Only',
      ],
      sync: syncDocsIntoLocals,

      async set_value(cdt, cdn, fieldnameOrDict, value) {
        if (activeFrm?._setModelValue) {
          await activeFrm._setModelValue(cdt, cdn, fieldnameOrDict, value);
          return;
        }
        const row = localsStore[cdt]?.[cdn];
        if (row) {
          if (typeof fieldnameOrDict === 'string') {
            row[fieldnameOrDict] = value;
          } else if (fieldnameOrDict && typeof fieldnameOrDict === 'object') {
            Object.assign(row, fieldnameOrDict);
          }
        }
      },

      get_value(cdt, cdn, fieldname, callback) {
        let val: unknown;
        if (activeFrm?._getModelValue) {
          val = activeFrm._getModelValue(cdt, cdn, fieldname);
        } else {
          val = localsStore[cdt]?.[cdn]?.[fieldname];
        }
        if (typeof callback === 'function') {
          callback(val);
        }
        return val;
      },

      get_doc(cdtOrFilters, cdn) {
        if (typeof cdtOrFilters === 'string' && cdn !== undefined) {
          if (activeFrm && activeFrm.doctype === cdtOrFilters && activeFrm.docname === cdn) {
            return activeFrm.doc;
          }
          return localsStore[cdtOrFilters]?.[cdn];
        }
        if (typeof cdtOrFilters === 'string') {
          const all = localsStore[cdtOrFilters];
          return all ? Object.values(all)[0] : undefined;
        }
        return undefined;
      },

      get_list(cdt: string, filters?: Record<string, unknown>) {
        if (activeFrm) {
          for (const f of activeFrm.meta?.fields ?? []) {
            if (f.fieldtype === 'Table' && f.options === cdt) {
              const rows = activeFrm.doc[f.fieldname];
              if (Array.isArray(rows)) {
                const typed = rows as Record<string, unknown>[];
                if (!filters) return typed;
                return typed.filter((r) => Object.entries(filters).every(([k, v]) => r[k] === v));
              }
            }
          }
        }
        const entries = Object.values(localsStore[cdt] ?? {});
        if (!filters) return entries;
        return entries.filter((r) => Object.entries(filters).every(([k, v]) => r[k] === v));
      },

      get_new_doc(doctype: string, parentDoc?: Record<string, unknown>, parentfield?: string) {
        const name = nextLocalName(doctype);
        const doc: Record<string, unknown> = {
          doctype,
          name,
          __islocal: 1,
          __unsaved: 1,
          docstatus: 0,
        };
        if (parentDoc) {
          doc.parent = parentDoc.name;
          doc.parenttype = parentDoc.doctype;
          if (parentfield) doc.parentfield = parentfield;
        }
        if (!localsStore[doctype]) localsStore[doctype] = {};
        localsStore[doctype][name] = doc;
        return doc;
      },

      add_child(doc: Record<string, unknown>, childDt: string, tableField: string, idx?: number) {
        if (!Array.isArray(doc[tableField])) {
          doc[tableField] = [];
        }
        const rows = doc[tableField] as Record<string, unknown>[];
        const row = runtime.model.get_new_doc(childDt, doc, tableField);
        row.idx = idx ?? rows.length + 1;
        rows.push(row);
        activeFrm?._scheduleFlush?.(true);
        return row;
      },

      clear_table(doc: Record<string, unknown>, tableField: string) {
        if (Array.isArray(doc[tableField])) {
          doc[tableField] = [];
          activeFrm?._scheduleFlush?.(true);
        }
      },

      remove_from_locals(doctype: string, name: string) {
        if (localsStore[doctype]) {
          delete localsStore[doctype][name];
        }
      },

      round_floats_in(doc: Record<string, unknown>, fieldnames?: string[]) {
        if (!doc) return;
        const dt = typeof doc.doctype === 'string' ? doc.doctype : activeFrm?.doctype ?? '';
        const targetFields = fieldnames ?? Object.keys(doc);
        for (const fn of targetFields) {
          const val = doc[fn];
          if (typeof val !== 'number') continue;
          const df = runtime.meta.get_docfield(dt, fn, doc.name as string | undefined);
          if (df && (df.fieldtype === 'Float' || df.fieldtype === 'Currency' || df.fieldtype === 'Percent')) {
            const prec = (globalThis as Record<string, unknown>).precision as
              | ((f: string, d?: Record<string, unknown>) => number)
              | undefined;
            const p = prec ? prec(fn, doc) : 2;
            doc[fn] = roundNumber(val, p);
          }
        }
      },

      scrub,
      unscrub,

      async with_doctype(doctype: string, callback?: () => void) {
        let meta = localsStore.DocType?.[doctype] as unknown as DocTypeMeta | undefined;
        if (!meta) {
          try {
            const bundle = await getFrappeClient().getMeta(doctype);
            registerDocTypeMeta(bundle.meta, bundle.childMetas);
            meta = bundle.meta;
          } catch (err) {
            console.warn(`[DeskRuntime] with_doctype("${doctype}") failed:`, err);
          }
        }
        callback?.();
        return meta;
      },

      async with_doc(doctype: string, name: string, callback?: (doc: Record<string, unknown>) => void) {
        let doc = localsStore[doctype]?.[name];
        if (!doc) {
          try {
            const fetched = await getFrappeClient().getDoc(doctype, name);
            syncDocsIntoLocals(fetched.doc);
            doc = localsStore[doctype]?.[name] ?? fetched.doc;
          } catch (err) {
            console.warn(`[DeskRuntime] with_doc("${doctype}", "${name}") failed:`, err);
          }
        }
        if (doc && callback) callback(doc);
        return doc;
      },

      can_create(dt: string) {
        const allowed = runtime.boot.user?.can_create;
        return Array.isArray(allowed) ? allowed.includes(dt) : true;
      },
      can_read(dt: string) {
        const allowed = runtime.boot.user?.can_read;
        return Array.isArray(allowed) ? allowed.includes(dt) : true;
      },
      can_write(dt: string) {
        const allowed = runtime.boot.user?.can_write;
        return Array.isArray(allowed) ? allowed.includes(dt) : true;
      },
      can_delete(dt: string) {
        const allowed = runtime.boot.user?.can_delete;
        return Array.isArray(allowed) ? allowed.includes(dt) : true;
      },

      on(doctype: string, fieldname: string, fn: (...args: unknown[]) => unknown) {
        registerFormHandler(doctype, fieldname, fn);
      },

      async open_mapped_doc(opts) {
        return runtime.model.mapper.open_mapped_doc(opts);
      },

      mapper: {
        async open_mapped_doc(opts) {
          const sourceName = opts.source_name ?? opts.frm?.docname ?? (opts.frm?.doc?.name as string | undefined);
          if (!opts.method || !sourceName) return null;
          const selectedChildren = opts.frm?.get_selected?.();
          const payload: Record<string, unknown> = {
            method: opts.method,
            source_name: sourceName,
            ...(opts.args ? { args: JSON.stringify(opts.args) } : {}),
            ...(selectedChildren && Object.keys(selectedChildren).length > 0
              ? { selected_children: JSON.stringify(selectedChildren) }
              : {}),
          };
          const raw = await callRawEndpoint('frappe.model.mapper.make_mapped_doc', payload);
          const candidate =
            (raw.message as Document | undefined) ??
            (Array.isArray(raw.docs) ? (raw.docs[0] as Document | undefined) : undefined);
          if (!candidate || typeof candidate !== 'object' || !candidate.doctype) {
            return null;
          }
          const synced = syncDocsIntoLocals(candidate);
          const prepared = (synced[0] ?? candidate) as Document;
          const doctype = String(prepared.doctype);
          const docname = String(prepared.name || nextLocalName(doctype));
          prepared.name = docname;
          prepared.__islocal = 1;
          pendingMappedDocs.set(`${doctype}::${docname}`, prepared);
          runtime.set_route('Form', doctype, docname);
          return prepared;
        },
        map_docs(opts: Record<string, unknown>) {
          const method = typeof opts?.method === 'string' ? opts.method : '';
          const sourceNames = opts?.source_names ?? opts?.source_name;
          const targetDoc = opts?.target_doc ?? activeFrm?.doc;
          if (!method || !sourceNames || !targetDoc) return;
          void runtime.call({
            method: 'frappe.model.mapper.map_docs',
            args: {
              method,
              source_names: Array.isArray(sourceNames) ? sourceNames : [sourceNames],
              target_doc: targetDoc,
              ...(opts?.args ? { args: opts.args } : {}),
            },
            callback(r) {
              if (!r.exc && r.message) {
                runtime.model.sync(r.message);
                activeFrm?._scheduleFlush?.(true);
              }
            },
          });
        },
      },
    },

    db: {
      async get_value(doctype, filtersOrName, fieldname, callback) {
        const fields = Array.isArray(fieldname) ? fieldname : [fieldname];
        const rawFilters =
          typeof filtersOrName === 'string'
            ? { name: filtersOrName }
            : filtersOrName;
        try {
          const msg = await getFrappeClient().call<Record<string, unknown> | undefined>('frappe.client.get_value', {
            doctype,
            filters: rawFilters,
            fieldname: fields.length === 1 ? fields[0] : fields,
          });
          if (callback) callback(msg);
          return { message: msg };
        } catch (err) {
          console.warn(`[DeskRuntime] frappe.db.get_value("${doctype}") failed:`, err);
          if (callback) callback(undefined);
          return { message: undefined };
        }
      },
      async get_single_value(doctype: string, fieldname: string) {
        try {
          return await getFrappeClient().call('frappe.client.get_single_value', { doctype, field: fieldname });
        } catch {
          return undefined;
        }
      },
      async get_list(doctype: string, options: Record<string, unknown> = {}) {
        const result = await getFrappeClient().getList({
          doctype,
          fields: (options.fields as string[] | undefined) ?? ['name'],
          filters: normalizeFrappeFilters(options.filters),
          pageLength: (options.limit as number | undefined) ?? 20,
          start: (options.start as number | undefined) ?? 0,
          orderBy: options.order_by as string | undefined,
        });
        return result.rows;
      },
      async get_link_options(doctype: string, txt = '', filters?: unknown) {
        return getFrappeClient().searchLink({ doctype, txt, filters });
      },
      async get_doc(doctype: string, name?: string) {
        const res = await getFrappeClient().getDoc(doctype, name ?? doctype);
        return res.doc;
      },
      async set_value(doctype: string, name: string, fieldname: string | Record<string, unknown>, value?: unknown) {
        return getFrappeClient().call('frappe.client.set_value', {
          doctype,
          name,
          fieldname,
          ...(value !== undefined ? { value } : {}),
        });
      },
      async count(doctype: string, options?: { filters?: unknown }) {
        return getFrappeClient().getCount({
          doctype,
          filters: normalizeFrappeFilters(options?.filters),
        });
      },
      async exists(doctype: string, name: string) {
        const c = await getFrappeClient().getCount({ doctype, filters: [['name', '=', name]] });
        return (c ?? 0) > 0;
      },
    },

    datetime: {
      ...deskDatetime,
      now_date: deskDatetime.nowdate,
      now_time: () => {
        const d = new Date();
        return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
      },
      obj_to_str: (d: Date) => deskMoment(d).format('YYYY-MM-DD'),
      get_day_diff: deskDatetime.get_diff,
      month_start: (d?: string | Date) => deskMoment(d).startOf('month').format('YYYY-MM-DD'),
      month_end: (d?: string | Date) => deskMoment(d).endOf('month').format('YYYY-MM-DD'),
      year_start: (d?: string | Date) => deskMoment(d).startOf('year').format('YYYY-MM-DD'),
      year_end: (d?: string | Date) => deskMoment(d).endOf('year').format('YYYY-MM-DD'),
      moment: deskMoment,
    },

    utils: {
      flt: deskFlt,
      cint: deskCint,
      cstr: deskCstr,
      roundNumber,
      sum: (arr: unknown[]) => (Array.isArray(arr) ? arr.reduce<number>((acc, x) => acc + deskFlt(x), 0) : 0),
      comma_and(arr: unknown[], addQuotes = true) {
        if (!Array.isArray(arr) || arr.length === 0) return '';
        const list = addQuotes ? arr.map((x) => `'${String(x)}'`) : arr.map(String);
        if (list.length === 1) return list[0];
        return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
      },
      comma_or(arr: unknown[], addQuotes = true) {
        if (!Array.isArray(arr) || arr.length === 0) return '';
        const list = addQuotes ? arr.map((x) => `'${String(x)}'`) : arr.map(String);
        if (list.length === 1) return list[0];
        return `${list.slice(0, -1).join(', ')} or ${list[list.length - 1]}`;
      },
      escape_html(str: unknown) {
        return String(str ?? '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');
      },
      strip_html: stripHtmlTags,
      html2text: stripHtmlTags,
      get_form_link(doctype: string, name: string, html = false, display?: string) {
        const url = `/doctype/${encodeURIComponent(doctype)}/${encodeURIComponent(name)}`;
        if (!html) return url;
        return `<a href="${url}">${runtime.utils.escape_html(display ?? name)}</a>`;
      },
      icon: () => '',
      play_sound: () => undefined,
      bind_actions_with_object: () => undefined,
      is_empty(val: unknown) {
        if (val === null || val === undefined || val === '') return true;
        if (Array.isArray(val)) return val.length === 0;
        if (typeof val === 'object') return Object.keys(val as Record<string, unknown>).length === 0;
        return false;
      },
      unique: <T>(arr: T[]) => (Array.isArray(arr) ? Array.from(new Set(arr)) : []),
      filter_dict: <T extends Record<string, unknown>>(list: T[], filters: Record<string, unknown>) =>
        Array.isArray(list)
          ? list.filter((row) => Object.entries(filters).every(([k, v]) => row[k] === v))
          : [],
      sleep: (ms: number) => new Promise<void>((res) => setTimeout(res, ms)),
    },

    ui: {
      Controller: DeskUiControllerBase,
      Dialog: DeskDialogCtor as unknown as new (opts?: DeskDialogOptions) => DeskDialogInstance,
      toolbar: {},
      keys: {
        on: () => undefined,
        add_shortcut: () => undefined,
      },
      form: {
        Controller: DeskUiControllerBase,
        ControlData: DeskControlBase,
        ControlLink: DeskControlBase,
        ControlSelect: DeskControlBase,
        ControlInt: DeskControlBase,
        ControlFloat: DeskControlBase,
        ControlCurrency: DeskControlBase,
        ControlDate: DeskControlBase,
        QuickEntryForm: DeskQuickEntryFormBase,
        MultiSelectDialog: DeskMultiSelectDialogCtor as unknown as new (
          opts: DeskMultiSelectDialogOptions,
        ) => DeskMultiSelectDialogInstance,
        handlers: handlerRegistry,
        link_formatters: linkFormatters,
        on: registerFormHandler,
        on_change: registerFormHandler,
        trigger(doctype: string, event: string, cdt?: string, cdn?: string) {
          if (activeFrm && activeFrm.doctype === doctype) {
            const entries = getAllHandlers(doctype, event);
            for (const entry of entries) {
              try {
                entry.fn(activeFrm, cdt ?? doctype, cdn ?? activeFrm.docname);
              } catch (err) {
                console.warn(`[DeskRuntime] ${doctype}.${event} failed:`, err);
              }
            }
          }
        },
        get_handlers: getAllHandlers,
      },
    },

    form: {
      link_formatters: linkFormatters,
    },

    help: {
      help_links: {},
    },

    msgprint(msg, title) {
      const opts = typeof msg === 'string' ? { message: msg, title } : msg;
      const text = stripHtmlTags(opts.message ?? '');
      const indicator = String(opts.indicator ?? '').toLowerCase();
      toast({
        title: String(opts.title || title || 'Notice'),
        description: text,
        variant: indicator === 'red' ? 'destructive' : undefined,
      });
    },

    show_alert(msg) {
      const opts = typeof msg === 'string' ? { message: msg } : msg;
      toast({
        title: stripHtmlTags(opts.message ?? ''),
        variant: String(opts.indicator ?? '').toLowerCase() === 'red' ? 'destructive' : undefined,
      });
    },

    confirm(message, ifYes, ifNo) {
      const confirmed = typeof window !== 'undefined' && typeof window.confirm === 'function'
        ? window.confirm(stripHtmlTags(message))
        : true;
      if (confirmed) ifYes?.();
      else ifNo?.();
      return confirmed;
    },

    prompt(fields, callback, title = 'Enter Value', primaryLabel = 'Submit') {
      const fieldList = Array.isArray(fields)
        ? fields
        : [{ ...(fields as Record<string, unknown>), fieldname: String((fields as Record<string, unknown>).fieldname || 'value') }];
      const dialog = createDeskDialog({
        title,
        fields: fieldList as DeskDialogOptions['fields'],
        primary_action_label: primaryLabel,
        primary_action(values) {
          dialog.hide();
          callback(values);
        },
      });
      dialog.show();
      return dialog;
    },

    throw(msg: string): never {
      const cleaned = stripHtmlTags(msg);
      toast({
        title: 'Validation Error',
        description: cleaned,
        variant: 'destructive',
      });
      runtime.validated = false;
      throw new Error(cleaned);
    },

    set_route(...args: unknown[]) {
      const resolved = resolveDeskRoute(args);
      routeHistory.push(resolved);
      navigateDeskRoute(args);
    },

    get_route() {
      if (typeof window === 'undefined') return [];
      const parts = window.location.pathname.split('/').filter(Boolean);
      if (parts[0] === 'doctype' && parts[1]) {
        if (parts[2] === 'calendar' || parts[2] === 'kanban') {
          return ['List', decodeURIComponent(parts[1]), parts[2]];
        }
        if (parts[2]) {
          return ['Form', decodeURIComponent(parts[1]), decodeURIComponent(parts[2])];
        }
        return ['List', decodeURIComponent(parts[1])];
      }
      if (parts[0] === 'reports' && parts[1]) {
        return ['query-report', decodeURIComponent(parts[1])];
      }
      return parts.map(decodeURIComponent);
    },

    get_prev_route() {
      if (routeHistory.length >= 2) {
        return routeHistory[routeHistory.length - 2].split('/').filter(Boolean);
      }
      return [];
    },

    new_doc(doctype: string, opts?: Record<string, unknown>, initCallback?: (doc: Record<string, unknown>) => void) {
      const doc = runtime.model.get_new_doc(doctype);
      if (opts && typeof opts === 'object') {
        Object.assign(doc, opts);
        runtime.route_options = { ...opts };
      }
      initCallback?.(doc);
      runtime.set_route('Form', doctype, String(doc.name));
    },

    listview_settings: getListViewSettingsStore(),
    views: {
      calendar: {},
    },
    treeview_settings: {},
    query_reports: {},
    query_report: null,
  };

  // Expose cur_frm and cur_list as configurable getters on window/globalThis
  Object.defineProperty(target, 'cur_frm', {
    configurable: true,
    get: () => activeFrm,
    set: (val: ActiveFrmHandle | null) => {
      activeFrm = val;
    },
  });
  Object.defineProperty(target, 'cur_list', {
    configurable: true,
    get: () => curListShim,
    set: (val: unknown) => {
      curListShim = val;
    },
  });

  // Expose frappe and locals on window/globalThis and re-bind extend_cscript safely
  target.frappe = runtime;
  target.locals = localsStore;
  target.extend_cscript = deskExtendCscript;
  // Backward-compatible Desk permission constants (frappe/public/js/frappe/model/perm.js)
  Object.assign(target, {
    READ: 'read',
    WRITE: 'write',
    CREATE: 'create',
    DELETE: 'delete',
    SUBMIT: 'submit',
    CANCEL: 'cancel',
    AMEND: 'amend',
  });

  singletonFrappe = runtime;
  return runtime;
}

export function applyBootPayload(boot: DeskBootPayload): void {
  const frappe = getOrCreateFrappeRuntime();
  const mergedUser = {
    ...(frappe.boot.user ?? {}),
    ...(boot.user ?? {}),
  };
  if (!Array.isArray(boot.user?.in_create)) {
    mergedUser.in_create = Array.isArray(mergedUser.can_create)
      ? mergedUser.can_create
      : Array.isArray(mergedUser.in_create)
        ? mergedUser.in_create
        : [];
  }
  frappe.boot = {
    ...frappe.boot,
    ...boot,
    user: mergedUser,
    docs: Array.isArray(boot.docs)
      ? boot.docs
      : Array.isArray(frappe.boot.docs)
        ? frappe.boot.docs
        : [],
  };
  if (boot.sysdefaults && typeof boot.sysdefaults === 'object') {
    Object.assign(frappe.sys_defaults, boot.sysdefaults);
  }
  if (boot.user?.defaults && typeof boot.user.defaults === 'object') {
    Object.assign(frappe.user_defaults, boot.user.defaults);
  }
  frappe.defaults.load_user_permission_from_boot();
  frappe.perm.doctype_perm = {};
  const bootUserName = typeof mergedUser.name === 'string' ? mergedUser.name : null;
  const bootRoles = Array.isArray(mergedUser.roles)
    ? mergedUser.roles.filter((r): r is string => typeof r === 'string' && r.length > 0)
    : [];
  if (bootUserName || bootRoles.length > 0) {
    setPermissionSession(bootUserName, bootRoles);
  }
  if (boot.__messages && typeof boot.__messages === 'object') {
    Object.assign(frappe._messages, boot.__messages);
  }
  if (Array.isArray(boot.docs) && boot.docs.length > 0) {
    syncDocsIntoLocals(boot.docs);
  }
}

export function resetFrappeRuntimeState(): void {
  for (const key of Object.keys(localsStore)) {
    if (key === 'DocType') {
      localsStore.DocType = {};
    } else {
      delete localsStore[key];
    }
  }
  for (const dt of Object.keys(handlerRegistry)) {
    delete handlerRegistry[dt];
  }
  for (const dt of Object.keys(docfieldMap)) {
    delete docfieldMap[dt];
  }
  pendingMappedDocs.clear();
  pendingAjaxPromises.clear();
  afterAjaxCallbacks.length = 0;
  routeHistory = [];
  activeFrm = null;
  curListShim = null;
  setPermissionSession(null, []);

  if (singletonFrappe) {
    singletonFrappe.boot = {
      user: {
        name: 'Administrator',
        roles: [],
        in_create: [],
        defaults: {},
      },
      sysdefaults: {},
      versions: {},
      docs: [],
    };
    singletonFrappe.sys_defaults = {};
    singletonFrappe.user_defaults = {};
    singletonFrappe._messages = {};
    singletonFrappe.route_options = null;
    singletonFrappe.flags = {};
    singletonFrappe.views.calendar = {};
    singletonFrappe.query_reports = {};
    singletonFrappe.query_report = null;
    singletonFrappe.perm.doctype_perm = {};
    singletonFrappe.defaults._user_permissions = undefined;
  }
}
