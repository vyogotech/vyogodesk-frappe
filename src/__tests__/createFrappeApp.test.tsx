// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { server } from '../test/msw/server';
import { createFrappeApp, unmountFrappeApp } from '../index';
import { defineExtension, useShellConfig } from '../sdk';
import { ShellRegistry } from '../core/registry/ShellRegistry';
import { __resetRuntimeConfigCache, getRuntimeConfig } from '../lib/api/config';
import {
  __resetFrappeClientForTests,
  getFrappeClient,
} from '../lib/api/client';

describe('createFrappeApp', () => {
  const createdRoots: HTMLElement[] = [];

  function createContainer(): HTMLElement {
    const el = document.createElement('div');
    document.body.appendChild(el);
    createdRoots.push(el);
    return el;
  }

  afterEach(async () => {
    await act(async () => {
      for (const el of createdRoots.splice(0)) {
        unmountFrappeApp(el);
        el.remove();
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    ShellRegistry.clear();
    __resetRuntimeConfigCache();
    __resetFrappeClientForTests();
    document.getElementById('frappe-shell-theme')?.remove();
    delete document.documentElement.dataset.density;
    vi.restoreAllMocks();
  });

  it('applies runtime config, installs bundled extensions with allowShell: true, and mounts into rootElement', async () => {
    server.use(
      http.get('*/config.json', () => HttpResponse.json({}, { status: 404 })),
      http.get('https://api.example.com/api/method/frappe.auth.get_logged_user', () =>
        HttpResponse.json({ message: 'Guest' })
      ),
      http.post('https://api.example.com/api/method/frappe.auth.get_logged_user', () =>
        HttpResponse.json({ message: 'Guest' })
      )
    );

    const CustomLogin = () => {
      const shell = useShellConfig();
      return (
        <div data-testid="custom-login">
          <span>{shell.brand?.name}</span>
          <span>{shell.brand?.subtitle}</span>
        </div>
      );
    };

    const sampleExt = defineExtension({
      name: 'test-bundled-ext',
      apiVersion: '1.0',
      setup(host) {
        host.shell.configure({
          brand: { name: 'Acme Ops', subtitle: 'Field Suite' },
          LoginComponent: CustomLogin,
          theme: {
            cssVars: { '--primary': '221 83% 53%' },
            density: 'compact',
            fontFamily: '"IBM Plex Sans", sans-serif',
          },
        });
      },
    });

    const rootElement = createContainer();

    await act(async () => {
      await createFrappeApp({
        config: {
          backendUrl: 'https://api.example.com',
          lockBackendUrl: true,
        },
        extensions: [sampleExt],
        rootElement,
      });
      await new Promise((resolve) => setTimeout(resolve, 25));
    });

    expect(getRuntimeConfig()).toEqual({
      backendUrl: 'https://api.example.com',
      lockBackendUrl: true,
      benchUrl: 'https://api.example.com',
    });
    expect(getFrappeClient().getBaseUrl()).toBe('https://api.example.com');
    expect(ShellRegistry.getConfig().brand).toEqual({
      name: 'Acme Ops',
      subtitle: 'Field Suite',
    });

    await waitFor(() => {
      expect(screen.getByTestId('custom-login')).toHaveTextContent('Acme Ops');
      expect(screen.getByTestId('custom-login')).toHaveTextContent('Field Suite');
    });

    // The shell theme effect applies density + token overrides to the document.
    expect(document.documentElement.dataset.density).toBe('compact');
    const themeCss = document.getElementById('frappe-shell-theme')?.textContent ?? '';
    expect(themeCss).toContain('--primary: 221 83% 53%;');
    expect(themeCss).toContain('--font-sans: "IBM Plex Sans", sans-serif;');
  });

  it('mounts safely with default options ({}) and is idempotent on the same rootElement', async () => {
    server.use(
      http.get('*/config.json', () => HttpResponse.json({}, { status: 404 })),
      http.get('*/api/method/frappe.auth.get_logged_user', () =>
        HttpResponse.json({ message: 'Guest' })
      )
    );

    const rootElement = createContainer();
    rootElement.id = 'root';

    await act(async () => {
      await createFrappeApp();
      await createFrappeApp({});
      await new Promise((resolve) => setTimeout(resolve, 25));
    });

    expect(getRuntimeConfig()).toEqual({
      backendUrl: '',
      lockBackendUrl: false,
      benchUrl: '',
    });

    await waitFor(() => {
      expect(rootElement.innerHTML).not.toBe('');
    });
  });
});
