// The one interface all network access goes through (1A, Wave 1 frozen contract). Every RPC
// shape here was verified against a live container, not assumed — see
// src/test/fixtures/frappe/ and docs/agent-rules/frappe-api.md for the corrections this caught.

import type {
  Document,
  DocInfo,
  DocPerm,
  DocTypeMeta,
  GetListArgs,
  LinkOption,
  UploadedFile,
  UploadFileArgs,
} from '../../core/types';
import { FrappeApiError, buildApiError, parseServerMessages, type ServerMessage } from './errors';
import { withCsrfHeader, setCsrfToken as setCsrfTokenState } from './csrf';
import { getRuntimeConfig } from './config';
import { parseLoggedUserResponse, type LoggedUserSession } from './userSession';
import {
  getCountResultSchema,
  getDocEnvelopeSchema,
  getMetaEnvelopeSchema,
  parseRpcPayload,
  parseUserSettings,
  reportViewResultSchema,
  saveDocsEnvelopeSchema,
  searchLinkEnvelopeSchema,
  uploadFileEnvelopeSchema,
} from './schemas';

export const STORAGE_KEY_URL = 'erpnext_url';
const STORAGE_KEY_SESSION = 'erpnext_session';

export interface FrappeClient {
  getBaseUrl(): string;
  setBaseUrl(url: string): void;
  call<T>(method: string, args?: Record<string, unknown>): Promise<T>;
  /** For endpoints that return top-level keys outside `.message` (e.g. `results`, `docs`). */
  callRaw<T = Record<string, unknown>>(method: string, args?: Record<string, unknown>): Promise<T>;
  /** Reads a REST resource directly (`GET /api/resource/:doctype/:name`). */
  getResource<T = Record<string, unknown>>(doctype: string, name: string): Promise<T>;
  login(username: string, password: string): Promise<boolean>;
  logout(): Promise<void>;
  getCurrentUserSession(): Promise<LoggedUserSession | null>;
  getDoc(doctype: string, name: string): Promise<{ doc: Document; docinfo: DocInfo }>;
  saveDoc(
    doc: Document & { __islocal?: 0 | 1 },
    action: 'Save' | 'Submit' | 'Cancel' | 'Update'
  ): Promise<{ doc: Document; docinfo: DocInfo; messages: ServerMessage[]; localname?: string }>;
  getList<TRow = Record<string, unknown>>(
    args: GetListArgs
  ): Promise<{ rows: TRow[]; keys: readonly string[]; totalCount: number | null; hasMore: boolean }>;
  getCount(args: { doctype: string; filters?: GetListArgs['filters']; limit?: number }): Promise<number | null>;
  getMeta(doctype: string): Promise<{
    meta: DocTypeMeta;
    childMetas: Record<string, DocTypeMeta>;
    docperms: DocPerm[];
    userSettings?: Record<string, unknown>;
  }>;
  deleteDoc(doctype: string, name: string): Promise<void>;
  uploadFile(args: UploadFileArgs): Promise<UploadedFile>;
  /** For endpoints that return a raw file (Content-Disposition: attachment) instead of JSON —
   *  export_query, download_template, download_import_log, and friends all share this shape. */
  downloadFile(method: string, args?: Record<string, unknown>): Promise<{ blob: Blob; filename: string }>;
  /** The session probe — a 401/403 here means "not logged in", not "permission denied on this doc". */
  getLoggedUser(): Promise<string>;
  searchLink(args: {
    doctype: string;
    txt: string;
    filters?: unknown;
    query?: string;
    ignoreUserPermissions?: boolean;
  }): Promise<LinkOption[]>;
  setCsrfToken(token: string | null): void;
  onAuthFailure(cb: (e: FrappeApiError) => void): () => void;
}

class FrappeClientImpl implements FrappeClient {
  private baseUrl: string;
  private authFailureHandlers = new Set<(e: FrappeApiError) => void>();

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  setBaseUrl(url: string): void {
    this.baseUrl = url.replace(/\/$/, '');
  }

  setCsrfToken(token: string | null): void {
    setCsrfTokenState(token);
  }

  onAuthFailure(cb: (e: FrappeApiError) => void): () => void {
    this.authFailureHandlers.add(cb);
    return () => this.authFailureHandlers.delete(cb);
  }

