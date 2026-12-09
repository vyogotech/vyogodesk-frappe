/**
 * Desk Boot & App Bundle Loader (`GET /app` primary + `/assets/assets.json` fallback).
 *
 * Discovers installed Frappe apps (`erpnext`, `hrms`, custom apps), extracts `frappe.boot`
 * JSON safely (balanced-brace parser — no `eval` on HTML), skips Frappe core's own jQuery
 * Desk UI bundles (`/assets/frappe/...`), and evaluates non-core `app_include_js` bundles
 * against the shared headless Desk runtime once per authenticated session.
 */

import { ShellRegistry } from '../../core/registry/ShellRegistry';
import { getFrappeClient } from '../api/client';
import { getCsrfToken } from '../api/csrf';
import { getFrappeApp } from '../frappe';
import {
  applyBootPayload,
  getOrCreateFrappeRuntime,
  resetFrappeRuntimeState,
  withHandlerRegistrationContext,
  type DeskBootPayload,
  type HandlerSource,
} from './frappeGlobal';
import { deskDialogStore } from './dialogBridge';
import { deskMultiSelectStore } from './multiSelectDialogBridge';

const loadedBundleUrls = new Set<string>();
const failedBundleUrls = new Set<string>();
let bootInitializePromise: Promise<void> | null = null;
let runtimeBootstrapped = false;
let cachedAppHtml: string | null = null;
let csrfFetchPromise: Promise<string | null> | null = null;

export function isDeskRuntimeEnabled(): boolean {
  return ShellRegistry.getConfig().deskRuntime !== false;
}

export function isDeskRuntimeReady(): boolean {
  return runtimeBootstrapped;
}

export function awaitDeskRuntimeIfBooting(): Promise<void> {
  return bootInitializePromise ?? Promise.resolve();
}

/**
 * Safely extracts the embedded `frappe.boot = { ... }` JSON literal from Frappe `/app` HTML
 * using a balanced-brace scanner (respecting string literals and escape sequences).
 */
export function extractBootJsonFromAppHtml(html: string): DeskBootPayload | null {
  if (!html) return null;
  const assignMatch = /(?:window\.)?frappe\.boot\s*=\s*\{/.exec(html);
  if (!assignMatch) return null;

  const startIdx = html.indexOf('{', assignMatch.index);
  if (startIdx < 0) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = startIdx; i < html.length; i += 1) {
    const ch = html[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (inString) {
      if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        const jsonSlice = html.slice(startIdx, i + 1);
        try {
          return JSON.parse(jsonSlice) as DeskBootPayload;
        } catch {
          return null;
        }
      }
    }
  }

  return null;
}

/**
 * Extracts non-core app JS bundle URLs (`app_include_js`) from `/app` HTML, filtering out
 * Frappe core UI bundles (`/assets/frappe/...`).
 */
export function extractAppBundleUrlsFromAppHtml(html: string): string[] {
  if (!html) return [];
  const urls: string[] = [];
  const seen = new Set<string>();
  const scriptRe = /<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi;

  let match: RegExpExecArray | null;
  while ((match = scriptRe.exec(html)) !== null) {
    const rawSrc = match[1].trim();
    if (!rawSrc.includes('/assets/')) continue;
    if (rawSrc.includes('/assets/frappe/')) continue;
    if (!/\.bundle(?:\.[A-Za-z0-9_-]+)?\.js(?:\?.*)?$/i.test(rawSrc)) continue;

    // Normalize relative path if full URL points to same host `/assets/...`
    const assetsIdx = rawSrc.indexOf('/assets/');
    const normalized = assetsIdx >= 0 ? rawSrc.slice(assetsIdx) : rawSrc;
    if (!seen.has(normalized)) {
      seen.add(normalized);
      urls.push(normalized);
    }
  }

  return urls;
}

/**
 * Evaluates a Desk JS payload (app bundle, `meta.__js`, `meta.__list_js`, `meta.__calendar_js`)
 * in global scope inside the specified handler registration context. Errors are logged and isolated.
 */
