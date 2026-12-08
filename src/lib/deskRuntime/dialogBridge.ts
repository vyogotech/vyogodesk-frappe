/**
 * Dialog bridge for Frappe Desk `frappe.ui.Dialog` and `frappe.prompt`, backed by
 * a subscribable store rendered natively with shadcn `<Dialog>` + `<FieldDispatcher>`.
 */

import type { DocField } from '../../core/types';
import { createSubscribable } from '../../core/registry/createSubscribable';

export interface DeskDialogFieldDef extends Omit<Partial<DocField>, 'reqd' | 'read_only' | 'hidden'> {
  fieldname: string;
  label?: string;
  fieldtype: DocField['fieldtype'];
  options?: string;
  default?: unknown;
  reqd?: 0 | 1 | boolean;
  read_only?: 0 | 1 | boolean;
  hidden?: 0 | 1 | boolean;
  depends_on?: string;
  description?: string;
  onchange?: (e?: unknown) => void;
  get_query?: () => unknown;
}

export interface DeskDialogOptions {
  title?: string;
  fields?: DeskDialogFieldDef[];
  size?: 'small' | 'large' | 'extra-large';
  primary_action_label?: string;
  primary_action?: (values: Record<string, unknown>, ...rest: unknown[]) => void | Promise<void>;
  secondary_action_label?: string;
  secondary_action?: () => void | Promise<void>;
  no_submit_on_enter?: boolean;
  minimizable?: boolean;
  static?: boolean;
}

export interface DeskDialogSnapshot {
  id: string;
  title: string;
  fields: DeskDialogFieldDef[];
  size?: 'small' | 'large' | 'extra-large';
  primaryActionLabel: string;
  secondaryActionLabel?: string;
  primaryDisabled: boolean;
  values: Record<string, unknown>;
  overrides: Map<string, Partial<DocField>>;
  open: boolean;
}

export interface DeskDialogFieldProxy {
  df: DeskDialogFieldDef;
  get_value: () => unknown;
  set_value: (val: unknown) => Promise<void>;
  $wrapper: unknown;
  get_query?: () => unknown;
}

export interface DeskDialogInstance {
  id: string;
  title: string;
  fields: DeskDialogFieldDef[];
  fields_dict: Record<string, DeskDialogFieldProxy>;
  values: Record<string, unknown>;
  primary_action_label?: string;
  primary_action?: (values: Record<string, unknown>) => void | Promise<void>;
  secondary_action_label?: string;
  secondary_action?: () => void | Promise<void>;
  onhide?: () => void;
  on_page_show?: () => void;
  show: () => void;
  hide: () => void;
  get_values: (ignoreErrors?: boolean) => Record<string, unknown> | null;
  get_value: (fieldname: string) => unknown;
  set_value: (fieldname: string, value: unknown) => Promise<void>;
  set_values: (dict: Record<string, unknown>) => Promise<void>;
  set_df_property: (fieldname: string, prop: keyof DocField, value: unknown) => void;
  get_field: (fieldname: string) => DeskDialogFieldProxy | undefined;
  set_title: (title: string) => void;
  set_primary_action: (label: string, action: (values: Record<string, unknown>) => void | Promise<void>) => void;
  set_secondary_action: (action: () => void | Promise<void>) => void;
  set_secondary_action_label: (label: string) => void;
  disable_primary_action: () => void;
  enable_primary_action: () => void;
  clear: () => void;
}

interface InternalDialogRecord {
  snapshot: DeskDialogSnapshot;
  instance: DeskDialogInstance;
}

const dialogSubscribable = createSubscribable();
const activeDialogs = new Map<string, InternalDialogRecord>();
let dialogSeq = 0;
let cachedSnapshots: DeskDialogSnapshot[] = [];

function rebuildSnapshots(): void {
  cachedSnapshots = Array.from(activeDialogs.values())
    .filter((entry) => entry.snapshot.open)
    .map((entry) => ({
      ...entry.snapshot,
      values: { ...entry.snapshot.values },
      overrides: new Map(entry.snapshot.overrides),
    }));
  dialogSubscribable.notify();
}

export const deskDialogStore = {
  subscribe: dialogSubscribable.subscribe,
  getSnapshot: (): DeskDialogSnapshot[] => cachedSnapshots,
  updateFieldValue(dialogId: string, fieldname: string, value: unknown): void {
    const rec = activeDialogs.get(dialogId);
    if (!rec) return;
    rec.instance.set_value(fieldname, value);
  },
  invokePrimary(dialogId: string): void {
    const rec = activeDialogs.get(dialogId);
    if (!rec) return;
    const values = rec.instance.get_values();
    if (!values) return;
    if (typeof rec.instance.primary_action === 'function') {
      void rec.instance.primary_action(values);
    } else {
      rec.instance.hide();
    }
  },
  invokeSecondary(dialogId: string): void {
    const rec = activeDialogs.get(dialogId);
    if (!rec) return;
    if (typeof rec.instance.secondary_action === 'function') {
      void rec.instance.secondary_action();
    }
    rec.instance.hide();
  },
  dismiss(dialogId: string): void {
    const rec = activeDialogs.get(dialogId);
    if (!rec) return;
    rec.instance.hide();
  },
  resetAll(): void {
    activeDialogs.clear();
    rebuildSnapshots();
  },
};

