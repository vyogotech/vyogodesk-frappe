import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useStore, type StoreApi } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import type { Document, DocField, DocInfo, DocPerm, DocTypeMeta } from '../core/types';
import { ScriptRegistry } from '../core/registry/ScriptRegistry';
import { loadAndRunClientScripts } from '../lib/scripts';
import { getFrappeClient } from '../lib/api/client';
import { useDocRealtime } from '../lib/realtime/useDocRealtime';
import { toast } from './use-toast';
import { createFormStore, type FormIntro, type FormState } from '../store/formStore';
import { FormControllerImpl, createFormController, createNewDocument, type DocstatusAction } from '../controllers/FormController';
import {
    awaitDeskRuntimeIfBooting,
    clearPendingMappedDoc,
    consumePendingMappedDoc,
    createDeskFrmAdapter,
    ensureDeskRuntimeInstalled,
    getOrCreateFrappeRuntime,
    isDeskRuntimeEnabled,
    registerDocTypeMeta,
    type DeskFrmAdapter,
} from '../lib/deskRuntime';

interface UseFormControllerOptions {
    doctype: string;
    name?: string;
    prefill?: Record<string, unknown>;
    onSave?: (doc: Document) => void;
    onError?: (error: Error) => void;
}

interface UseFormControllerReturn {
    frm: FormControllerImpl | null;
    /** The store instance backing `frm` — pass to <FormStoreProvider> so FieldDispatcher (and
     *  anything else rendered inside this form) reads/writes the SAME state as `frm` does. */
    store: StoreApi<FormState> | null;
    doc: Document | null;
    docinfo: DocInfo | null;
    docperms: DocPerm[];
    meta: DocTypeMeta | null;
    isLoading: boolean;
    isSaving: boolean;
    isDirty: boolean;
    errors: Record<string, string>;
    fieldOverrides: Map<string, Partial<DocField>>;
    intro: FormIntro | null;
    saveDisabled: boolean;
    save: (action?: DocstatusAction) => Promise<void>;
    reload: () => Promise<void>;
    /** Reloads sidebar docinfo (attachments, comments, tags) without discarding unsaved form edits. */
    refreshDocInfo: () => Promise<void>;
    getValue: <T = unknown>(fieldname: string) => T;
    setValue: (fieldname: string, value: unknown) => Promise<void>;
    setProperty: (fieldname: string, property: keyof DocField, value: unknown) => void;
}

/**
 * useFormController — React hook wiring a FormController to a per-instance formStore (1B) and
 * the real FrappeClient (1A). Each call creates its OWN store, so two forms mounted at once
 * (e.g. a quick-entry dialog over a list) have fully independent state — the A1 fix.
 */
