// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import {
  fetchLoginOptions,
  parseFrappeLoginHtml,
  parseLoginOptionsPayload,
  sendLoginLink,
} from '../loginOptions';

const FRAPPE_LOGIN_HTML = `
<!DOCTYPE html>
<html>
  <body>
    <section class="for-login">
      <div class="login-content page-card">
        <img class="app-logo" src="/assets/frappe/images/frappe-framework-logo.svg">
        <form class="form-signin form-login">
          <label for="login_email">Email / Username</label>
          <input type="text" id="login_email" />
          <input type="password" id="login_password" />
          <a href="#login-with-email-link" class="btn-login-with-email-link">Login with Email Link</a>
          <div class="social-logins">
            <div class="social-login-buttons">
              <div class="login-button-wrapper">
                <a href="https://accounts.google.com/o/oauth2/auth?state=abc" class="es-button w-full btn-login-option btn-google">
                  <img src="/assets/frappe/icons/social/google.svg" alt="Google">
                  Login with Google
                </a>
              </div>
              <div class="login-button-wrapper">
                <a href="/api/method/custom.auth?state=xyz" class="es-button w-full btn-login-option btn-keycloak">
                  Login with Keycloak
                </a>
              </div>
            </div>
          </div>
        </form>
      </div>
    </section>
    <section class="for-signup "></section>
  </body>
</html>
`;

const SSO_ONLY_HTML = `
<!DOCTYPE html>
<html>
  <body>
    <section class="for-login">
      <div class="social-logins">
        <div class="social-login-buttons">
          <div class="login-button-wrapper">
            <a href="https://login.microsoftonline.com/auth" class="btn-login-option btn-office_365">
              Login with Office 365
            </a>
          </div>
        </div>
      </div>
    </section>
    <section class="for-signup signup-disabled"></section>
  </body>
</html>
`;

describe('loginOptions', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('parses Frappe /login HTML for social providers, email link, signup, label, and logo', () => {
    const parsed = parseFrappeLoginHtml(FRAPPE_LOGIN_HTML, 'https://erp.acme.com');
    expect(parsed).toEqual({
      providers: [
        {
          name: 'google',
          provider_name: 'Google',
          auth_url: 'https://accounts.google.com/o/oauth2/auth?state=abc',
          icon: 'https://erp.acme.com/assets/frappe/icons/social/google.svg',
        },
        {
          name: 'keycloak',
          provider_name: 'Keycloak',
          auth_url: 'https://erp.acme.com/api/method/custom.auth?state=xyz',
          icon: undefined,
        },
      ],
      disableUserPassLogin: false,
      disableSignup: false,
      loginWithEmailLink: true,
      loginLabel: 'Email / Username',
      logo: 'https://erp.acme.com/assets/frappe/images/frappe-framework-logo.svg',
    });
  });

  it('detects disable_user_pass_login and signup-disabled from Frappe /login HTML', () => {
    const parsed = parseFrappeLoginHtml(SSO_ONLY_HTML, 'https://erp.acme.com');
    expect(parsed).toEqual({
      providers: [
        {
          name: 'office_365',
          provider_name: 'Office 365',
          auth_url: 'https://login.microsoftonline.com/auth',
          icon: undefined,
        },
      ],
      disableUserPassLogin: true,
      disableSignup: true,
      loginWithEmailLink: false,
    });
  });

  it('returns null when HTML is not a Frappe login page (e.g. SPA index.html)', () => {
    expect(parseFrappeLoginHtml('<html><body><div id="root"></div></body></html>', '')).toBeNull();
  });

  it('normalizes snake_case Frappe RPC payloads via parseLoginOptionsPayload', () => {
    const parsed = parseLoginOptionsPayload(
      {
        message: {
          disable_user_pass_login: 1,
          disable_signup: 0,
          login_with_email_link: 1,
          login_label: 'Email',
          app_name: 'Vyogo Cloud',
          logo: '/files/logo.png',
          provider_logins: [
            {
              name: 'github',
              provider_name: 'GitHub',
              auth_url: '/oauth/github',
              icon: '<img src="/assets/frappe/icons/social/github.svg">',
            },
          ],
        },
      },
      'https://erp.acme.com'
    );

    expect(parsed).toEqual({
      providers: [
        {
          name: 'github',
          provider_name: 'GitHub',
          auth_url: 'https://erp.acme.com/oauth/github',
          icon: 'https://erp.acme.com/assets/frappe/icons/social/github.svg',
        },
      ],
      disableUserPassLogin: true,
      disableSignup: false,
      loginWithEmailLink: true,
      loginLabel: 'Email',
      appName: 'Vyogo Cloud',
      logo: 'https://erp.acme.com/files/logo.png',
    });
  });

  it('fetchLoginOptions prefers loginOptionsMethod when configured and never throws on errors', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        message: {
          disable_user_pass_login: false,
          providers: [
            { name: 'google', provider_name: 'Google', auth_url: 'https://accounts.google.com/auth' },
          ],
        },
      }),
    } as Response);
    vi.stubGlobal('fetch', fetchMock);

    const res = await fetchLoginOptions({
      baseUrl: 'https://erp.acme.com',
      loginOptionsMethod: 'custom_app.auth.get_login_options',
      redirectTo: '/',
    });

    expect(fetchMock).toHaveBeenCalledWith(
      'https://erp.acme.com/api/method/custom_app.auth.get_login_options',
      expect.objectContaining({ method: 'POST', credentials: 'include' })
    );
    expect(res?.providers).toHaveLength(1);

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('CORS blocked')));
    await expect(fetchLoginOptions({ baseUrl: 'https://erp.acme.com' })).resolves.toBeNull();
  });

  it('sendLoginLink posts to frappe.www.login.send_login_link', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true } as Response);
    vi.stubGlobal('fetch', fetchMock);

    await sendLoginLink({ baseUrl: 'https://erp.acme.com', email: 'jane@acme.com' });

    expect(fetchMock).toHaveBeenCalledWith(
      'https://erp.acme.com/api/method/frappe.www.login.send_login_link',
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
        body: JSON.stringify({ email: 'jane@acme.com' }),
      })
    );
  });
});