export function evaluateDeskScript(
  code: string,
  label: string,
  source: HandlerSource,
  ownerDoctype?: string,
): boolean {
  if (!code || !code.trim()) return false;
  getOrCreateFrappeRuntime();

  return withHandlerRegistrationContext(source, ownerDoctype, () => {
    try {
      const wrapped = `${code}\n//# sourceURL=${label}`;
      (0, eval)(wrapped);
      return true;
    } catch (err) {
      console.warn(`[DeskRuntime] Failed evaluating script (${label}):`, err);
      return false;
    }
  });
}

function getBaseOrigin(): string {
  try {
    return getFrappeApp().getBaseUrl().replace(/\/$/, '');
  } catch {
    return '';
  }
}

function resolveAssetUrl(assetPath: string): string {
  if (/^https?:\/\//i.test(assetPath)) return assetPath;
  const base = getBaseOrigin();
  const normalizedPath = assetPath.startsWith('/') ? assetPath : `/assets/${assetPath}`;
  return `${base}${normalizedPath}`;
}

async function fetchAndLoadBundle(assetPath: string): Promise<void> {
  if (loadedBundleUrls.has(assetPath) || failedBundleUrls.has(assetPath)) return;
  try {
    const url = resolveAssetUrl(assetPath);
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) {
      failedBundleUrls.add(assetPath);
      return;
    }
    const code = await res.text();
    evaluateDeskScript(code, assetPath, 'bundle');
    loadedBundleUrls.add(assetPath);
  } catch (err) {
    failedBundleUrls.add(assetPath);
    console.warn(`[DeskRuntime] Error loading bundle ${assetPath}:`, err);
  }
}

async function discoverBundlesViaAssetsManifest(existingApps?: string[]): Promise<string[]> {
  try {
    const manifestUrl = resolveAssetUrl('/assets/assets.json');
    const manifestRes = await fetch(manifestUrl, { credentials: 'include' });
    if (!manifestRes.ok) return [];
    const manifest = (await manifestRes.json()) as Record<string, string>;

    let apps = existingApps;
    if (!apps || apps.length === 0) {
      try {
        const versions = await getFrappeClient().call<
          Record<string, { version?: string; title?: string; branch?: string }>
        >('frappe.utils.change_log.get_versions');
        if (versions && typeof versions === 'object') {
          applyBootPayload({ versions });
          apps = Object.keys(versions);
        }
      } catch {
        apps = [];
      }
    }

    const candidates: string[] = [];
    for (const app of apps ?? []) {
      if (app === 'frappe') continue;
      const directKey = `${app}.bundle.js`;
      if (manifest[directKey]) {
        candidates.push(manifest[directKey]);
      }
    }

    // Fallback scan across manifest keys for `<non_frappe_app>.bundle.js` when get_versions was skipped
    if (candidates.length === 0) {
      for (const [key, value] of Object.entries(manifest)) {
        if (!key.endsWith('.bundle.js')) continue;
        if (typeof value !== 'string' || !value.includes('/assets/') || value.includes('/assets/frappe/')) {
          continue;
        }
        const bundleBase = key.replace(/\.bundle\.js$/, '');
        if (apps && apps.includes(bundleBase)) {
          candidates.push(value);
        } else if (!apps || apps.length === 0) {
          // Only pick canonical `<app>.bundle.js` top-level app bundles in blind fallback
          if (!key.includes('-') && !key.includes('_')) {
            candidates.push(value);
          }
        }
      }
    }

    return Array.from(new Set(candidates));
  } catch {
    return [];
  }
}

async function hydrateFallbackBoot(): Promise<void> {
  try {
    const client = getFrappeClient();
    const sysDefaults = await client.call<Record<string, unknown>>('frappe.client.get_value', {
      doctype: 'System Settings',
      filters: 'System Settings',
      fieldname: ['currency_precision', 'float_precision', 'date_format', 'time_format', 'number_format'],
    }).catch(() => undefined);

    const globalDefaults = await client.call<Record<string, unknown>>('frappe.client.get_value', {
      doctype: 'Global Defaults',
      filters: 'Global Defaults',
      fieldname: ['default_company', 'default_currency', 'country'],
    }).catch(() => undefined);

    applyBootPayload({
      sysdefaults: {
        ...(sysDefaults && typeof sysDefaults === 'object' ? sysDefaults : {}),
        ...(globalDefaults && typeof globalDefaults === 'object' ? globalDefaults : {}),
      },
    });
  } catch {
    // Optional metadata
  }
}

