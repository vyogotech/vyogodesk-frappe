// Per-form store (1B, Wave 1 frozen contract) — the fix for C1/A1. One store PER FORM INSTANCE,
// created by a factory and supplied through context, never a single app-wide document store.
// Two forms open at once (a quick-entry dialog on top of a list, a linked-doc preview) must not
// share this state.
//
// The critical invariant: `setValue` and `resetTo` are DIFFERENT operations. `setValue` marks
// dirty and must NEVER clear errors/overrides; only `resetTo` clears them. Conflating the two —
// which is exactly what the old global `useDocumentStore.setCurrentDoc` did on every keystroke —
// is bug C1, the subtlest and worst bug in this codebase.

import { createContext, useContext } from 'react';
import { createStore, useStore, type StoreApi } from 'zustand';
import type { Document, DocField, DocInfo, DocPerm, DocTypeMeta } from '../core/types';

export interface FormIntro {
  message: string;
  color?: string;
}

export interface FormState {
  draft: Document;
  isDirty: boolean;
  errors: Record<string, string>;
  /** set_df_property targets — also the seam for 3B's `frm.set_query` shim (link_filters). */
  overrides: Map<string, Partial<DocField>>;
  /** Child table DocType metas returned by parent `getdoctype` bundle (avoids redundant fetches). */
  childMetas: Record<string, DocTypeMeta>;
  /** Parsed `user_settings` from parent `getdoctype` (e.g. `GridView` child-table column settings). */
  userSettings: Record<string, unknown>;
  /** Configured `DocPerm` rows returned by `getdoctype` for field-level `permlevel` & action gating. */
  docperms: DocPerm[];
  /** Optional client-configured field allowlist (mandatory fields remain visible regardless). */
  visibleFields: readonly string[] | null;
  /** Optional Desk-style form intro/headline banner set by `frm.set_intro(...)`. */
  intro: FormIntro | null;
  /** Controlled by `frm.disable_save()` / `frm.enable_save()`. */
  saveDisabled: boolean;
  /** Document sidebar metadata (`attachments`, `comments`, `tags`, `assignments`, `permissions`). */
  docinfo: DocInfo | null;
  setValue<K extends string>(fieldname: K, value: unknown): void;
  setError(fieldname: string, msg: string | null): void;
  setOverride(fieldname: string, prop: keyof DocField, value: unknown): void;
  setMetaBundle(
    childMetas: Record<string, DocTypeMeta>,
    userSettings?: Record<string, unknown>,
    docperms?: DocPerm[]
  ): void;
  setIntro(message: string | null, color?: string): void;
  setSaveDisabled(disabled: boolean): void;
  setDocInfo(docinfo: DocInfo | null): void;
  setVisibleFields(fields: readonly string[] | null): void;
  /** Flush in-place mutations from Desk client scripts into React state without clearing errors/overrides. */
  syncFromScript(nextDoc: Document, markDirty?: boolean): void;
  /** The ONLY thing that clears dirty/errors/overrides — a fresh load or a completed save. */
  resetTo(doc: Document): void;
}

export function createFormStore(initial: Document): StoreApi<FormState> {
  return createStore<FormState>((set, get) => ({
    draft: initial,
    isDirty: false,
    errors: {},
    overrides: new Map(),
    childMetas: {},
    userSettings: {},
    docperms: [],
    visibleFields: null,
    intro: null,
    saveDisabled: false,
    docinfo: null,

    setValue(fieldname, value) {
      set({
        draft: { ...get().draft, [fieldname]: value },
        isDirty: true,
      });
    },

    setError(fieldname, msg) {
      const errors = { ...get().errors };
      if (msg) {
        errors[fieldname] = msg;
      } else {
        delete errors[fieldname];
      }
      set({ errors });
    },

    setOverride(fieldname, prop, value) {
      const overrides = new Map(get().overrides);
      const current = overrides.get(fieldname) ?? {};
      overrides.set(fieldname, { ...current, [prop]: value });
      set({ overrides });
    },

    setMetaBundle(childMetas, userSettings = {}, docperms = []) {
      set({ childMetas, userSettings, docperms });
    },

    setIntro(message, color) {
      set({ intro: message ? { message, color } : null });
    },

    setSaveDisabled(disabled) {
      set({ saveDisabled: disabled });
    },

    setDocInfo(docinfo) {
      set({ docinfo });
    },

    setVisibleFields(fields) {
      set({ visibleFields: fields ? [...fields] : null });
    },

    syncFromScript(nextDoc, markDirty) {
      const cloned: Document = { ...nextDoc };
      for (const [key, val] of Object.entries(nextDoc)) {
        if (Array.isArray(val)) {
          cloned[key] = val.map((item) =>
            item && typeof item === 'object' ? { ...(item as Record<string, unknown>) } : item,
          );
        }
      }
      set({
        draft: cloned,
        isDirty: markDirty !== undefined ? markDirty : get().isDirty,
      });
    },

    resetTo(doc) {
      set({ draft: doc, isDirty: false, errors: {}, overrides: new Map(), intro: null, saveDisabled: false });
    },
  }));
}

const FormStoreContext = createContext<StoreApi<FormState> | null>(null);

export const FormStoreProvider = FormStoreContext.Provider;

export function useFormStore<T>(selector: (state: FormState) => T): T {
  const store = useContext(FormStoreContext);
  if (!store) {
    throw new Error('useFormStore must be used within a <FormStoreProvider>');
  }
  return useStore(store, selector);
}

const DUMMY_FORM_STORE = createFormStore({ name: '', doctype: '' });

/** Safe override reader usable in components that may also render standalone outside a FormStoreProvider. */
export function useOptionalFormOverrides(): Map<string, Partial<DocField>> {
  const store = useContext(FormStoreContext);
  return useStore(store ?? DUMMY_FORM_STORE, (state) => state.overrides);
}

/** Safe meta-bundle reader so child tables can reuse parent `childMetas` and `userSettings.GridView`. */
export function useOptionalFormMetaBundle(): {
  childMetas: Record<string, DocTypeMeta>;
  userSettings: Record<string, unknown>;
} {
  const store = useContext(FormStoreContext);
  const childMetas = useStore(store ?? DUMMY_FORM_STORE, (state) => state.childMetas);
  const userSettings = useStore(store ?? DUMMY_FORM_STORE, (state) => state.userSettings);
  return { childMetas, userSettings };
}

/** Safe draft reader usable in components that may also render standalone outside a FormStoreProvider. */
export function useOptionalFormDraft(): Document | null {
  const store = useContext(FormStoreContext);
  const draft = useStore(store ?? DUMMY_FORM_STORE, (state) => state.draft);
  return store ? draft : null;
}

/** Safe docperms reader so fields and child tables can evaluate parent `permlevel` rules. */
export function useOptionalFormDocPerms(): DocPerm[] {
  const store = useContext(FormStoreContext);
  return useStore(store ?? DUMMY_FORM_STORE, (state) => state.docperms);
}
