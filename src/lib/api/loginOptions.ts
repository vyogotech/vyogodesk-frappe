import { buildApiError } from './errors';
import { withCsrfHeader } from './csrf';

export interface SocialLoginProvider {
  /** Social Login Key docname or provider identifier (e.g. "google", "github"). */
  name: string;
  /** Human-readable provider label (e.g. "Google", "GitHub", "Office 365"). */
  provider_name: string;
  /** Authorization URL to start the OAuth2/OIDC flow. */
  auth_url: string;
  /** Optional icon URL or markup identifier from Frappe. */
  icon?: string;
}

export interface LoginOptions {
  providers: SocialLoginProvider[];
  disableUserPassLogin: boolean;
  disableSignup: boolean;
  loginWithEmailLink: boolean;
  loginLabel?: string;
  appName?: string;
  logo?: string;
  signupUrl?: string;
}

export function resolveLoginUrl(pathOrUrl: string, baseUrl: string): string {
  const trimmed = pathOrUrl.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const cleanBase = baseUrl.replace(/\/$/, '');
  if (!cleanBase) return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return trimmed.startsWith('/') ? `${cleanBase}${trimmed}` : `${cleanBase}/${trimmed}`;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

function toBoolean(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (value === '1' || value === 'true') return true;
  if (value === '0' || value === 'false') return false;
  return undefined;
}

function extractIconSrc(iconValue: unknown, baseUrl: string): string | undefined {
  if (typeof iconValue !== 'string' || !iconValue.trim()) return undefined;
  const trimmed = iconValue.trim();
  // Frappe's Social Login Key passes either a URL/path or an HTML `<img src="...">` snippet
  if (trimmed.startsWith('<')) {
    const srcMatch = trimmed.match(/src=["']([^"']+)["']/i);
    if (srcMatch?.[1]) {
      return resolveLoginUrl(srcMatch[1], baseUrl);
    }
    return undefined;
  }
  if (trimmed.startsWith('/') || /^https?:\/\//i.test(trimmed)) {
    return resolveLoginUrl(trimmed, baseUrl);
  }
  return undefined;
}

function parseProviders(rawList: unknown, baseUrl: string): SocialLoginProvider[] {
  if (!Array.isArray(rawList)) return [];
  const providers: SocialLoginProvider[] = [];

  for (const item of rawList) {
    const rec = asRecord(item);
    if (!rec) continue;
    const rawAuthUrl = typeof rec.auth_url === 'string' ? rec.auth_url : '';
    const providerName =
      typeof rec.provider_name === 'string'
        ? rec.provider_name
        : typeof rec.name === 'string'
          ? rec.name
          : '';
    const name = typeof rec.name === 'string' ? rec.name : providerName.toLowerCase().replace(/\s+/g, '_');

    if (!rawAuthUrl || !providerName) continue;
    providers.push({
      name,
      provider_name: providerName,
      auth_url: resolveLoginUrl(rawAuthUrl, baseUrl),
      icon: extractIconSrc(rec.icon, baseUrl),
    });
  }

  return providers;
}

/**
 * Normalize a JSON payload returned either by a custom Frappe guest RPC or `/config.json`
 * (`loginOptions`) into `Partial<LoginOptions>`.
 */
export function parseLoginOptionsPayload(raw: unknown, baseUrl = ''): Partial<LoginOptions> {
  const root = asRecord(raw);
  if (!root) return {};
  const payload = asRecord(root.message) ?? root;

  const out: Partial<LoginOptions> = {};
  const rawProviders = payload.providers ?? payload.provider_logins;
  if (Array.isArray(rawProviders)) {
    out.providers = parseProviders(rawProviders, baseUrl);
  }

  const disableUserPass = toBoolean(
    payload.disableUserPassLogin ?? payload.disable_user_pass_login
  );
  if (disableUserPass !== undefined) out.disableUserPassLogin = disableUserPass;

  const disableSignup = toBoolean(payload.disableSignup ?? payload.disable_signup);
  if (disableSignup !== undefined) out.disableSignup = disableSignup;

  const emailLink = toBoolean(payload.loginWithEmailLink ?? payload.login_with_email_link);
  if (emailLink !== undefined) out.loginWithEmailLink = emailLink;

  const loginLabel = payload.loginLabel ?? payload.login_label;
  if (typeof loginLabel === 'string' && loginLabel.trim()) {
    out.loginLabel = loginLabel.trim();
  }

  const appName = payload.appName ?? payload.app_name;
  if (typeof appName === 'string' && appName.trim()) {
    out.appName = appName.trim();
  }

  if (typeof payload.logo === 'string' && payload.logo.trim()) {
    out.logo = resolveLoginUrl(payload.logo, baseUrl);
  }

  const signupUrl = payload.signupUrl ?? payload.signup_url;
  if (typeof signupUrl === 'string' && signupUrl.trim()) {
    out.signupUrl = resolveLoginUrl(signupUrl, baseUrl);
  }

  return out;
}

/**
 * Parse stock Frappe `/login` HTML (`frappe/www/login.html`) to extract enabled Social Login
 * providers, `disable_user_pass_login`, `login_with_email_link`, `disable_signup`, and `logo`.
 * Returns `null` if the document is not a Frappe login page (e.g. an SPA index.html fallback).
 */
export function parseFrappeLoginHtml(html: string, baseUrl = ''): Partial<LoginOptions> | null {
  if (typeof DOMParser === 'undefined' || !html) return null;

  const doc = new DOMParser().parseFromString(html, 'text/html');
  const loginSection = doc.querySelector('section.for-login');
  if (!loginSection) return null;

  const emailInput = loginSection.querySelector('#login_email');
  const emailLabelEl = loginSection.querySelector('label[for="login_email"]');
  const emailLinkBtn = loginSection.querySelector('.btn-login-with-email-link');
  const signupSection = doc.querySelector('section.for-signup');
  const logoImg = loginSection.querySelector('img.app-logo');

  const providers: SocialLoginProvider[] = [];
  const anchorNodes = loginSection.querySelectorAll('.social-login-buttons a[href]');
  for (const anchor of anchorNodes) {
    const href = anchor.getAttribute('href')?.trim() ?? '';
    if (!href || href === '#') continue;

    const rawText = (anchor.textContent ?? '').replace(/\s+/g, ' ').trim();
    const providerName = rawText.replace(/^Login with\s+/i, '').trim() || 'SSO';

    const btnClass = Array.from(anchor.classList).find(
      (cls) =>
        cls.startsWith('btn-') &&
        cls !== 'btn-login-option' &&
        cls !== 'btn-block' &&
        cls !== 'btn-default' &&
        cls !== 'btn-sm'
    );
    const name = btnClass ? btnClass.slice(4) : providerName.toLowerCase().replace(/\s+/g, '_');

    const imgEl = anchor.querySelector('img[src]');
    const iconSrc = imgEl?.getAttribute('src')?.trim();

    providers.push({
      name,
      provider_name: providerName,
      auth_url: resolveLoginUrl(href, baseUrl),
      icon: iconSrc ? resolveLoginUrl(iconSrc, baseUrl) : undefined,
    });
  }

  const logoSrc = logoImg?.getAttribute('src')?.trim();
  const loginLabel = emailLabelEl?.textContent?.replace(/\s+/g, ' ').trim();

  return {
    providers,
    disableUserPassLogin: !emailInput,
    disableSignup: Boolean(signupSection?.classList.contains('signup-disabled')),
    loginWithEmailLink: Boolean(emailLinkBtn),
    ...(loginLabel ? { loginLabel } : {}),
    ...(logoSrc ? { logo: resolveLoginUrl(logoSrc, baseUrl) } : {}),
  };
}

export interface FetchLoginOptionsParams {
  baseUrl: string;
  loginOptionsMethod?: string;
  redirectTo?: string;
  signal?: AbortSignal;
}

/**
 * Fetch login screen settings & social login providers from a Frappe backend.
 * Uses `loginOptionsMethod` if configured, otherwise falls back to inspecting Frappe's `/login`
 * page. Never throws — returns `null` when unavailable (CORS, offline, unconfigured).
 */
export async function fetchLoginOptions({
  baseUrl,
  loginOptionsMethod,
  redirectTo,
  signal,
}: FetchLoginOptionsParams): Promise<Partial<LoginOptions> | null> {
  const cleanBase = baseUrl.replace(/\/$/, '');

  try {
    if (loginOptionsMethod) {
      const res = await fetch(`${cleanBase}/api/method/${loginOptionsMethod}`, {
        method: 'POST',
        credentials: 'include',
        signal,
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(redirectTo ? { redirect_to: redirectTo } : {}),
      });
      if (!res.ok) return null;
      const json: unknown = await res.json();
      return parseLoginOptionsPayload(json, cleanBase);
    }

    const params = new URLSearchParams();
    if (redirectTo) params.set('redirect-to', redirectTo);
    const query = params.toString();
    const loginUrl = `${cleanBase}/login${query ? `?${query}` : ''}`;

    const res = await fetch(loginUrl, {
      method: 'GET',
      credentials: 'include',
      signal,
      headers: { Accept: 'text/html' },
    });
    if (!res.ok) return null;

    const html = await res.text();
    return parseFrappeLoginHtml(html, cleanBase);
  } catch {
    return null;
  }
}

/**
 * Request a one-time passwordless login email via Frappe's guest-whitelisted
 * `frappe.www.login.send_login_link` endpoint.
 */
export async function sendLoginLink({
  baseUrl,
  email,
}: {
  baseUrl: string;
  email: string;
}): Promise<void> {
  const cleanBase = baseUrl.replace(/\/$/, '');
  const res = await fetch(`${cleanBase}/api/method/frappe.www.login.send_login_link`, {
    method: 'POST',
    credentials: 'include',
    headers: withCsrfHeader({
      Accept: 'application/json',
      'Content-Type': 'application/json',
    }),
    body: JSON.stringify({ email }),
  });

  if (!res.ok) {
    throw await buildApiError(res);
  }
}
