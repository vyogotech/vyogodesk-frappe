// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from '../AuthContext';
import { initializeFrappeClient } from '../../lib/api/client';
import { setRuntimeConfig } from '../../lib/api/config';
import { getCsrfToken, setCsrfToken } from '../../lib/api/csrf';
import { parseLoggedUserResponse, resolveUserAvatarUrl } from '../../lib/api/userSession';

vi.mock('../../core/registry/discoverExtensions', () => ({
  discoverAndInstallExtensions: vi.fn(),
}));

vi.mock('../../lib/deskRuntime', () => ({
  ensureDeskCsrfToken: vi.fn().mockResolvedValue(null),
  initializeDeskRuntime: vi.fn().mockResolvedValue(undefined),
  resetDeskRuntime: vi.fn(),
}));

const ProfileProbe: React.FC = () => {
  const { user, isLoading, isAuthenticated } = useAuth();
  if (isLoading) return <div data-testid="status">loading</div>;
  if (!isAuthenticated || !user) return <div data-testid="status">signed-out</div>;
  return (
    <div>
      <div data-testid="user-name">{user.name}</div>
      <div data-testid="user-email">{user.email}</div>
      <div data-testid="user-fullname">{user.full_name}</div>
      <div data-testid="user-avatar">{user.user_image ?? ''}</div>
    </div>
  );
};

function renderWithAuth() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <ProfileProbe />
      </AuthProvider>
    </QueryClientProvider>
  );
}

describe('userSession helpers & AuthContext native Frappe profile loading', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    setCsrfToken(null);
    setRuntimeConfig({ backendUrl: '', lockBackendUrl: true });
    initializeFrappeClient('', { persist: false });
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = originalFetch;
    setCsrfToken(null);
    vi.restoreAllMocks();
  });

  it('parses auth-service and stock Frappe get_logged_user responses without treating "Logged In" as a user', () => {
    expect(
      parseLoggedUserResponse({
        message: 'Logged In',
        user: 'varun@example.com',
        full_name: 'Varun Krishnamurthy',
        csrf_token: 'csrf-123',
        data: {
          email: 'varun@example.com',
          first_name: 'Varun',
          last_name: 'Krishnamurthy',
          account_type: 'Business',
          user_image: 'https://api.atxinvox.com.au/api/method/download_file?storage_key=tenants%2Ft1%2Fpic.png',
        },
      })
    ).toEqual({
      user: 'varun@example.com',
      email: 'varun@example.com',
      full_name: 'Varun Krishnamurthy',
      first_name: 'Varun',
      last_name: 'Krishnamurthy',
      user_image: 'https://api.atxinvox.com.au/api/method/download_file?storage_key=tenants%2Ft1%2Fpic.png',
      account_type: 'Business',
      csrf_token: 'csrf-123',
    });

    expect(parseLoggedUserResponse({ message: 'Administrator' })).toEqual({
      user: 'Administrator',
      email: undefined,
      full_name: undefined,
      first_name: undefined,
      last_name: undefined,
      user_image: undefined,
      account_type: undefined,
      csrf_token: undefined,
    });

    expect(parseLoggedUserResponse({ message: 'Logged In' })).toBeNull();
    expect(parseLoggedUserResponse({ message: 'Guest' })).toBeNull();
  });

  it('resolves Frappe & object-storage user_image values into same-origin cookie-authenticated URLs', () => {
    expect(
      resolveUserAvatarUrl(
        'https://api.atxinvox.com.au/api/method/download_file?storage_key=tenants%2Ft1%2Favatar%2B1.png',
        ''
      )
    ).toBe('/api/method/download_file?storage_key=tenants%2Ft1%2Favatar%2B1.png');

    expect(resolveUserAvatarUrl('tenants/t1/avatar.png', '')).toBe(
      '/api/method/download_file?storage_key=tenants%2Ft1%2Favatar.png'
    );

    expect(resolveUserAvatarUrl('/files/profile.png', '')).toBe('/files/profile.png');
    expect(resolveUserAvatarUrl('https://central.example.com/private/files/pic.png', '')).toBe(
      '/private/files/pic.png'
    );
    expect(resolveUserAvatarUrl('https://lh3.googleusercontent.com/a/photo', '')).toBe(
      'https://lh3.googleusercontent.com/a/photo'
    );
    expect(resolveUserAvatarUrl('', '')).toBeUndefined();
  });

  it('loads real name, email, and same-origin profile picture via native /api/resource/User/{id} when get_logged_user returns "Logged In"', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/method/frappe.auth.get_logged_user')) {
        return new Response(
          JSON.stringify({
            message: 'Logged In',
            home_page: '/desk',
            user: 'varun@atxinvox.au',
            full_name: 'Varun Krishnamurthy',
            csrf_token: 'tok-abc',
            data: {
              email: 'varun@atxinvox.au',
              first_name: 'Varun',
              last_name: 'Krishnamurthy',
              full_name: 'Varun Krishnamurthy',
              user_image: 'https://api.atxinvox.com.au/api/method/download_file?storage_key=tenants%2Ft1%2Favatar.png',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/api/resource/User/varun%40atxinvox.au')) {
        return new Response(
          JSON.stringify({
            data: {
              name: 'varun@atxinvox.au',
              email: 'varun@atxinvox.au',
              first_name: 'Varun',
              last_name: 'Krishnamurthy',
              full_name: 'Varun Krishnamurthy',
              user_image: 'https://api.atxinvox.com.au/api/method/download_file?storage_key=tenants%2Ft1%2Ffresh-avatar.png',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    renderWithAuth();

    await waitFor(() => {
      expect(screen.getByTestId('user-fullname')).toHaveTextContent('Varun Krishnamurthy');
    });
    expect(screen.getByTestId('user-name')).toHaveTextContent('varun@atxinvox.au');
    expect(screen.getByTestId('user-email')).toHaveTextContent('varun@atxinvox.au');
    expect(screen.getByTestId('user-avatar')).toHaveTextContent(
      '/api/method/download_file?storage_key=tenants%2Ft1%2Ffresh-avatar.png'
    );
    expect(getCsrfToken()).toBe('tok-abc');
  });

  it('still works on stock Frappe ({ message: "Administrator" }) with native /api/resource/User/Administrator', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/method/frappe.auth.get_logged_user')) {
        return new Response(JSON.stringify({ message: 'Administrator' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/resource/User/Administrator')) {
        return new Response(
          JSON.stringify({
            data: {
              name: 'Administrator',
              email: 'admin@example.com',
              full_name: 'Administrator',
              user_image: '/files/admin.jpg',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    renderWithAuth();

    await waitFor(() => {
      expect(screen.getByTestId('user-email')).toHaveTextContent('admin@example.com');
    });
    expect(screen.getByTestId('user-fullname')).toHaveTextContent('Administrator');
    expect(screen.getByTestId('user-avatar')).toHaveTextContent('/files/admin.jpg');
  });
});
