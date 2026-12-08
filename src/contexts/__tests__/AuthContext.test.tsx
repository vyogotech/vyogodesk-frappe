// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor, act, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from '../AuthContext';
import {
  __resetFrappeForTests,
  initializeFrappe,
  STORAGE_KEY_SESSION,
  STORAGE_KEY_URL,
} from '../../lib/frappe';
import { __resetRuntimeConfigCache, setRuntimeConfig } from '../../lib/api/config';

vi.mock('../../core/registry/discoverExtensions', () => ({
  discoverAndInstallExtensions: vi.fn().mockResolvedValue({ installed: [], skipped: [] }),
}));

function renderWithAuth(ui: React.ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>{ui}</AuthProvider>
    </QueryClientProvider>
  );
}

describe('AuthContext (cookie-first verification, establishSession, lockBackendUrl)', () => {
  beforeEach(() => {
    localStorage.clear();
    __resetRuntimeConfigCache();
    __resetFrappeForTests();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    __resetRuntimeConfigCache();
    __resetFrappeForTests();
    vi.restoreAllMocks();
  });

  it('fails closed without network calls when no backendUrl is set and lockBackendUrl is false', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const Probe: React.FC = () => {
      const { isAuthenticated, isLoading, backendUrl, lockBackendUrl } = useAuth();
      return (
        <div>
          <span data-testid="loading">{String(isLoading)}</span>
          <span data-testid="authed">{String(isAuthenticated)}</span>
          <span data-testid="url">{backendUrl}</span>
          <span data-testid="locked">{String(lockBackendUrl)}</span>
        </div>
      );
    };

    renderWithAuth(<Probe />);

    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('false');
    });
    expect(screen.getByTestId('authed')).toHaveTextContent('false');
    expect(screen.getByTestId('url')).toHaveTextContent('');
    expect(screen.getByTestId('locked')).toHaveTextContent('false');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('verifies cookie session via frappe.auth.get_logged_user without needing localStorage session key', async () => {
    setRuntimeConfig({ backendUrl: 'https://erp.acme.com', lockBackendUrl: true });
    // Explicitly ensure no localStorage session key exists
    expect(localStorage.getItem(STORAGE_KEY_SESSION)).toBeNull();

    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes('frappe.auth.get_logged_user')) {
        return {
          ok: true,
          json: async () => ({ message: 'jane@acme.com' }),
        } as Response;
      }
      if (url.includes('frappe.client.get')) {
        return {
          ok: true,
          json: async () => ({
            message: {
              name: 'jane@acme.com',
              email: 'jane@acme.com',
              full_name: 'Jane Doe',
            },
          }),
        } as Response;
      }
      return { ok: false, status: 404 } as Response;
    });
    vi.stubGlobal('fetch', fetchMock);

    const Probe: React.FC = () => {
      const { user, isAuthenticated, isLoading, backendUrl, lockBackendUrl } = useAuth();
      return (
        <div>
          <span data-testid="loading">{String(isLoading)}</span>
          <span data-testid="authed">{String(isAuthenticated)}</span>
          <span data-testid="user-name">{user?.full_name ?? 'none'}</span>
          <span data-testid="backend-url">{backendUrl}</span>
          <span data-testid="locked">{String(lockBackendUrl)}</span>
        </div>
      );
    };

    renderWithAuth(<Probe />);

    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('false');
    });

    expect(screen.getByTestId('authed')).toHaveTextContent('true');
    expect(screen.getByTestId('user-name')).toHaveTextContent('Jane Doe');
    expect(screen.getByTestId('backend-url')).toHaveTextContent('https://erp.acme.com');
    expect(screen.getByTestId('locked')).toHaveTextContent('true');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://erp.acme.com/api/method/frappe.auth.get_logged_user',
      expect.objectContaining({ credentials: 'include' })
    );
  });

  it('ignores stale localStorage URL when lockBackendUrl is true', async () => {
    localStorage.setItem(STORAGE_KEY_URL, 'https://stale-saved.example.com');
    setRuntimeConfig({ backendUrl: 'https://locked.example.com', lockBackendUrl: true });
    initializeFrappe('https://locked.example.com', { persist: false });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ message: 'Guest' }),
    } as Response);
    vi.stubGlobal('fetch', fetchMock);

    const Probe: React.FC = () => {
      const { erpnextUrl, backendUrl, lockBackendUrl } = useAuth();
      return (
        <div>
          <span data-testid="erpnext-url">{erpnextUrl}</span>
          <span data-testid="backend-url">{backendUrl}</span>
          <span data-testid="locked">{String(lockBackendUrl)}</span>
        </div>
      );
    };

    renderWithAuth(<Probe />);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalled();
    });

    expect(screen.getByTestId('erpnext-url')).toHaveTextContent('https://locked.example.com');
    expect(screen.getByTestId('backend-url')).toHaveTextContent('https://locked.example.com');
    expect(screen.getByTestId('locked')).toHaveTextContent('true');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://locked.example.com/api/method/frappe.auth.get_logged_user',
      expect.anything()
    );
    expect(localStorage.getItem(STORAGE_KEY_URL)).toBe('https://stale-saved.example.com');
  });

  it('establishSession runs exchange callback and confirms cookie session via checkAuth({ force: true })', async () => {
    setRuntimeConfig({ backendUrl: '', lockBackendUrl: true });
    let loggedInUser: string | null = 'Guest';

    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes('frappe.auth.get_logged_user')) {
        return {
          ok: true,
          json: async () => ({ message: loggedInUser }),
        } as Response;
      }
      if (url.includes('frappe.client.get')) {
        return {
          ok: true,
          json: async () => ({
            message: {
              name: 'sso@acme.com',
              email: 'sso@acme.com',
              full_name: 'SSO User',
            },
          }),
        } as Response;
      }
      return { ok: false, status: 404 } as Response;
    });
    vi.stubGlobal('fetch', fetchMock);

    let capturedEstablish: ((exchange: () => Promise<void>) => Promise<void>) | null = null;

    const Probe: React.FC = () => {
      const { user, isAuthenticated, isLoading, establishSession } = useAuth();
      capturedEstablish = establishSession;
      return (
        <div>
          <span data-testid="loading">{String(isLoading)}</span>
          <span data-testid="authed">{String(isAuthenticated)}</span>
          <span data-testid="user-name">{user?.full_name ?? 'none'}</span>
        </div>
      );
    };

    renderWithAuth(<Probe />);

    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('false');
    });
    expect(screen.getByTestId('authed')).toHaveTextContent('false');

    await act(async () => {
      await capturedEstablish!(async () => {
        // Simulate external SSO/Firebase token exchange setting backend session cookie
        loggedInUser = 'sso@acme.com';
      });
    });

    expect(screen.getByTestId('authed')).toHaveTextContent('true');
    expect(screen.getByTestId('user-name')).toHaveTextContent('SSO User');
    expect(localStorage.getItem(STORAGE_KEY_SESSION)).toBeNull();
  });
});
