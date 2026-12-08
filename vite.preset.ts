import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react-swc';
import type { Plugin, UserConfig } from 'vite';

export interface CreateFrappeViteConfigOptions {
  /** Dev proxy target for `/api`, `/assets`, and `/files`. */
  backendProxyTarget?: string;
  /** Dev proxy target for `/socket.io` WebSocket traffic. */
  socketioProxyTarget?: string;
  /** Path to the `frappe-react-ui` package root (auto-resolved for consumers). */
  frappeUiRoot?: string;
  /** Consumer application root directory (defaults to `process.cwd()`). */
  projectRoot?: string;
  /** Dev server port (defaults to `5173`). */
  port?: number;
}

function safeRealpath(targetPath: string): string {
  try {
    return fs.realpathSync(targetPath);
  } catch {
    return path.resolve(targetPath);
  }
}

function resolveFrappeUiRoot(explicitRoot: string | undefined, projectRoot: string): string {
  if (explicitRoot) {
    return path.resolve(explicitRoot);
  }

  const candidates = [
    path.join(projectRoot, 'package.json'),
    fileURLToPath(import.meta.url),
  ];

  for (const anchor of candidates) {
    try {
      const req = createRequire(anchor);
      return path.dirname(req.resolve('frappe-react-ui/package.json'));
    } catch {
      // Try next resolution anchor
    }
  }

  return path.dirname(fileURLToPath(import.meta.url));
}

/**
 * Resolves `@/...` imports originating from `frappe-react-ui/src/**` back to `frappe-react-ui/src/`,
 * allowing downstream consumer apps to bind `@/` to their own `src/` directory without breaking
 * internal library imports.
 */
export function frappeUiInternalAlias(frappeUiRoot: string): Plugin {
  const frappeUiSrc = path.resolve(frappeUiRoot, 'src');
  const frappeUiSrcPrefix = `${frappeUiSrc}${path.sep}`;
  const realFrappeUiSrc = safeRealpath(frappeUiSrc);
  const realFrappeUiSrcPrefix = `${realFrappeUiSrc}${path.sep}`;

  return {
    name: 'frappe-ui-internal-alias',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (!source.startsWith('@/') || !importer) {
        return null;
      }

      const cleanImporter = importer.split('?')[0];
      const normalizedImporter = path.resolve(cleanImporter);
      let matchedRoot: string | null = null;

      if (
        normalizedImporter === frappeUiSrc ||
        normalizedImporter.startsWith(frappeUiSrcPrefix)
      ) {
        matchedRoot = frappeUiSrc;
      } else {
        const realImporter = safeRealpath(normalizedImporter);
        if (
          realImporter === realFrappeUiSrc ||
          realImporter.startsWith(realFrappeUiSrcPrefix)
        ) {
          matchedRoot = realFrappeUiSrc;
        }
      }

      if (!matchedRoot) {
        return null;
      }

      const target = path.resolve(matchedRoot, source.slice(2));
      return this.resolve(target, importer, { ...options, skipSelf: true });
    },
  };
}

function manualChunks(id: string): string | undefined {
  if (!id.includes('node_modules')) {
    return undefined;
  }

  if (
    id.includes('/react/') ||
    id.includes('/react-dom/') ||
    id.includes('/react-router') ||
    id.includes('/scheduler/')
  ) {
    return 'vendor-react';
  }
  if (id.includes('/@radix-ui/')) {
    return 'vendor-radix';
  }
  if (id.includes('/recharts/') || id.includes('/d3-') || id.includes('/victory-vendor/')) {
    return 'vendor-charts';
  }
  if (id.includes('/@tanstack/')) {
    return 'vendor-tanstack';
  }
  if (id.includes('/lucide-react/')) {
    const iconMatch = id.match(/\/lucide-react\/dist\/esm\/icons\/([^/]+)\.js$/);
    if (iconMatch && iconMatch[1] !== 'index') {
      return iconMatch[1][0] <= 'l' ? 'vendor-icons-a-l' : 'vendor-icons-m-z';
    }
    if (id.includes('/lucide-react/dist/esm/icons/index.js')) {
      return 'vendor-icons';
    }
    return 'vendor-icons-core';
  }

  return undefined;
}

/**
 * Build a standard Vite configuration for `frappe-react-ui` and downstream extension apps.
 */
export function createFrappeViteConfig(options: CreateFrappeViteConfigOptions = {}): UserConfig {
  const projectRoot = path.resolve(options.projectRoot ?? process.cwd());
  const frappeUiRoot = resolveFrappeUiRoot(options.frappeUiRoot, projectRoot);
  const isExternalConsumer = safeRealpath(frappeUiRoot) !== safeRealpath(projectRoot);

  // Dev ergonomics only — same-origin proxy hides real CORS/CSRF behavior, so production/E2E
  // should use runtime `/config.json` or cross-origin backendUrl instead.
  const backendTarget =
    options.backendProxyTarget ||
    process.env.VITE_BACKEND_PROXY_TARGET ||
    process.env.VITE_BENCH_PROXY_TARGET ||
    'http://localhost:8000';

  // Frappe's realtime server is a separate Node process on its own port (default 9000).
  const socketTarget =
    options.socketioProxyTarget ||
    process.env.VITE_SOCKETIO_PROXY_TARGET ||
    'http://localhost:9000';

  const server: NonNullable<UserConfig['server']> & { allowedHosts?: boolean | string[] } = {
    host: '0.0.0.0',
    // 5000 collides with macOS ControlCenter (AirPlay Receiver) on the loopback interface.
    port: options.port ?? 5173,
    allowedHosts: true,
    proxy: {
      '/api': backendTarget,
      '/assets': backendTarget,
      '/files': backendTarget,
      '/socket.io': { target: socketTarget, ws: true },
    },
  };

  return {
    server,
    plugins: [frappeUiInternalAlias(frappeUiRoot), react()],
    resolve: {
      alias: {
        '@': path.resolve(projectRoot, 'src'),
      },
      dedupe: ['react', 'react-dom', 'react-router-dom', '@tanstack/react-query'],
    },
    ...(isExternalConsumer
      ? {
          optimizeDeps: {
            exclude: ['frappe-react-ui'],
          },
        }
      : {}),
    build: {
      rollupOptions: {
        output: {
          manualChunks,
        },
      },
    },
  };
}

export default createFrappeViteConfig;
