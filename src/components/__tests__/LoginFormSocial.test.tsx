// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '../../test/msw/server';
import { ShellRegistry } from '../../core/registry/ShellRegistry';
import { __resetRuntimeConfigCache } from '../../lib/api/config';
import LoginForm from '../LoginForm';

const { mockUseAuth, mockLogin } = vi.hoisted(() => ({
  mockUseAuth: vi.fn(),
  mockLogin: vi.fn(),
}));

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock('../../hooks/use-toast', () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

describe('LoginForm (shadcn login-04 + dynamic Social Login & auth settings)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLogin.mockResolvedValue(undefined);
    __resetRuntimeConfigCache();
    ShellRegistry.clear();
    mockUseAuth.mockReturnValue({
      user: null,
      isAuthenticated: false,
      isLoading: false,
      erpnextUrl: 'https://erp.acme.com',
      backendUrl: 'https://erp.acme.com',
      lockBackendUrl: true,
      login: mockLogin,
      establishSession: vi.fn(),
      logout: vi.fn(),
      checkAuth: vi.fn(),
    });
  });

  afterEach(() => {
    cleanup();
    ShellRegistry.clear();
    __resetRuntimeConfigCache();
  });

  it('loads social providers, email-link login, and signup state from Frappe /login HTML', async () => {
    server.use(
      http.get('https://erp.acme.com/login', () =>
        HttpResponse.html(`
          <section class="for-login">
            <label for="login_email">Email / Username</label>
            <input type="text" id="login_email" />
            <a class="btn-login-with-email-link" href="#login-with-email-link">Login with Email Link</a>
            <div class="social-login-buttons">
              <div class="login-button-wrapper">
                <a href="https://accounts.google.com/o/oauth2/auth?state=s1" class="btn-login-option btn-google">
                  Login with Google
                </a>
              </div>
              <div class="login-button-wrapper">
                <a href="https://github.com/login/oauth/authorize?state=s2" class="btn-login-option btn-github">
                  Login with GitHub
                </a>
              </div>
            </div>
          </section>
          <section class="for-signup "></section>
        `)
      ),
      http.post('https://erp.acme.com/api/method/frappe.www.login.send_login_link', () =>
        HttpResponse.json({ message: 'ok' })
      )
    );

    const user = userEvent.setup();
    render(<LoginForm />);

    const googleLink = await screen.findByRole('link', { name: /Continue with Google/i });
    expect(googleLink).toHaveAttribute('href', 'https://accounts.google.com/o/oauth2/auth?state=s1');

    const githubLink = screen.getByRole('link', { name: /Continue with GitHub/i });
    expect(githubLink).toHaveAttribute('href', 'https://github.com/login/oauth/authorize?state=s2');

    expect(screen.getByText('Email / Username')).toBeInTheDocument();
    expect(screen.getByText('Or continue with')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign up' })).toHaveAttribute(
      'href',
      'https://erp.acme.com/login#signup'
    );

    // Toggle into passwordless email-link flow and send link
    await user.click(screen.getByRole('button', { name: 'Sign in with email link' }));
    await user.type(screen.getByPlaceholderText('name@company.com'), 'alice@acme.com');
    await user.click(screen.getByRole('button', { name: 'Send login link' }));

    expect(await screen.findByText(/a sign-in link has been sent/i)).toBeInTheDocument();
  });

  it('hides username/password form when disable_user_pass_login is enabled via custom RPC', async () => {
    ShellRegistry.configure({
      auth: {
        loginOptionsMethod: 'custom_app.auth.get_login_options',
        hero: <div data-testid="custom-login-hero">Custom SSO Hero</div>,
      },
    });

    server.use(
      http.post('https://erp.acme.com/api/method/custom_app.auth.get_login_options', () =>
        HttpResponse.json({
          message: {
            disable_user_pass_login: true,
            disable_signup: true,
            login_with_email_link: false,
            providers: [
              {
                name: 'keycloak',
                provider_name: 'Corporate SSO',
                auth_url: 'https://sso.acme.com/auth',
              },
            ],
          },
        })
      )
    );

    render(<LoginForm />);

    const ssoLink = await screen.findByRole('link', { name: /Continue with Corporate SSO/i });
    expect(ssoLink).toHaveAttribute('href', 'https://sso.acme.com/auth');
    expect(screen.queryByPlaceholderText('Enter your username')).toBeNull();
    expect(screen.queryByPlaceholderText('••••••••')).toBeNull();
    expect(screen.queryByText('Or continue with')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Sign up' })).toBeNull();
    expect(screen.getByTestId('custom-login-hero')).toHaveTextContent('Custom SSO Hero');
  });

  it('renders static social providers configured via ShellRegistry without backend scraping', async () => {
    mockUseAuth.mockReturnValue({
      user: null,
      isAuthenticated: false,
      isLoading: false,
      erpnextUrl: '',
      backendUrl: '',
      lockBackendUrl: false,
      login: mockLogin,
      establishSession: vi.fn(),
      logout: vi.fn(),
      checkAuth: vi.fn(),
    });

    ShellRegistry.configure({
      auth: {
        providers: [
          {
            name: 'google',
            provider_name: 'Google',
            auth_url: 'https://accounts.google.com/o/oauth2/auth',
          },
        ],
      },
    });

    render(<LoginForm />);

    await waitFor(() => {
      expect(screen.getByRole('link', { name: /Continue with Google/i })).toHaveAttribute(
        'href',
        'https://accounts.google.com/o/oauth2/auth'
      );
    });
    expect(screen.getByPlaceholderText('https://your-instance.erpnext.com')).toBeInTheDocument();
  });
});