/**
 * Fetches `/app` once (reused by `initializeDeskRuntime`) to hydrate `X-Frappe-CSRF-Token`
 * whenever an authenticated session reloads without a cached token in memory/sessionStorage.
 */
export async function ensureDeskCsrfToken(): Promise<string | null> {
  const existing = getCsrfToken();
  if (existing) return existing;
  if (csrfFetchPromise) return csrfFetchPromise;

  csrfFetchPromise = (async () => {
    try {
      const appUrl = `${getBaseOrigin()}/app`;
      const res = await fetch(appUrl, {
        credentials: 'include',
        headers: { Accept: 'text/html' },
      });
      if (!res.ok) return null;
      const html = await res.text();
      cachedAppHtml = html;
      const csrfMatch = /frappe\.csrf_token\s*=\s*["']([^"']+)["']/.exec(html);
      if (csrfMatch?.[1]) {
        try {
          getFrappeClient().setCsrfToken(csrfMatch[1]);
        } catch {
          // FrappeClient may not be initialized in isolated unit tests
        }
        return csrfMatch[1];
      }
      return null;
    } catch {
      return null;
    } finally {
      csrfFetchPromise = null;
    }
  })();

  return csrfFetchPromise;
}

export function ensureDeskRuntimeInstalled(): void {
  if (!isDeskRuntimeEnabled()) return;
  getOrCreateFrappeRuntime();
}

export async function initializeDeskRuntime(): Promise<void> {
  if (!isDeskRuntimeEnabled()) return;
  getOrCreateFrappeRuntime();

  if (runtimeBootstrapped) return;
  if (bootInitializePromise) return bootInitializePromise;

  bootInitializePromise = (async () => {
    let bundleUrls: string[] = [];
    let gotBootFromApp = false;

    try {
      let html = cachedAppHtml;
      cachedAppHtml = null;

      if (!html) {
        const appUrl = `${getBaseOrigin()}/app`;
        const res = await fetch(appUrl, {
          credentials: 'include',
          headers: { Accept: 'text/html' },
        });
        if (res.ok) {
          html = await res.text();
        }
      }

      if (html) {
        const csrfMatch = /frappe\.csrf_token\s*=\s*["']([^"']+)["']/.exec(html);
        if (csrfMatch) {
          try {
            getFrappeClient().setCsrfToken(csrfMatch[1]);
          } catch {
            // FrappeClient may not be initialized yet in isolated unit tests
          }
        }
        const boot = extractBootJsonFromAppHtml(html);
        if (boot) {
          applyBootPayload(boot);
          gotBootFromApp = true;
        }
        bundleUrls = extractAppBundleUrlsFromAppHtml(html);
      }
    } catch {
      // Fall back to /assets/assets.json below
    }

    if (!gotBootFromApp) {
      await hydrateFallbackBoot();
    }

    if (bundleUrls.length === 0) {
      const runtime = getOrCreateFrappeRuntime();
      const bootVersions = runtime.boot.versions ? Object.keys(runtime.boot.versions) : [];
      bundleUrls = await discoverBundlesViaAssetsManifest(bootVersions);
    }

    for (const url of bundleUrls) {
      await fetchAndLoadBundle(url);
    }

    runtimeBootstrapped = true;
  })().finally(() => {
    bootInitializePromise = null;
  });

  return bootInitializePromise;
}

export function resetDeskRuntime(): void {
  loadedBundleUrls.clear();
  failedBundleUrls.clear();
  bootInitializePromise = null;
  runtimeBootstrapped = false;
  cachedAppHtml = null;
  csrfFetchPromise = null;
  deskDialogStore.resetAll();
  deskMultiSelectStore.resetAll();
  resetFrappeRuntimeState();
}