  private async request(path: string, init: RequestInit = {}): Promise<unknown> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      credentials: 'include',
      headers: withCsrfHeader({
        Accept: 'application/json',
        ...(init.body && !(init.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
        ...init.headers,
      }),
    });

    if (!res.ok) {
      const error = await buildApiError(res);
      if (error.isAuthFailure) {
        for (const handler of this.authFailureHandlers) handler(error);
      }
      throw error;
    }

    // 204/empty-body responses (e.g. frappe.client.delete) — nothing to parse.
    const text = await res.text();
    if (!text) return {};
    return JSON.parse(text);
  }

  async call<T>(method: string, args: Record<string, unknown> = {}): Promise<T> {
    const body = await this.callRaw<{ message: T }>(method, args);
    return body.message;
  }

  async callRaw<T = Record<string, unknown>>(
    method: string,
    args: Record<string, unknown> = {}
  ): Promise<T> {
    const body = await this.request(`/api/method/${method}`, {
      method: 'POST',
      body: JSON.stringify(args),
    });
    return body as T;
  }

  async getResource<T = Record<string, unknown>>(doctype: string, name: string): Promise<T> {
    const body = await this.request(`/api/resource/${doctype}/${name}`);
    return body as T;
  }

  async login(username: string, password: string): Promise<boolean> {
    setCsrfTokenState(null);
    const body = (await this.request('/api/method/login', {
      method: 'POST',
      body: JSON.stringify({ usr: username, pwd: password }),
    })) as { message?: string };
    if (body.message === 'Logged In') {
      if (typeof window !== 'undefined') {
        localStorage.setItem(
          STORAGE_KEY_SESSION,
          JSON.stringify({ username, url: this.baseUrl, timestamp: Date.now() })
        );
      }
      return true;
    }
    throw new Error('Login failed');
  }

  async logout(): Promise<void> {
    try {
      await this.request('/api/method/logout', { method: 'POST' });
    } finally {
      setCsrfTokenState(null);
      if (typeof window !== 'undefined') {
        localStorage.removeItem(STORAGE_KEY_SESSION);
      }
    }
  }

  async getCurrentUserSession(): Promise<LoggedUserSession | null> {
    try {
      const body = await this.request('/api/method/frappe.auth.get_logged_user', {
        method: 'GET',
      });
      return parseLoggedUserResponse(body);
    } catch {
      return null;
    }
  }

  async getDoc(doctype: string, name: string): Promise<{ doc: Document; docinfo: DocInfo }> {
    const params = new URLSearchParams({ doctype, name });
    const raw = await this.request(`/api/method/frappe.desk.form.load.getdoc?${params}`);
    const body = parseRpcPayload(getDocEnvelopeSchema, raw, 'frappe.desk.form.load.getdoc');
    const doc = body.docs?.[0] as Document | undefined;
    if (!doc) {
      // getdoc returns `{ docs: [] }` on a missing record — never an HTTP 404 (verified).
      throw new FrappeApiError(`${doctype} ${name} not found`, { httpStatus: 404 });
    }
    return { doc, docinfo: (body.docinfo ?? {}) as DocInfo };
  }

  async saveDoc(
    doc: Document & { __islocal?: 0 | 1 },
    action: 'Save' | 'Submit' | 'Cancel' | 'Update'
  ): Promise<{ doc: Document; docinfo: DocInfo; messages: ServerMessage[]; localname?: string }> {
    const params = new URLSearchParams({ doc: JSON.stringify(doc), action });
    const raw = await this.request('/api/method/frappe.desk.form.save.savedocs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
    });
    const body = parseRpcPayload(saveDocsEnvelopeSchema, raw, 'frappe.desk.form.save.savedocs');

    const saved = body.docs?.[0] as (Document & { localname?: string }) | undefined;
    if (!saved) throw new FrappeApiError('savedocs returned no document', { httpStatus: 500 });

    const { localname, ...savedDoc } = saved;
    return {
      doc: savedDoc,
      docinfo: (body.docinfo ?? {}) as DocInfo,
      messages: parseServerMessages(body._server_messages ?? undefined),
      localname,
    };
  }

  async getList<TRow = Record<string, unknown>>(
    args: GetListArgs
  ): Promise<{ rows: TRow[]; keys: readonly string[]; totalCount: number | null; hasMore: boolean }> {
    const pageLength = args.pageLength ?? 20;
    const start = args.start ?? 0;
    // Frappe Desk always sends `filters: []` (never omits it); Virtual DocTypes like
    // `Bulk Transaction Log` iterate `args.get("filters")` and crash with
    // `TypeError: 'NoneType' object is not iterable` when the key is absent.
    const filters = args.filters ?? [];

    const [rawListResult, totalCount] = await Promise.all([
      this.call<unknown>('frappe.desk.reportview.get', {
        doctype: args.doctype,
        fields: args.fields,
        filters,
        order_by: args.orderBy,
        start,
        page_length: pageLength,
      }),
      this.getCount({ doctype: args.doctype, filters }),
    ]);
    const listResult = parseRpcPayload(
      reportViewResultSchema,
      rawListResult,
      'frappe.desk.reportview.get'
    );

    // compress() early-returns the bare input when the result set is empty, so `keys`/`values`
    // may simply be absent rather than present-but-empty — guard it (verified crash source).
    const isEmptyResult = Array.isArray(listResult) || listResult == null;
    const keys = isEmptyResult ? [] : (listResult.keys ?? []);
    const values = isEmptyResult ? [] : (listResult.values ?? []);
    const rows = values.map((row) => {
      const record: Record<string, unknown> = {};
      keys.forEach((key, i) => (record[key] = row[i]));
      return record as TRow;
    });

    return {
      rows,
      keys,
      totalCount,
      hasMore: totalCount === null ? rows.length === pageLength : start + rows.length < totalCount,
    };
  }

  async getCount(args: { doctype: string; filters?: GetListArgs['filters']; limit?: number }): Promise<number | null> {
    const raw = await this.call<unknown>('frappe.desk.reportview.get_count', {
      doctype: args.doctype,
      filters: args.filters ?? [],
    });
    const result = parseRpcPayload(getCountResultSchema, raw, 'frappe.desk.reportview.get_count');
    // null means the backend hit its 1-second statement timeout (or a Virtual DocType returned no count) — genuinely unknown, not zero.
    return result ?? null;
  }

  async getMeta(doctype: string): Promise<{
    meta: DocTypeMeta;
    childMetas: Record<string, DocTypeMeta>;
    docperms: DocPerm[];
    userSettings?: Record<string, unknown>;
  }> {
    // CRITICAL: `with_parent` MUST be '0'. Frappe's `getdoctype` uses `with_parent=1` only for
    // Report Builder — when passed for a child table (e.g. `Sales Invoice Item`), Frappe swaps
    // the response to the parent DocType (`Sales Invoice`) at `docs[0]`, causing every child
    // table to render its parent's fields! With `with_parent=0`, parent DocTypes still bundle
    // all child DocTypes, while child DocTypes return their own metadata cleanly.
    const params = new URLSearchParams({ doctype, with_parent: '0', save_user_settings: '0' });
    const raw = await this.request(`/api/method/frappe.desk.form.load.getdoctype?${params}`);
    const body = parseRpcPayload(getMetaEnvelopeSchema, raw, 'frappe.desk.form.load.getdoctype');
    const docs = (body.docs ?? []) as unknown as (DocTypeMeta & { permissions?: DocPerm[] })[];
    const meta = docs.find((d) => d.name === doctype) ?? docs[0];
    if (!meta) throw new FrappeApiError(`No meta returned for ${doctype}`, { httpStatus: 404 });

    const childMetas: Record<string, DocTypeMeta> = {};
    for (const entry of docs) {
      if (entry.name !== meta.name) {
        childMetas[entry.name] = entry;
      }
    }

    const userSettings = parseUserSettings(body.user_settings);

    return { meta, childMetas, docperms: meta.permissions ?? [], userSettings };
  }

  async deleteDoc(doctype: string, name: string): Promise<void> {
    await this.call('frappe.client.delete', { doctype, name });
  }

  async uploadFile(args: UploadFileArgs): Promise<UploadedFile> {
    const form = new FormData();
    form.append('file', args.file, args.file.name);
    form.append('is_private', args.isPrivate ? '1' : '0');
    if (args.doctype) form.append('doctype', args.doctype);
    if (args.docname) form.append('docname', args.docname);
    if (args.fieldname) form.append('fieldname', args.fieldname);
    form.append('folder', args.folder ?? 'Home');

    const raw = await this.request('/api/method/upload_file', {
      method: 'POST',
      body: form,
    });
    const body = parseRpcPayload(uploadFileEnvelopeSchema, raw, 'upload_file');
    return body.message as unknown as UploadedFile;
  }

  async downloadFile(method: string, args: Record<string, unknown> = {}): Promise<{ blob: Blob; filename: string }> {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(args)) {
      if (value === undefined) continue;
      params.append(key, typeof value === 'string' ? value : JSON.stringify(value));
    }

    const res = await fetch(`${this.baseUrl}/api/method/${method}`, {
      method: 'POST',
      credentials: 'include',
      headers: withCsrfHeader({ 'Content-Type': 'application/x-www-form-urlencoded' }),
      body: params.toString(),
    });

    if (!res.ok) {
      const error = await buildApiError(res);
      if (error.isAuthFailure) {
        for (const handler of this.authFailureHandlers) handler(error);
      }
      throw error;
    }

    const blob = await res.blob();
    // Server always sets this on a real attachment response; "download" is a fallback name only.
    const disposition = res.headers.get('Content-Disposition') || '';
    const filename = disposition.match(/filename="?([^";]+)"?/)?.[1] ?? 'download';
    return { blob, filename };
  }

  async getLoggedUser(): Promise<string> {
    const body = await this.request('/api/method/frappe.auth.get_logged_user', {
      method: 'GET',
    });
    return parseLoggedUserResponse(body)?.user ?? '';
  }

  async searchLink(args: {
    doctype: string;
    txt: string;
    filters?: unknown;
    query?: string;
    ignoreUserPermissions?: boolean;
  }): Promise<LinkOption[]> {
    const raw = await this.request('/api/method/frappe.desk.search.search_link', {
      method: 'POST',
      body: JSON.stringify({
        doctype: args.doctype,
        txt: args.txt,
        filters: args.filters,
        ...(args.query ? { query: args.query } : {}),
        ...(args.ignoreUserPermissions ? { ignore_user_permissions: 1 } : {}),
      }),
    });
    const body = parseRpcPayload(
      searchLinkEnvelopeSchema,
      raw,
      'frappe.desk.search.search_link'
    );
    return (body.message ?? body.results ?? []).map((item) => ({
      ...item,
      value: item.value,
      label: item.label ?? undefined,
      description: item.description ?? undefined,
    }));
  }
}

