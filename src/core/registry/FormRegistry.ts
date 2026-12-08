// FormRegistry (1C) — the DATA layer for form toolbar buttons and named slots.
// Subscribable with cached per-key array references so useSyncExternalStore gets
// referentially stable snapshots between mutations.

import type { ReactNode } from 'react';
import type { FormController } from '../types';
import { createSubscribable } from './createSubscribable';

export interface FormButton {
  label: string;
  group?: 'Actions' | 'Create' | string;
  onClick: (frm: FormController) => void;
  condition?: (frm: FormController) => boolean;
}

/** Matches Desk's named slots: before-fields, after-fields, sidebar, tab:<name>. */
export type FormSlotName = 'before-fields' | 'after-fields' | 'sidebar' | `tab:${string}`;

const EMPTY_BUTTONS: readonly FormButton[] = Object.freeze([]);
const EMPTY_SLOTS: readonly ReactNode[] = Object.freeze([]);

class FormRegistryImpl {
  private buttons = new Map<string, readonly FormButton[]>();
  private slots = new Map<string, Map<FormSlotName, readonly ReactNode[]>>();
  private subscribable = createSubscribable();

  subscribe = this.subscribable.subscribe;
  getSnapshot = this.subscribable.getSnapshot;

  addButton(doctype: string, button: FormButton): () => void {
    const existing = this.buttons.get(doctype) ?? EMPTY_BUTTONS;
    const duplicateIdx = existing.findIndex(
      (b) => b.label === button.label && (b.group ?? '') === (button.group ?? '')
    );
    const nextButtons =
      duplicateIdx >= 0
        ? [...existing.slice(0, duplicateIdx), button, ...existing.slice(duplicateIdx + 1)]
        : [...existing, button];
    this.buttons.set(doctype, nextButtons);
    this.subscribable.notify();

    return () => {
      const current = this.buttons.get(doctype);
      if (!current) return;
      const next = current.filter((b) => b !== button);
      if (next.length !== current.length) {
        if (next.length === 0) this.buttons.delete(doctype);
        else this.buttons.set(doctype, next);
        this.subscribable.notify();
      }
    };
  }

  removeButton(doctype: string, label: string, group?: string): void {
    const current = this.buttons.get(doctype);
    if (!current) return;
    const next = current.filter(
      (b) => !(b.label === label && (group === undefined || (b.group ?? '') === group))
    );
    if (next.length !== current.length) {
      if (next.length === 0) this.buttons.delete(doctype);
      else this.buttons.set(doctype, next);
      this.subscribable.notify();
    }
  }

  clearButtons(doctype: string): void {
    if (this.buttons.delete(doctype)) {
      this.subscribable.notify();
    }
  }

  getButtons(doctype: string): readonly FormButton[] {
    return this.buttons.get(doctype) ?? EMPTY_BUTTONS;
  }

  addSlot(doctype: string, slot: FormSlotName, content: ReactNode): () => void {
    let doctypeSlots = this.slots.get(doctype);
    if (!doctypeSlots) {
      doctypeSlots = new Map<FormSlotName, readonly ReactNode[]>();
      this.slots.set(doctype, doctypeSlots);
    }
    const existing = doctypeSlots.get(slot) ?? EMPTY_SLOTS;
    doctypeSlots.set(slot, [...existing, content]);
    this.subscribable.notify();

    return () => {
      const current = this.slots.get(doctype)?.get(slot);
      if (!current) return;
      const next = current.filter((c) => c !== content);
      if (next.length !== current.length) {
        if (next.length === 0) this.slots.get(doctype)?.delete(slot);
        else this.slots.get(doctype)?.set(slot, next);
        this.subscribable.notify();
      }
    };
  }

  getSlotContent(doctype: string, slot: FormSlotName): readonly ReactNode[] {
    return this.slots.get(doctype)?.get(slot) ?? EMPTY_SLOTS;
  }

  clear(): void {
    this.buttons.clear();
    this.slots.clear();
    this.subscribable.notify();
  }
}

export const FormRegistry = new FormRegistryImpl();
