import { useSyncExternalStore } from 'react';
import { ShellRegistry, type ShellConfig } from '../core/registry/ShellRegistry';

/** Reactive snapshot of the current app-shell configuration from `ShellRegistry`. */
export function useShellConfig(): Readonly<ShellConfig> {
  return useSyncExternalStore(
    ShellRegistry.subscribe,
    ShellRegistry.getSnapshot,
    ShellRegistry.getSnapshot
  );
}