export function createDeskDialog(opts: DeskDialogOptions = {}): DeskDialogInstance {
  dialogSeq += 1;
  const id = `desk-dialog-${dialogSeq}`;
  const fields = (opts.fields ?? []).map((f) => ({ ...f }));
  const values: Record<string, unknown> = {};
  for (const field of fields) {
    if (field.fieldname && field.default !== undefined) {
      values[field.fieldname] = field.default;
    }
  }

  const snapshot: DeskDialogSnapshot = {
    id,
    title: opts.title ?? 'Dialog',
    fields,
    size: opts.size,
    primaryActionLabel: opts.primary_action_label ?? 'Submit',
    secondaryActionLabel: opts.secondary_action_label,
    primaryDisabled: false,
    values,
    overrides: new Map(),
    open: false,
  };

  const fieldsDict: Record<string, DeskDialogFieldProxy> = {};

  const instance: DeskDialogInstance = {
    id,
    title: snapshot.title,
    fields,
    fields_dict: fieldsDict,
    values: snapshot.values,
    primary_action_label: opts.primary_action_label,
    primary_action: opts.primary_action,
    secondary_action_label: opts.secondary_action_label,
    secondary_action: opts.secondary_action,

    show() {
      snapshot.open = true;
      rebuildSnapshots();
      if (typeof instance.on_page_show === 'function') {
        try {
          instance.on_page_show();
        } catch (err) {
          console.warn('[DeskRuntime] Dialog.on_page_show failed:', err);
        }
      }
    },

    hide() {
      const wasOpen = snapshot.open;
      snapshot.open = false;
      activeDialogs.delete(id);
      rebuildSnapshots();
      if (wasOpen && typeof instance.onhide === 'function') {
        try {
          instance.onhide();
        } catch (err) {
          console.warn('[DeskRuntime] Dialog.onhide failed:', err);
        }
      }
    },

    get_values(ignoreErrors = false) {
      if (!ignoreErrors) {
        for (const f of snapshot.fields) {
          const override = snapshot.overrides.get(f.fieldname);
          const reqd = override?.reqd !== undefined ? override.reqd : f.reqd;
          const hidden = override?.hidden !== undefined ? override.hidden : f.hidden;
          const val = snapshot.values[f.fieldname];
          if (reqd && !hidden && (val === undefined || val === null || val === '')) {
            return null;
          }
        }
      }
      return { ...snapshot.values };
    },

    get_value(fieldname) {
      return snapshot.values[fieldname];
    },

    async set_value(fieldname, value) {
      snapshot.values[fieldname] = value;
      instance.values[fieldname] = value;
      if (snapshot.open) {
        rebuildSnapshots();
      }
      const fieldDef = snapshot.fields.find((f) => f.fieldname === fieldname);
      if (fieldDef?.onchange) {
        try {
          fieldDef.onchange();
        } catch (err) {
          console.warn(`[DeskRuntime] Dialog field onchange failed (${fieldname}):`, err);
        }
      }
    },

    async set_values(dict) {
      for (const [key, val] of Object.entries(dict)) {
        await instance.set_value(key, val);
      }
    },

    set_df_property(fieldname, prop, value) {
      const prev = snapshot.overrides.get(fieldname) ?? {};
      snapshot.overrides.set(fieldname, { ...prev, [prop]: value });
      const fieldDef = snapshot.fields.find((f) => f.fieldname === fieldname);
      if (fieldDef) {
        (fieldDef as unknown as Record<string, unknown>)[prop] = value;
      }
      if (snapshot.open) {
        rebuildSnapshots();
      }
    },

    get_field(fieldname) {
      return fieldsDict[fieldname];
    },

    set_title(title) {
      snapshot.title = title;
      instance.title = title;
      if (snapshot.open) rebuildSnapshots();
    },

    set_primary_action(label, action) {
      snapshot.primaryActionLabel = label;
      instance.primary_action_label = label;
      instance.primary_action = action;
      if (snapshot.open) rebuildSnapshots();
    },

    set_secondary_action(action) {
      instance.secondary_action = action;
    },

    set_secondary_action_label(label) {
      snapshot.secondaryActionLabel = label;
      instance.secondary_action_label = label;
      if (snapshot.open) rebuildSnapshots();
    },

    disable_primary_action() {
      snapshot.primaryDisabled = true;
      if (snapshot.open) rebuildSnapshots();
    },

    enable_primary_action() {
      snapshot.primaryDisabled = false;
      if (snapshot.open) rebuildSnapshots();
    },

    clear() {
      for (const key of Object.keys(snapshot.values)) {
        delete snapshot.values[key];
      }
      if (snapshot.open) rebuildSnapshots();
    },
  };

  for (const field of fields) {
    if (!field.fieldname) continue;
    fieldsDict[field.fieldname] = {
      df: field,
      get_value: () => snapshot.values[field.fieldname],
      set_value: (val: unknown) => instance.set_value(field.fieldname, val),
      $wrapper: undefined,
      get_query: field.get_query,
    };
  }

  activeDialogs.set(id, { snapshot, instance });
  return instance;
}
