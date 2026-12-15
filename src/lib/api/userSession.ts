/**
 * Session-identity and avatar-URL helpers shared across `FrappeAPI`, `FrappeClient`,
 * `AuthContext`, and extensions (`vyogodesk-frappe/sdk`).
 *
 * Handles both standard Frappe (`{ message: "user@example.com" }`) and rich gateway /
 * auth-service responses (`{ message: "Logged In", user: "user@example.com", full_name,
 * csrf_token, data: { email, first_name, last_name, full_name, user_image } }`), and
 * resolves `User.user_image` into a same-origin cookie-authenticated URL when backed by
 * Frappe `/files/`, `/private/files/`, `/api/method/download_file`, or `tenants/...`.
 */

export interface LoggedUserSession {
  user: string;
  email?: string;
  full_name?: string;
  first_name?: string;
  last_name?: string;
  user_image?: string;
  account_type?: string;
  csrf_token?: string;
}

const INVALID_LOGGED_USER_VALUES = new Set(['', 'guest', 'logged in']);

function readTrimmedString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function isValidLoggedUserId(value: string | undefined): value is string {
  return Boolean(value && !INVALID_LOGGED_USER_VALUES.has(value.toLowerCase()));
}

/**
 * Parses `GET /api/method/frappe.auth.get_logged_user` responses without ever returning
 * `"Logged In"` or `"Guest"` as the username.
 */
export function parseLoggedUserResponse(raw: unknown): LoggedUserSession | null {
  if (!raw || typeof raw !== 'object') return null;
  const root = raw as Record<string, unknown>;
  const data =
    root.data && typeof root.data === 'object' && !Array.isArray(root.data)
      ? (root.data as Record<string, unknown>)
      : {};
  const msgObj =
    root.message && typeof root.message === 'object' && !Array.isArray(root.message)
      ? (root.message as Record<string, unknown>)
      : {};

  const candidates = [
    readTrimmedString(root.user),
    readTrimmedString(data.email),
    readTrimmedString(data.name),
    readTrimmedString(data.user),
    readTrimmedString(msgObj.user),
    readTrimmedString(msgObj.email),
    readTrimmedString(root.message),
  ];

  const user = candidates.find(isValidLoggedUserId);
  if (!user) return null;

  const first_name = readTrimmedString(data.first_name) ?? readTrimmedString(root.first_name);
  const last_name = readTrimmedString(data.last_name) ?? readTrimmedString(root.last_name);
  const full_name =
    readTrimmedString(data.full_name) ??
    readTrimmedString(root.full_name) ??
    ([first_name, last_name].filter(Boolean).join(' ').trim() || undefined);
  const email = readTrimmedString(data.email) ?? (user.includes('@') ? user : undefined);
  const user_image = readTrimmedString(data.user_image) ?? readTrimmedString(root.user_image);
  const account_type = readTrimmedString(data.account_type) ?? readTrimmedString(root.account_type);
  const csrf_token = readTrimmedString(root.csrf_token) ?? readTrimmedString(data.csrf_token);

  return {
    user,
    email,
    full_name,
    first_name,
    last_name,
    user_image,
    account_type,
    csrf_token,
  };
}

/**
 * Resolves a stored Frappe `User.user_image` reference into a browser-loadable URL that
 * sends the active session cookie through same-origin proxies (e.g. nginx -> Kong):
 * - Absolute or relative `/api/method/download_file?storage_key=...` -> `${baseUrl}/api/method/download_file?...`
 * - Absolute or relative `/private/files/...` -> `${baseUrl}/private/files/...`
 * - Relative `/files/...` or `/...` -> `${baseUrl}${ref}`
 * - Bare tenant storage key (`tenants/...`) -> `${baseUrl}/api/method/download_file?storage_key=...`
 * - Bare filename (`avatar.png`) -> `${baseUrl}/files/avatar.png`
 * - Third-party public avatars (`https://lh3.googleusercontent.com/...`, `data:`, `blob:`) -> kept as-is
 */
export function resolveUserAvatarUrl(
  rawRef: string | null | undefined,
  baseUrl = ''
): string | undefined {
  const trimmed = typeof rawRef === 'string' ? rawRef.trim() : '';
  if (!trimmed) return undefined;

  if (trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
    return trimmed;
  }

  const normalizedBase = baseUrl.replace(/\/$/, '');

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (
        parsed.pathname === '/api/method/download_file' ||
        parsed.pathname.startsWith('/private/files/')
      ) {
        return `${normalizedBase}${parsed.pathname}${parsed.search}`;
      }
      if (parsed.pathname.startsWith('/files/') && normalizedBase) {
        try {
          const baseOrigin = new URL(normalizedBase).origin;
          if (parsed.origin === baseOrigin) {
            return `${normalizedBase}${parsed.pathname}${parsed.search}`;
          }
        } catch {
          // Ignore non-URL base
        }
      }
      return trimmed;
    } catch {
      return trimmed;
    }
  }

  if (trimmed.startsWith('/')) {
    return `${normalizedBase}${trimmed}`;
  }

  if (trimmed.startsWith('tenants/')) {
    return `${normalizedBase}/api/method/download_file?storage_key=${encodeURIComponent(trimmed)}`;
  }

  return `${normalizedBase}/files/${encodeURIComponent(trimmed)}`;
}
