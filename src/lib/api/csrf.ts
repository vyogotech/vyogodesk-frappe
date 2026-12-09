// CSRF token plumbing. There is no `window.csrf_token` to read in a standalone SPA — see
// docs/agent-rules/frappe-api.md. The bench's `allowed_referrers` allowlist is the real bypass
// mechanism; this module exists so a token CAN be sent when one is available (a future
// same-origin embed, or a value obtained out-of-band), not because this deployment currently has
// a way to fetch one itself.

const CSRF_STORAGE_KEY = 'vyogo_frappe_csrf_token';

function readStoredCsrfToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage?.getItem(CSRF_STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

function writeStoredCsrfToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (token) {
      window.sessionStorage?.setItem(CSRF_STORAGE_KEY, token);
    } else {
      window.sessionStorage?.removeItem(CSRF_STORAGE_KEY);
    }
  } catch {
    // Ignore restricted storage contexts
  }
}

let currentToken: string | null = readStoredCsrfToken();

export function setCsrfToken(token: string | null): void {
  currentToken = token;
  writeStoredCsrfToken(token);
}

export function getCsrfToken(): string | null {
  return currentToken;
}

/** Merges the CSRF header into a headers object only when a token has actually been set. */
export function withCsrfHeader(headers: HeadersInit = {}): HeadersInit {
  if (!currentToken) return headers;
  return { ...headers, 'X-Frappe-CSRF-Token': currentToken };
}
