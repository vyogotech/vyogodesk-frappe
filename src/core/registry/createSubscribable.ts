/**
 * Shared subscription and snapshot helper for registries consumed via React's
 * `useSyncExternalStore`. Snapshots are computed only inside `notify()`, never
 * during `getSnapshot()`, so reference identity stays stable between mutations.
 */
export interface Subscribable<TSnapshot = number> {
  subscribe: (listener: () => void) => () => void;
  notify: () => void;
  getSnapshot: () => TSnapshot;
}

export function createSubscribable(): Subscribable<number>;
export function createSubscribable<TSnapshot>(computeSnapshot: () => TSnapshot): Subscribable<TSnapshot>;
export function createSubscribable<TSnapshot = number>(
  computeSnapshot?: () => TSnapshot
): Subscribable<TSnapshot> {
  const listeners = new Set<() => void>();
  let version = 0;
  let snapshot: TSnapshot = computeSnapshot
    ? computeSnapshot()
    : (version as unknown as TSnapshot);

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  const notify = (): void => {
    version += 1;
    snapshot = computeSnapshot
      ? computeSnapshot()
      : (version as unknown as TSnapshot);
    for (const listener of listeners) {
      listener();
    }
  };

  const getSnapshot = (): TSnapshot => snapshot;

  return { subscribe, notify, getSnapshot };
}
