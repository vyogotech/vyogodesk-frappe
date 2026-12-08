// Shared Vite preset for vyogodesk-frappe and downstream extension apps.
//
// Shipped as plain ESM JavaScript (types in vite.preset.d.ts) because Vite loads a consumer's
// vite.config.ts through Node, and Node refuses to strip TypeScript types from files under
// node_modules (ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react-swc';

function safeRealpath(targetPath) {
  try {
    return fs.realpathSync(targetPath);
  } catch {
    return path.resolve(targetPath);
  }
}

function manualChunks(id) {
  if (!id.includes('node_modules')) return undefined;

  if (
    id.includes('/react/') ||
    id.includes('/react-dom/') ||
    id.includes('/react-router') ||
    id.includes('/scheduler/')
  ) {
    return 'vendor-react';
  }
  if (id.includes('/@radix-ui/')) return 'vendor-radix';
  if (id.includes('/recharts/') || id.includes('/d3-') || id.includes('/victory-vendor/')) {
    return 'vendor-charts';
  }
  if (id.includes('/@tanstack/')) return 'vendor-tanstack';
  if (id.includes('/lucide-react/')) {
    const iconMatch = id.match(/\/lucide-react\/dist\/esm\/icons\/([^/]+)\.js$/);
    if (iconMatch && iconMatch[1] !== 'index') {
      return iconMatch[1][0] <= 'l' ? 'vendor-icons-a-l' : 'vendor-icons-m-z';
    }
    if (id.includes('/lucide-react/dist/esm/icons/index.js')) return 'vendor-icons';
    return 'vendor-icons-core';
  }
  return undefined;
}

/**
 * Build a standard Vite configuration for vyogodesk-frappe and downstream extension apps.
 * @param {import('./vite.preset').CreateFrappeViteConfigOptions} [options]
 * @returns {import('vite').UserConfig}
 */
export function createFrappeViteConfig(options = {}) {
  const projectRoot = path.resolve(options.projectRoot ?? process.cwd());
  const frappeUiRoot = path.resolve(options.frappeUiRoot ?? path.dirname(fileURLToPath(import.meta.url)));
  const isExternalConsumer = safeRealpath(frappeUiRoot) !== safeRealpath(projectRoot);

  // Dev ergonomics only — the same-origin proxy hides real CORS/CSRF behaviour, so production/E2E
  // should use runtime /config.json (or a same-origin reverse proxy) instead.
  const backendTarget =
    options.backendProxyTarget ||
    process.env.VITE_BACKEND_PROXY_TARGET ||
    process.env.VITE_BENCH_PROXY_TARGET ||
    'http://localhost:8000';

  // Frappe's realtime server is a separate Node process on its own port (default 9000).
  const socketTarget =
    options.socketioProxyTarget || process.env.VITE_SOCKETIO_PROXY_TARGET || 'http://localhost:9000';

  return {
    server: {
      host: '0.0.0.0',
      // 5000 collides with macOS ControlCenter (AirPlay Receiver) on the loopback interface.
      port: options.port ?? 5173,
      allowedHosts: true,
      proxy: {
        '/api': backendTarget,
        '/app': backendTarget,
        '/desk': backendTarget,
        '/banking': backendTarget,
        '/assets': backendTarget,
        '/files': backendTarget,
        '/socket.io': { target: socketTarget, ws: true },
      },
    },
    plugins: [react()],
    resolve: {
      alias: {
        '@': path.resolve(projectRoot, 'src'),
      },
      dedupe: ['react', 'react-dom', 'react-router-dom', '@tanstack/react-query'],
    },
    // vyogodesk-frappe ships TypeScript source; let Vite compile it rather than pre-bundling.
    ...(isExternalConsumer ? { optimizeDeps: { exclude: ['vyogodesk-frappe'] } } : {}),
    build: {
      rollupOptions: {
        output: { manualChunks },
      },
    },
  };
}

export default createFrappeViteConfig;
