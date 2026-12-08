import { describe, it, expect, afterEach, vi } from 'vitest';
import {
  loadRuntimeConfig,
  getRuntimeConfig,
  setRuntimeConfig,
  __resetRuntimeConfigCache,
} from '../config';

describe('Runtime config (src/lib/api/config.ts)', () => {
  afterEach(() => {
    __resetRuntimeConfigCache();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('fails closed with empty backendUrl and unlocked state when /config.json is missing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 404 } as Response)
    );

    const cfg = await loadRuntimeConfig();
    expect(cfg).toEqual({
      backendUrl: '',
      lockBackendUrl: false,
      benchUrl: '',
    });
    expect(getRuntimeConfig()).toEqual(cfg);
  });

  it('reads backendUrl and lockBackendUrl from /config.json and mirrors benchUrl', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          backendUrl: 'https://erp.acme.com',
          lockBackendUrl: true,
        }),
      } as Response)
    );

    const cfg = await loadRuntimeConfig();
    expect(cfg).toEqual({
      backendUrl: 'https://erp.acme.com',
      lockBackendUrl: true,
      benchUrl: 'https://erp.acme.com',
    });
  });

  it('supports legacy benchUrl in /config.json when backendUrl is absent', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          benchUrl: 'https://legacy-bench.example.com',
        }),
      } as Response)
    );

    const cfg = await loadRuntimeConfig();
    expect(cfg).toEqual({
      backendUrl: 'https://legacy-bench.example.com',
      lockBackendUrl: false,
      benchUrl: 'https://legacy-bench.example.com',
    });
  });

  it('falls back to VITE_BACKEND_URL and VITE_LOCK_BACKEND_URL when /config.json fails', async () => {
    vi.stubEnv('VITE_BACKEND_URL', 'https://env-backend.example.com');
    vi.stubEnv('VITE_LOCK_BACKEND_URL', 'true');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));

    expect(getRuntimeConfig()).toEqual({
      backendUrl: 'https://env-backend.example.com',
      lockBackendUrl: true,
      benchUrl: 'https://env-backend.example.com',
    });

    const cfg = await loadRuntimeConfig();
    expect(cfg).toEqual({
      backendUrl: 'https://env-backend.example.com',
      lockBackendUrl: true,
      benchUrl: 'https://env-backend.example.com',
    });
  });

  it('applies programmatic setRuntimeConfig overrides both before and after loadRuntimeConfig', async () => {
    setRuntimeConfig({
      backendUrl: 'https://override.example.com',
      lockBackendUrl: true,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          backendUrl: 'https://json-backend.example.com',
          lockBackendUrl: false,
        }),
      } as Response)
    );

    const loaded = await loadRuntimeConfig();
    expect(loaded).toEqual({
      backendUrl: 'https://override.example.com',
      lockBackendUrl: true,
      benchUrl: 'https://override.example.com',
    });

    setRuntimeConfig({ backendUrl: 'https://updated.example.com' });
    expect(getRuntimeConfig()).toEqual({
      backendUrl: 'https://updated.example.com',
      lockBackendUrl: true,
      benchUrl: 'https://updated.example.com',
    });
  });

  it('caches /config.json unless forceReload is true', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ backendUrl: 'https://first.example.com' }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ backendUrl: 'https://second.example.com' }),
      } as Response);
    vi.stubGlobal('fetch', fetchMock);

    const first = await loadRuntimeConfig();
    const cached = await loadRuntimeConfig();
    expect(first.backendUrl).toBe('https://first.example.com');
    expect(cached.backendUrl).toBe('https://first.example.com');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const reloaded = await loadRuntimeConfig(true);
    expect(reloaded.backendUrl).toBe('https://second.example.com');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
