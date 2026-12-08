/// <reference types="vite/client" />
// Runtime backend configuration. Prefers a same-origin `/config.json` fetched at boot
// (one SPA build, many deployments) over build-time VITE_ variables — the backend/SPA origin
// pairing is a deployment property, not a user preference.
//
// When `lockBackendUrl` is false (default), a user can type an instance URL at login (see
// LoginForm) for multi-instance/demo use; the dangerous `https://demo.erpnext.com` default is
// gone — a misconfigured build with no `/config.json` and no user input fails closed (empty
// string) instead of silently posting credentials to a public demo server.

export interface RuntimeConfig {
  /** Default Frappe backend origin, e.g. "https://erp.acme.com". Empty if unset. */
  backendUrl: string;
  /** When true, hides the Instance URL field on LoginForm and ignores localStorage overrides. */
  lockBackendUrl: boolean;
  /** @deprecated Use backendUrl */
  benchUrl: string;
}

let cached: RuntimeConfig | null = null;
let programmaticOverride: Partial<RuntimeConfig> | null = null;

function getEnvDefaults(): { backendUrl: string; lockBackendUrl: boolean } {
  // Must stay the literal `import.meta.env.X` — Vite replaces these statically at build time,
  // so aliasing `import.meta` (e.g. via a cast) silently drops the injected values.
  const envUrl = import.meta.env?.VITE_BACKEND_URL ? String(import.meta.env.VITE_BACKEND_URL) : '';
  const envLock = import.meta.env?.VITE_LOCK_BACKEND_URL === 'true';

  return {
    backendUrl: envUrl,
    lockBackendUrl: envLock,
  };
}

function applyOverride(
  base: { backendUrl: string; lockBackendUrl: boolean },
  override?: Partial<RuntimeConfig> | null
): RuntimeConfig {
  const overrideUrl = override?.backendUrl ?? override?.benchUrl;
  const backendUrl = typeof overrideUrl === 'string' ? overrideUrl : base.backendUrl;
  const lockBackendUrl =
    typeof override?.lockBackendUrl === 'boolean' ? override.lockBackendUrl : base.lockBackendUrl;

  return {
    backendUrl,
    lockBackendUrl,
    benchUrl: backendUrl,
  };
}

/**
 * Load runtime configuration from env defaults, `/config.json`, and any programmatic override.
 * Never throws; missing or invalid `/config.json` falls back to env defaults.
 */
export async function loadRuntimeConfig(forceReload = false): Promise<RuntimeConfig> {
  if (cached && !forceReload) return cached;

  const defaults = getEnvDefaults();
  let backendUrl = defaults.backendUrl;
  let lockBackendUrl = defaults.lockBackendUrl;

  try {
    const res = await fetch('/config.json', { cache: 'no-store' });
    if (res.ok) {
      const data = (await res.json()) as {
        backendUrl?: unknown;
        benchUrl?: unknown;
        lockBackendUrl?: unknown;
      } | null;
      const jsonUrl =
        typeof data?.backendUrl === 'string'
          ? data.backendUrl
          : typeof data?.benchUrl === 'string'
            ? data.benchUrl
            : undefined;
      if (jsonUrl !== undefined) {
        backendUrl = jsonUrl;
      }
      if (typeof data?.lockBackendUrl === 'boolean') {
        lockBackendUrl = data.lockBackendUrl;
      }
    }
  } catch {
    // /config.json is optional — a deployment without one just uses env/programmatic defaults.
  }

  cached = applyOverride({ backendUrl, lockBackendUrl }, programmaticOverride);
  return cached;
}

/** Synchronously return cached runtime config, or env/programmatic defaults if not yet loaded. */
export function getRuntimeConfig(): RuntimeConfig {
  if (cached) return cached;
  return applyOverride(getEnvDefaults(), programmaticOverride);
}

/** Programmatically override runtime config (e.g. from `createFrappeApp({ config })`). */
export function setRuntimeConfig(override: Partial<RuntimeConfig>): void {
  const nextUrl = override.backendUrl ?? override.benchUrl;
  programmaticOverride = {
    ...programmaticOverride,
    ...override,
    ...(nextUrl !== undefined ? { backendUrl: nextUrl, benchUrl: nextUrl } : {}),
  };

  if (cached) {
    cached = applyOverride(cached, programmaticOverride);
  }
}

/** Test-only escape hatch — clears both cached `/config.json` and programmatic overrides. */
export function __resetRuntimeConfigCache(): void {
  cached = null;
  programmaticOverride = null;
}
