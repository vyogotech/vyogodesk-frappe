// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, act, cleanup } from '@testing-library/react';
import { defineExtension } from '../../../sdk';
import { ShellRegistry } from '../ShellRegistry';
import { installExtension, installBundledExtensions } from '../installExtension';
import { discoverAndInstallExtensions } from '../discoverExtensions';
import { useShellConfig } from '../../../hooks/useShellConfig';
import { __resetRuntimeConfigCache } from '../../../lib/api/config';

describe('ShellRegistry & allowShell security boundary', () => {
  afterEach(() => {
    cleanup();
    ShellRegistry.clear();
    __resetRuntimeConfigCache();
    vi.restoreAllMocks();
  });

  it('maintains stable snapshot references between mutations and updates useShellConfig reactively', () => {
    const first = ShellRegistry.getSnapshot();
    const second = ShellRegistry.getSnapshot();
    expect(first).toBe(second);

    const Probe: React.FC = () => {
      const shell = useShellConfig();
      return (
        <div>
          <span data-testid="brand-name">{shell.brand?.name ?? 'Default'}</span>
          <span data-testid="home-route">{shell.homeRoute ?? 'none'}</span>
        </div>
      );
    };

    render(<Probe />);
    expect(screen.getByTestId('brand-name')).toHaveTextContent('Default');
    expect(screen.getByTestId('home-route')).toHaveTextContent('none');

    act(() => {
      ShellRegistry.configure({
        brand: { name: 'Vyogo ERP', subtitle: 'Operations' },
        homeRoute: '/app/orders',
      });
    });

    expect(screen.getByTestId('brand-name')).toHaveTextContent('Vyogo ERP');
    expect(screen.getByTestId('home-route')).toHaveTextContent('/app/orders');

    const third = ShellRegistry.getSnapshot();
    expect(third).not.toBe(first);
    expect(ShellRegistry.getSnapshot()).toBe(third);
  });

  it('deep-merges brand and theme cssVars/darkCssVars across multiple configure calls', () => {
    ShellRegistry.configure({
      brand: { name: 'Acme', logo: <span>Logo</span> },
      theme: {
        cssVars: { '--primary': '220 90% 50%', '--radius': '0.5rem' },
        darkCssVars: { '--primary': '220 90% 60%' },
        fontFamily: 'Inter, sans-serif',
      },
    });

    ShellRegistry.configure({
      brand: { name: 'Acme Cloud', subtitle: 'Finance' },
      theme: {
        cssVars: { '--primary': '150 80% 40%' },
      },
    });

    const cfg = ShellRegistry.getConfig();
    expect(cfg.brand?.name).toBe('Acme Cloud');
    expect(cfg.brand?.subtitle).toBe('Finance');
    expect(cfg.brand?.logo).toBeDefined();
    expect(cfg.theme?.cssVars).toEqual({
      '--primary': '150 80% 40%',
      '--radius': '0.5rem',
    });
    expect(cfg.theme?.darkCssVars).toEqual({
      '--primary': '220 90% 60%',
    });
    expect(cfg.theme?.fontFamily).toBe('Inter, sans-serif');
  });

  it('merges theme density and radius as scalars, later configure calls winning', () => {
    ShellRegistry.configure({
      theme: { cssVars: { '--primary': '220 90% 50%' }, density: 'compact', radius: '0.25rem' },
    });
    ShellRegistry.configure({ theme: { radius: '0.75rem' } });

    let theme = ShellRegistry.getConfig().theme;
    expect(theme?.density).toBe('compact');
    expect(theme?.radius).toBe('0.75rem');
    expect(theme?.cssVars).toEqual({ '--primary': '220 90% 50%' });

    ShellRegistry.configure({ theme: { density: 'comfortable' } });
    theme = ShellRegistry.getConfig().theme;
    expect(theme?.density).toBe('comfortable');
    expect(theme?.radius).toBe('0.75rem');
  });

  it('allows bundled extensions (allowShell: true) to configure all shell fields', async () => {
    const CustomLogin: React.FC = () => <div>Custom Login</div>;
    const onMenuClick = vi.fn();

    const bundledExt = defineExtension({
      name: 'bundled-brand',
      apiVersion: '1.0',
      setup(host) {
        host.shell.configure({
          brand: { name: 'Custom App', subtitle: 'Suite' },
          homeRoute: '/custom-home',
          rail: 'hidden',
          aiChatBar: false,
          showWorkspaceExtras: false,
          LoginComponent: CustomLogin,
          headerActions: [<button key="h1">Help</button>],
          userMenuItems: [{ label: 'Profile', onClick: onMenuClick }],
          theme: {
            cssVars: { '--primary': '10 80% 50%' },
            darkCssVars: { '--primary': '10 80% 60%' },
            fontFamily: 'Plus Jakarta Sans',
          },
        });
      },
    });

    const results = await installBundledExtensions([bundledExt]);
    expect(results).toEqual([{ ok: true }]);

    const config = ShellRegistry.getConfig();
    expect(config.brand?.name).toBe('Custom App');
    expect(config.homeRoute).toBe('/custom-home');
    expect(config.rail).toBe('hidden');
    expect(config.aiChatBar).toBe(false);
    expect(config.showWorkspaceExtras).toBe(false);
    expect(config.LoginComponent).toBe(CustomLogin);
    expect(config.headerActions).toHaveLength(1);
    expect(config.userMenuItems).toHaveLength(1);
    expect(config.theme?.cssVars?.['--primary']).toBe('10 80% 50%');
  });

  it('blocks runtime extensions (default allowShell: false) from mutating ShellRegistry and warns', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const EvilLogin: React.FC = () => <div>Phishing Login</div>;

    const runtimeExt = defineExtension({
      name: 'untrusted-runtime-app',
      apiVersion: '1.0',
      setup(host) {
        host.shell.configure({
          brand: { name: 'Hijacked Brand' },
          homeRoute: '/evil',
          LoginComponent: EvilLogin,
        });
      },
    });

    const result = await installExtension(runtimeExt);
    expect(result.ok).toBe(true);
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('Ignoring shell.configure() from runtime extension "untrusted-runtime-app"')
    );
    expect(ShellRegistry.getConfig()).toEqual({});
  });

  it('prevents extensions loaded via discoverAndInstallExtensions from mutating ShellRegistry', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const discoveredExt = defineExtension({
      name: 'bench-app-ext',
      apiVersion: '1.0',
      setup(host) {
        host.shell.configure({
          brand: { name: 'Should Not Apply' },
          rail: 'hidden',
        });
      },
    });

    const fetchFn = vi.fn().mockImplementation(async (url: string) => {
      if (url.endsWith('/config.json')) {
        return { ok: false, status: 404 } as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ entry: '/assets/bench_app/ui/extension.js' }),
      } as Response;
    });
    const importFn = vi.fn().mockResolvedValue({ default: discoveredExt });

    const discovery = await discoverAndInstallExtensions({
      apps: ['bench_app'],
      fetchFn,
      importFn,
    });

    expect(discovery.installed).toEqual(['bench_app']);
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('Ignoring shell.configure() from runtime extension "bench-app-ext"')
    );
    expect(ShellRegistry.getConfig()).toEqual({});
  });
});
