import type { UserConfig } from 'vite';

export interface CreateFrappeViteConfigOptions {
  /** Dev proxy target for `/api`, `/assets`, and `/files`. */
  backendProxyTarget?: string;
  /** Dev proxy target for `/socket.io` WebSocket traffic. */
  socketioProxyTarget?: string;
  /** Path to the `vyogodesk-frappe` package root (defaults to this preset's directory). */
  frappeUiRoot?: string;
  /** Consumer application root directory (defaults to `process.cwd()`). */
  projectRoot?: string;
  /** Dev server port (defaults to `5173`). */
  port?: number;
}

/** Build a standard Vite configuration for vyogodesk-frappe and downstream extension apps. */
export declare function createFrappeViteConfig(options?: CreateFrappeViteConfigOptions): UserConfig;

export default createFrappeViteConfig;