let clientInstance: FrappeClientImpl | null = null;

export function createFrappeClient(baseUrl: string): FrappeClient {
  clientInstance = new FrappeClientImpl(baseUrl);
  return clientInstance;
}

export interface InitializeFrappeClientOptions {
  /** When false, never read from or persist to `localStorage` (used when backend URL is locked). */
  persist?: boolean;
}

/** Initialize the singleton `FrappeClient`, optionally persisting the URL to `localStorage`. */
export function initializeFrappeClient(
  url?: string,
  options?: InitializeFrappeClientOptions
): FrappeClient {
  const persist = options?.persist !== false;
  const storedUrl =
    persist && typeof window !== 'undefined' ? localStorage.getItem(STORAGE_KEY_URL) || '' : '';
  const targetUrl = persist ? url || storedUrl : (url ?? '');
  const client = createFrappeClient(targetUrl);
  if (persist && typeof window !== 'undefined' && url) {
    localStorage.setItem(STORAGE_KEY_URL, targetUrl.replace(/\/$/, ''));
  }
  return client;
}

/** Return the singleton `FrappeClient`, initializing lazily from runtime config if needed. */
export function ensureFrappeClient(): FrappeClient {
  if (!clientInstance) {
    const runtimeConfig = getRuntimeConfig();
    return initializeFrappeClient(runtimeConfig.backendUrl || undefined, {
      persist: !runtimeConfig.lockBackendUrl,
    });
  }
  return clientInstance;
}

export function getFrappeClient(): FrappeClient {
  if (!clientInstance) {
    throw new Error('FrappeClient not initialized — call createFrappeClient(baseUrl) first.');
  }
  return clientInstance;
}

/** Test-only helper returning the singleton if initialized, or null without throwing. */
export function getOptionalFrappeClient(): FrappeClient | null {
  return clientInstance;
}

/** Test-only escape hatch to clear the cached FrappeClient singleton. */
export function __resetFrappeClientForTests(): void {
  clientInstance = null;
}
