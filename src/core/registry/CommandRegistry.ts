// CommandRegistry (1C) — command-palette (⌘K) entries.
// Subscribable with cached snapshots for useSyncExternalStore.

import { createSubscribable } from './createSubscribable';

export interface Command {
  label: string;
  onRun: () => void;
  group?: string;
  icon?: string;
  shortcut?: string;
}

class CommandRegistryImpl {
  private commands: Command[] = [];
  private subscribable = createSubscribable<readonly Command[]>(() => [...this.commands]);

  subscribe = this.subscribable.subscribe;
  getSnapshot = this.subscribable.getSnapshot;

  add(command: Command): () => void {
    this.commands.push(command);
    this.subscribable.notify();

    return () => {
      const next = this.commands.filter((c) => c !== command);
      if (next.length !== this.commands.length) {
        this.commands = next;
        this.subscribable.notify();
      }
    };
  }

  getCommands(): Command[] {
    return [...this.commands];
  }

  clear(): void {
    this.commands = [];
    this.subscribable.notify();
  }
}

export const CommandRegistry = new CommandRegistryImpl();