export function useFormController(options: UseFormControllerOptions): UseFormControllerReturn {
    const { doctype, name, prefill, onSave, onError } = options;
    const isNew = !name || name === 'new' || name.startsWith('new-');

    const [frm, setFrm] = useState<FormControllerImpl | null>(null);
    const [meta, setMeta] = useState<DocTypeMeta | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [isSaving, setIsSaving] = useState(false);

    // A fresh store per (doctype, name) — created synchronously and memoized per record.
    const store = useMemo(
        () => createFormStore({ name: name ?? '', doctype, docstatus: 0 }),
        [doctype, name]
    );
    const { draft, isDirty, errors, overrides, intro, saveDisabled, docinfo, docperms } = useStore(
        store,
        useShallow((s) => ({
            draft: s.draft,
            isDirty: s.isDirty,
            errors: s.errors,
            overrides: s.overrides,
            intro: s.intro,
            saveDisabled: s.saveDisabled,
            docinfo: s.docinfo,
            docperms: s.docperms,
        }))
    );

    useEffect(() => {
        let mounted = true;
        let deskAdapter: DeskFrmAdapter | null = null;

        const init = async () => {
            setIsLoading(true);
            const client = getFrappeClient();

            try {
                if (isDeskRuntimeEnabled()) {
                    ensureDeskRuntimeInstalled();
                    await awaitDeskRuntimeIfBooting().catch(() => undefined);
                }

                const { meta: docMeta, childMetas, docperms: metaDocPerms, userSettings } = await client.getMeta(doctype);
                if (!mounted) return;
                setMeta(docMeta);
                store.getState().setMetaBundle(childMetas ?? {}, userSettings ?? {}, metaDocPerms ?? []);
                if (isDeskRuntimeEnabled()) {
                    registerDocTypeMeta(docMeta, childMetas ?? {});
                }
                const isSingle = !!docMeta.issingle;
                const mappedDoc = name ? consumePendingMappedDoc(doctype, name) : undefined;
                const effectiveName = isSingle ? doctype : name;
                const effectiveIsNew = isSingle ? false : isNew || Boolean(mappedDoc);

                let initialDoc: Document;
                let initialDocInfo: DocInfo | null = null;
                if (mappedDoc) {
                    initialDoc = { ...mappedDoc };
                    for (const field of docMeta.fields) {
                        if (
                            (field.fieldtype === 'Table' || field.fieldtype === 'Table MultiSelect') &&
                            !Array.isArray(initialDoc[field.fieldname])
                        ) {
                            initialDoc[field.fieldname] = [];
                        }
                    }
                } else if (effectiveIsNew) {
                    initialDoc = createNewDocument(doctype, docMeta);
                    if (isDeskRuntimeEnabled()) {
                        const frappe = getOrCreateFrappeRuntime();
                        if (frappe.route_options && typeof frappe.route_options === 'object') {
                            initialDoc = { ...initialDoc, ...frappe.route_options };
                            frappe.route_options = null;
                        }
                    }
                    if (prefill) {
                        initialDoc = { ...initialDoc, ...prefill };
                    }
                } else {
                    const loaded = await client.getDoc(doctype, effectiveName!);
                    initialDoc = loaded.doc;
                    initialDocInfo = loaded.docinfo ?? null;
                }

                if (!mounted) return;

                store.getState().resetTo(initialDoc);
                store.getState().setDocInfo(initialDocInfo);
                const controller = createFormController(store, docMeta, effectiveIsNew, client);
                if (isDeskRuntimeEnabled()) {
                    deskAdapter = createDeskFrmAdapter(controller, store);
                    controller.attachDeskAdapter(deskAdapter);
                    deskAdapter.script_manager.setup();
                }
                setFrm(controller);

                // When `meta.__custom_js` is present, Desk setup() already registered the doctype's
                // Client Scripts; only load via getList fallback when `__custom_js` wasn't bundled.
                if (!docMeta.__custom_js) {
                    await loadAndRunClientScripts(doctype);
                }

                await ScriptRegistry.executeHook(doctype, 'onload', controller);
                if (deskAdapter) {
                    await deskAdapter.runLifecycleEvent('onload', { markDirty: effectiveIsNew ? undefined : false });
                    await deskAdapter.runLifecycleEvent('onload_post_render', { markDirty: effectiveIsNew ? undefined : false });
                }
                await ScriptRegistry.executeHook(doctype, 'refresh', controller);
                if (deskAdapter) {
                    await deskAdapter.runLifecycleEvent('refresh', { markDirty: effectiveIsNew ? undefined : false });
                }
            } catch (error: unknown) {
                console.error('[useFormController] Init error:', error);
                onError?.(error instanceof Error ? error : new Error(String(error)));
            } finally {
                if (mounted) setIsLoading(false);
            }
        };

        init();

        return () => {
            mounted = false;
            deskAdapter?.dispose();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [doctype, name, isNew]);

    const save = useCallback(
        async (action: DocstatusAction = 'Save') => {
            if (!frm) return;
            setIsSaving(true);
            try {
                await frm.save(action);
                if (name && isDeskRuntimeEnabled()) {
                    clearPendingMappedDoc(doctype, name);
                }
                onSave?.(frm.doc);
            } catch (error: unknown) {
                onError?.(error instanceof Error ? error : new Error(String(error)));
                throw error;
            } finally {
                setIsSaving(false);
            }
        },
        [frm, onSave, onError]
    );

    const reload = useCallback(async () => {
        if (!frm) return;
        try {
            await frm.reload();
        } catch (error: unknown) {
            onError?.(error instanceof Error ? error : new Error(String(error)));
        }
    }, [frm, onError]);

    const refreshDocInfo = useCallback(async () => {
        const effectiveName = meta?.issingle ? doctype : (draft?.name || name);
        const effectiveIsNew = meta?.issingle
            ? false
            : !effectiveName || effectiveName === 'new' || effectiveName.startsWith('new-');
        if (!doctype || !effectiveName || effectiveIsNew) return;
        try {
            const client = getFrappeClient();
            const { docinfo: fresh } = await client.getDoc(doctype, effectiveName);
            store.getState().setDocInfo(fresh ?? null);
        } catch (error) {
            console.error('[useFormController] Failed to refresh docinfo:', error);
        }
    }, [doctype, name, draft?.name, meta?.issingle, store]);

    // 4A: if someone else saves this document while it's open here, a clean form silently picks
    // up their change; a dirty form is left alone and just told — auto-overwriting in-progress
    // edits would be worse than doing nothing. See docs/BASELINE.md's "4A" note for the
    // same-origin constraint this currently requires (Frappe's socket auth rejects genuinely
    // cross-origin connections — this works via the dev proxy / any same-origin deployment).
    useDocRealtime(doctype, isNew ? undefined : name, {
        onRemoteChange: () => {
            if (!isDirty) {
                reload();
            } else {
                toast({
                    title: 'Document changed elsewhere',
                    description: `${doctype} ${name} was updated by someone else. Your unsaved changes were not overwritten — reload manually to see their changes.`,
                    variant: 'destructive',
                });
            }
        },
    });

    const getValue = useCallback(<T = unknown>(fieldname: string): T => draft?.[fieldname] as T, [draft]);

    const setValue = useCallback(
        async (fieldname: string, value: unknown) => {
            if (!frm) return;
            await frm.set_value(fieldname as keyof Document, value);
        },
        [frm]
    );

    const setProperty = useCallback(
        (fieldname: string, property: keyof DocField, value: unknown) => {
            if (!frm) return;
            frm.set_df_property(fieldname, property, value);
        },
        [frm]
    );

    return {
        frm,
        store,
        doc: draft,
        docinfo,
        docperms,
        meta,
        isLoading,
        isSaving,
        isDirty,
        errors,
        fieldOverrides: overrides,
        intro,
        saveDisabled,
        save,
        reload,
        refreshDocInfo,
        getValue,
        setValue,
        setProperty,
    };
}
