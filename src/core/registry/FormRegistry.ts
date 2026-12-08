// FormRegistry (1C) — the DATA layer for form toolbar buttons and named slots.
// Subscribable with cached per-key array references so useSyncExternalStore gets
// referentially stable snapshots between mutations.

import type { ComponentType, ReactNode } from 'react';
import type { DocAttachment, DocInfo, DocTypeMeta, FormController } from '../types';
import { createSubscribable } from './createSubscribable';

export interface FormButton {
  label: string;
  group?: 'Actions' | 'Create' | string;
  onClick: (frm: FormController) => void;
  condition?: (frm: FormController) => boolean;
}

/** Matches Desk's named slots: before-fields, after-fields, sidebar, tab:<name>. */
export type FormSlotName = 'before-fields' | 'after-fields' | 'sidebar' | `tab:${string}`;

export type FormSidebarTab = 'comments' | 'attachments' | 'details';

export interface FormAttachmentsProps {
  doctype: string;
  name: string;
  attachments?: readonly DocAttachment[];
  meta?: Pick<
    DocTypeMeta,
    'max_attachments' | 'make_attachments_public' | 'protect_attached_files'
  > | null;
  docstatus?: 0 | 1 | 2;
  readOnly?: boolean;
  onRefresh?: () => void | Promise<void>;
  className?: string;
}

export type FormAttachmentsComponent = ComponentType<FormAttachmentsProps>;

export interface FormSidebarProps {
  doctype: string;
  name: string;
  docinfo?: DocInfo | null;
  meta?: Pick<
    DocTypeMeta,
    'max_attachments' | 'make_attachments_public' | 'protect_attached_files'
  > | null;
  docstatus?: 0 | 1 | 2;
  readOnly?: boolean;
  defaultTab?: FormSidebarTab;
  activeTab?: FormSidebarTab;
  onTabChange?: (tab: FormSidebarTab) => void;
  onRefresh?: () => void | Promise<void>;
  className?: string;
}

export type FormSidebarComponent = ComponentType<FormSidebarProps>;

export interface RegisteredFormComponent<P> {
  component: ComponentType<P>;
  extensionName: string;
}

const ANONYMOUS = 'unknown extension';
const EMPTY_BUTTONS: readonly FormButton[] = Object.freeze([]);
const EMPTY_SLOTS: readonly ReactNode[] = Object.freeze([]);

class FormRegistryImpl {
  private buttons = new Map<string, readonly FormButton[]>();
  private slots = new Map<string, Map<FormSlotName, readonly ReactNode[]>>();
  private attachmentsComponent: RegisteredFormComponent<FormAttachmentsProps> | null = null;
  private attachmentsByDocType = new Map<string, RegisteredFormComponent<FormAttachmentsProps>>();
  private sidebarComponent: RegisteredFormComponent<FormSidebarProps> | null = null;
  private sidebarByDocType = new Map<string, RegisteredFormComponent<FormSidebarProps>>();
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

  /**
   * Register a global Attachments panel override (used by all DocTypes unless a per-DocType
   * override is registered via `registerAttachmentsFor`).
   */
  registerAttachments(component: FormAttachmentsComponent, extensionName?: string): () => void {
    const entry: RegisteredFormComponent<FormAttachmentsProps> = {
      component,
      extensionName: extensionName ?? ANONYMOUS,
    };
    this.attachmentsComponent = entry;
    this.subscribable.notify();
    return () => {
      if (this.attachmentsComponent === entry) {
        this.attachmentsComponent = null;
        this.subscribable.notify();
      }
    };
  }

  /** Register an Attachments panel override scoped to a single DocType (takes precedence over global). */
  registerAttachmentsFor(
    doctype: string,
    component: FormAttachmentsComponent,
    extensionName?: string
  ): () => void {
    const entry: RegisteredFormComponent<FormAttachmentsProps> = {
      component,
      extensionName: extensionName ?? ANONYMOUS,
    };
    this.attachmentsByDocType.set(doctype, entry);
    this.subscribable.notify();
    return () => {
      if (this.attachmentsByDocType.get(doctype) === entry) {
        this.attachmentsByDocType.delete(doctype);
        this.subscribable.notify();
      }
    };
  }

  /** Resolves the Attachments component with layered precedence: per-DocType -> global -> null. */
  getAttachmentsComponent(doctype: string): RegisteredFormComponent<FormAttachmentsProps> | null {
    return this.attachmentsByDocType.get(doctype) ?? this.attachmentsComponent;
  }

  /**
   * Register a global Activity & Attachments sidebar override (used by all DocTypes unless a
   * per-DocType override is registered via `registerSidebarFor`).
   */
  registerSidebar(component: FormSidebarComponent, extensionName?: string): () => void {
    const entry: RegisteredFormComponent<FormSidebarProps> = {
      component,
      extensionName: extensionName ?? ANONYMOUS,
    };
    this.sidebarComponent = entry;
    this.subscribable.notify();
    return () => {
      if (this.sidebarComponent === entry) {
        this.sidebarComponent = null;
        this.subscribable.notify();
      }
    };
  }

  /** Register a Document Sidebar override scoped to a single DocType (takes precedence over global). */
  registerSidebarFor(
    doctype: string,
    component: FormSidebarComponent,
    extensionName?: string
  ): () => void {
    const entry: RegisteredFormComponent<FormSidebarProps> = {
      component,
      extensionName: extensionName ?? ANONYMOUS,
    };
    this.sidebarByDocType.set(doctype, entry);
    this.subscribable.notify();
    return () => {
      if (this.sidebarByDocType.get(doctype) === entry) {
        this.sidebarByDocType.delete(doctype);
        this.subscribable.notify();
      }
    };
  }

  /** Resolves the Document Sidebar component with layered precedence: per-DocType -> global -> null. */
  getSidebarComponent(doctype: string): RegisteredFormComponent<FormSidebarProps> | null {
    return this.sidebarByDocType.get(doctype) ?? this.sidebarComponent;
  }

  clear(): void {
    this.buttons.clear();
    this.slots.clear();
    this.attachmentsComponent = null;
    this.attachmentsByDocType.clear();
    this.sidebarComponent = null;
    this.sidebarByDocType.clear();
    this.subscribable.notify();
  }
}

export const FormRegistry = new FormRegistryImpl();
