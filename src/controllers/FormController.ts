import type { Document, DocTypeMeta, DocField, FormController as IFormController } from '../core/types';
import type { StoreApi } from 'zustand';
import type { FormState } from '../store/formStore';
import type { FrappeClient } from '../lib/api/client';
import { ScriptRegistry } from '../core/registry/ScriptRegistry';
import { EventBus } from '../core/eventbus/EventBus';
import { collectLayoutHiddenFields, evaluateFieldVisibility } from '../lib/expr/dependsOn';
import { getPermissionSession, resolveFieldPermission, type PermissionContext } from '../lib/perm/evaluate';
import { isFieldAllowedByList } from '../views/forms/wizardModel';
import { getOrCreateFrappeRuntime, isDeskRuntimeEnabled, type DeskFrmAdapter } from '../lib/deskRuntime';
import {
    generateLocalDocName,
    prepareDocForSave,
    validateDocumentName,
} from '../lib/frappe/naming';

export type DocstatusAction = 'Save' | 'Submit' | 'Cancel' | 'Update';

/** Structural/presentational fieldtypes — they hold no value, so they can never be "missing". */
const LAYOUT_FIELDTYPES = new Set<DocField['fieldtype']>([
    'Section Break',
    'Column Break',
    'Tab Break',
    'HTML',
    'Button',
    'Heading',
]);

/**
 * FormControllerImpl — Frappe-like `frm` object for client scripts, now backed by a per-instance
 * formStore (1B) instead of the old app-wide store, and the real FrappeClient (1A) instead of
 * DocumentModel's REST calls — closing A8 (save now goes through `savedocs`: conflict detection,
 * _server_messages, exc_type all survive) and A1 (two forms no longer share state).
 */
export class FormControllerImpl implements IFormController {
    private _meta: DocTypeMeta;
    private _isNew: boolean;
    private store: StoreApi<FormState>;
    private client: FrappeClient;
    private _deskAdapter: DeskFrmAdapter | null = null;

    constructor(store: StoreApi<FormState>, meta: DocTypeMeta, isNew: boolean, client: FrappeClient) {
        this.store = store;
        this._meta = meta;
        this._isNew = isNew;
        this.client = client;
    }

    attachDeskAdapter(adapter: DeskFrmAdapter | null): void {
        this._deskAdapter = adapter;
    }

    get deskAdapter(): DeskFrmAdapter | null {
        return this._deskAdapter;
    }

    // ============================================================================
    // Properties
    // ============================================================================

    get doc(): Document {
        return this.store.getState().draft;
    }

    get doctype(): string {
        return this._meta.name;
    }

    get docname(): string {
        return this.is_single ? this.doctype : this.doc.name;
    }

    get meta(): DocTypeMeta {
        return this._meta;
    }

    get is_single(): boolean {
        return !!this._meta.issingle;
    }

    get is_new(): boolean {
        return this.is_single ? false : this._isNew;
    }

    get is_dirty(): boolean {
        return this.store.getState().isDirty;
    }

    get docstatus(): 0 | 1 | 2 {
        return this.doc.docstatus ?? 0;
    }

    // ============================================================================
    // Value Operations
    // ============================================================================

    get_value<K extends keyof Document>(fieldname: K): Document[K] {
        return this.doc[fieldname];
    }

    async set_value<K extends keyof Document>(fieldname: K, value: Document[K]): Promise<void> {
        const oldValue = this.doc[fieldname];
        if (oldValue === value) return;

        // setValue, never resetTo — marks dirty without touching errors/overrides (the C1 fix).
        this.store.getState().setValue(fieldname as string, value);
        this._deskAdapter?.syncWorkingDocFromStore(this.store.getState().draft);

        EventBus.emit('field:changed', {
            doctype: this.doctype,
            name: this.docname,
            fieldname: fieldname as string,
            value,
            oldValue,
        });

        await ScriptRegistry.executeFieldChange(this.doctype, fieldname as string, this);
        if (this._deskAdapter && isDeskRuntimeEnabled()) {
            await this._deskAdapter.script_manager.trigger(fieldname as string, this.doctype, this.docname);
        }
    }

    // ============================================================================
    // Field Property Operations
    // ============================================================================

    set_df_property(fieldname: string, property: keyof DocField, value: unknown): void {
        this.store.getState().setOverride(fieldname, property, value);
    }

    toggle_display(fieldname: string, show: boolean): void {
        this.set_df_property(fieldname, 'hidden', !show);
    }

    toggle_reqd(fieldname: string, reqd: boolean): void {
        this.set_df_property(fieldname, 'reqd', reqd);
    }

    toggle_read_only(fieldname: string, read_only: boolean): void {
        this.set_df_property(fieldname, 'read_only', read_only);
    }

    // ============================================================================
    // Form Operations
    // ============================================================================

    /**
     * Mirrors FieldDispatcher's own visibility/mandatory resolution exactly — same overrides, same
     * evaluateFieldVisibility — so validation can never disagree with what's on screen. Reading
     * the STATIC `field.reqd`/`field.hidden` here (as this used to) produced unfixable saves: a
     * field hidden by `depends_on` but carrying `reqd: 1` blocked the save with an error attached
     * to a control that is not rendered anywhere, so the user saw a bare "Required fields missing"
     * with nothing highlighted and no way to satisfy it. It also missed the inverse — fields made
     * mandatory only via `mandatory_depends_on` were never checked at all, so the server rejected
     * them later with a much worse message.
     *
     * The same reasoning covers a field whose own conditions pass but whose enclosing Tab/Section
     * Break is hidden — the form drops those breaks wholesale, so the field is just as unreachable.
     */
    validate(): Record<string, string> {
        return this.validateFields();
    }

    /**
     * Validates either the entire form (when `subset` is omitted) or only a specific set of
     * fieldnames (used by `FormWizard` per-step validation before advancing Next).
     */
    validateFields(subset?: ReadonlySet<string>): Record<string, string> {
        const errors: Record<string, string> =
            !subset || subset.has('__newname')
                ? { ...validateDocumentName(this._meta, this.doc, this._isNew) }
                : {};
        const doc = this.doc;
        const { overrides, docperms, visibleFields, childMetas } = this.store.getState();
        const visibleSet = visibleFields ? new Set(visibleFields) : null;
        const permCtx = { docperms, ...getPermissionSession() };
        const layoutHidden = collectLayoutHiddenFields(this._meta.fields, doc);

        for (const field of this._meta.fields) {
            if (LAYOUT_FIELDTYPES.has(field.fieldtype)) continue;
            if (subset && !subset.has(field.fieldname)) continue;

            const effectiveField = { ...field, ...(overrides.get(field.fieldname) ?? {}) };
            const fieldPerm = resolveFieldPermission(effectiveField, permCtx);
            if (!fieldPerm.visible || !fieldPerm.editable) continue;
            if (!isFieldAllowedByList(effectiveField, doc, visibleSet)) continue;

            const { hidden, reqd } = evaluateFieldVisibility(effectiveField, doc);
            if (hidden || layoutHidden.has(field.fieldname)) continue;

            const value = doc[field.fieldname];
            const isTableField =
                effectiveField.fieldtype === 'Table' || effectiveField.fieldtype === 'Table MultiSelect';

            if (isTableField) {
                const rows = Array.isArray(value) ? value : [];
                if (reqd && rows.length === 0) {
                    errors[field.fieldname] = `${effectiveField.label || field.fieldname} is required`;
                    continue;
                }
                if (effectiveField.fieldtype === 'Table' && rows.length > 0 && effectiveField.options) {
                    const childMeta = childMetas[effectiveField.options];
                    if (childMeta?.fields) {
                        const childError = validateChildTableField(effectiveField, rows, childMeta, permCtx);
                        if (childError) {
                            errors[field.fieldname] = childError;
                        }
                    }
                }
                continue;
            }

            if (!reqd) continue;
            if (value === undefined || value === null || value === '') {
                errors[field.fieldname] = `${effectiveField.label || field.fieldname} is required`;
            }
        }
        return errors;
    }

    /** Validates a single wizard step's fields and syncs their inline errors in the form store. */
    validateStep(fieldnames: readonly string[]): Record<string, string> {
        const subset = new Set(fieldnames);
        const stepErrors = this.validateFields(subset);
        const storeState = this.store.getState();
        for (const fieldname of fieldnames) {
            storeState.setError(fieldname, stepErrors[fieldname] ?? null);
        }
        return stepErrors;
    }

    async save(action: DocstatusAction = 'Save'): Promise<void> {
        const validateResult = await ScriptRegistry.executeHook(this.doctype, 'validate', this);
        if (!validateResult) {
            throw new Error('Validation failed');
        }
        if (this._deskAdapter && isDeskRuntimeEnabled()) {
            const deskValid = await this._deskAdapter.runLifecycleEvent('validate');
            if (!deskValid) {
                throw new Error('Validation failed');
            }
        }

        await ScriptRegistry.executeHook(this.doctype, 'before_save', this);
        if (this._deskAdapter && isDeskRuntimeEnabled()) {
            await this._deskAdapter.runLifecycleEvent('before_save');
        }

        const errors = this.validate();
        if (Object.keys(errors).length > 0) {
            for (const [fieldname, error] of Object.entries(errors)) {
                this.store.getState().setError(fieldname, error);
            }
            // Name the fields — a required field can sit on a collapsed section or an
            // inactive tab, where its inline error is invisible, so "Required fields missing"
            // alone left nothing to act on.
            const labels: string[] = [];
            if (errors.__newname) {
                labels.push(`${this._meta.name} Name`);
            }
            for (const f of this._meta.fields) {
                if (errors[f.fieldname]) {
                    labels.push(f.label || f.fieldname);
                }
            }
            throw new Error(`Required: ${labels.join(', ')}`);
        }

        const docToSave = prepareDocForSave(this._meta, this.doc, this._isNew);

        const { doc: savedDoc, docinfo: savedDocInfo } = await this.client.saveDoc(docToSave, action);

        this._isNew = false;
        // resetTo is the ONLY thing that clears dirty/errors/overrides — a completed save
        // qualifies (a fresh, authoritative copy of the document just arrived from the server).
        this.store.getState().resetTo(savedDoc);
        if (savedDocInfo && Object.keys(savedDocInfo).length > 0) {
            this.store.getState().setDocInfo(savedDocInfo);
        }
        this._deskAdapter?.syncWorkingDocFromStore(savedDoc);

        await ScriptRegistry.executeHook(this.doctype, action === 'Submit' ? 'after_submit' : 'after_save', this);
        if (this._deskAdapter && isDeskRuntimeEnabled()) {
            await this._deskAdapter.runLifecycleEvent(action === 'Submit' ? 'after_submit' : 'after_save', { markDirty: false });
        }

        EventBus.emit('doc:saved', { doctype: this.doctype, name: savedDoc.name, doc: savedDoc });
    }

    async submit(): Promise<void> {
        await ScriptRegistry.executeHook(this.doctype, 'before_submit', this);
        if (this._deskAdapter && isDeskRuntimeEnabled()) {
            const ok = await this._deskAdapter.runLifecycleEvent('before_submit');
            if (!ok) throw new Error('Submit validation failed');
        }
        await this.save('Submit');
    }

    async cancel(): Promise<void> {
        await ScriptRegistry.executeHook(this.doctype, 'before_cancel', this);
        if (this._deskAdapter && isDeskRuntimeEnabled()) {
            const ok = await this._deskAdapter.runLifecycleEvent('before_cancel');
            if (!ok) throw new Error('Cancel validation failed');
        }
        const { doc: cancelledDoc, docinfo: cancelledDocInfo } = await this.client.saveDoc(this.doc, 'Cancel');
        this.store.getState().resetTo(cancelledDoc);
        if (cancelledDocInfo && Object.keys(cancelledDocInfo).length > 0) {
            this.store.getState().setDocInfo(cancelledDocInfo);
        }
        this._deskAdapter?.syncWorkingDocFromStore(cancelledDoc);
        await ScriptRegistry.executeHook(this.doctype, 'after_cancel', this);
        if (this._deskAdapter && isDeskRuntimeEnabled()) {
            await this._deskAdapter.runLifecycleEvent('after_cancel', { markDirty: false });
        }
        EventBus.emit('doc:saved', { doctype: this.doctype, name: cancelledDoc.name, doc: cancelledDoc });
    }

    async reload(): Promise<void> {
        if (this._isNew) return;

        const { doc, docinfo } = await this.client.getDoc(this.doctype, this.docname);
        this.store.getState().resetTo(doc);
        if (docinfo) {
            this.store.getState().setDocInfo(docinfo);
        }
        this._deskAdapter?.syncWorkingDocFromStore(doc);

        await ScriptRegistry.executeHook(this.doctype, 'refresh', this);
        if (this._deskAdapter && isDeskRuntimeEnabled()) {
            await this._deskAdapter.runLifecycleEvent('refresh', { markDirty: false });
        }
    }

    refresh_fields(): void {
        // No-op: zustand subscribers (useFormStore selectors) re-render on their own when the
        // store changes — there is no separate "trigger a re-render" step needed anymore.
    }

    set_intro(message: string | null, color?: string): void {
        this.store.getState().setIntro(message, color);
    }

    set_save_disabled(disabled: boolean): void {
        this.store.getState().setSaveDisabled(disabled);
    }

    // ============================================================================
    // Event Triggering
    // ============================================================================

    trigger(event: string, ...args: unknown[]): void {
        ScriptRegistry.executeHook(this.doctype, event, this, ...args);
        if (this._deskAdapter && isDeskRuntimeEnabled()) {
            const cdt = typeof args[0] === 'string' ? args[0] : this.doctype;
            const cdn = typeof args[1] === 'string' ? args[1] : this.docname;
            void this._deskAdapter.script_manager.trigger(event, cdt, cdn);
        }
    }
}

/**
 * Resolves a Link field's default value from live Desk user permissions, user defaults,
 * and system defaults — mirroring Frappe's `frappe/public/js/frappe/model/create_new.js`.
 */
function resolveDeskLinkDefault(doctype: string, field: DocField): unknown {
    if (!isDeskRuntimeEnabled()) return undefined;
    if (field.read_only || !field.options || field.options === 'User') return undefined;

    try {
        const frappe = getOrCreateFrappeRuntime();
        const userPermissions = frappe.defaults.get_user_permissions();
        const hasAnyUserPerms = Object.keys(userPermissions).length > 0;
        const { allowed_records, default_doc } = hasAnyUserPerms
            ? frappe.perm.filter_allowed_docs_for_doctype(userPermissions[field.options], doctype)
            : { allowed_records: [], default_doc: null };

        const ignoreUserPerms = Boolean((field as unknown as { ignore_user_permissions?: number | boolean }).ignore_user_permissions);
        const hasScopedUserPerms = !ignoreUserPerms && allowed_records.length > 0;

        if (hasScopedUserPerms && default_doc) {
            return default_doc;
        }

        let candidate: unknown;
        if (!ignoreUserPerms) {
            const userDefaults = frappe.defaults.get_user_defaults(field.options);
            if (userDefaults.length === 1) {
                candidate = userDefaults[0];
            }
        }
        if (candidate === undefined || candidate === null || candidate === '') {
            candidate = frappe.defaults.get_user_default(field.fieldname);
        }
        if (candidate === undefined || candidate === null || candidate === '') {
            candidate = frappe.defaults.get_user_default(field.options);
        }
        if (
            (candidate === undefined || candidate === null || candidate === '') &&
            (field as unknown as { remember_last_selected_value?: number | boolean }).remember_last_selected_value
        ) {
            const lastSelected = (frappe.boot.user as Record<string, unknown> | undefined)
                ?.last_selected_values as Record<string, unknown> | undefined;
            candidate = lastSelected?.[field.options];
        }

        if (candidate !== undefined && candidate !== null && candidate !== '') {
            const strVal = String(candidate);
            if (!hasScopedUserPerms || allowed_records.includes(strVal)) {
                return candidate;
            }
        }
    } catch {
        // Ignore if Desk runtime is not active
    }
    return undefined;
}

/** Builds a new, empty document with meta-declared defaults applied (mirrors Desk's create_new.js). */
export function createNewDocument(doctype: string, meta: DocTypeMeta): Document {
    // `__islocal` marks an unsaved doc and `name` uses Desk's `new-<slug>-<random>` localname
    // convention so `savedocs` can relink attachments and re-key `localname` cleanly.
    const doc: Document = {
        name: meta.issingle ? doctype : generateLocalDocName(doctype),
        doctype,
        docstatus: 0,
        __islocal: 1,
        __unsaved: 1,
    };
    for (const field of meta.fields) {
        if (field.fieldtype === 'Table' || field.fieldtype === 'Table MultiSelect') {
            doc[field.fieldname] = [];
            continue;
        }
        if ((field as unknown as { no_default?: number | boolean }).no_default) {
            continue;
        }
        if (field.default !== undefined && field.default !== null && field.default !== '') {
            doc[field.fieldname] = parseFieldDefault(field);
        } else if (field.fieldtype === 'Link') {
            const linkDefault = resolveDeskLinkDefault(doctype, field);
            if (linkDefault !== undefined) {
                doc[field.fieldname] = linkDefault;
            }
        } else if (field.fieldtype === 'Select' && field.options) {
            // Mirrors Desk create_new.js:107-114: auto-selects the first option when non-empty
            // (crucial for `naming_series` whose options start with the default series; optional
            // selects with a leading blank line remain unset because firstOption === '').
            const rawOptions = field.options as unknown;
            if (typeof rawOptions === 'string' && !['[Select]', 'Loading...'].includes(rawOptions.trim())) {
                const firstOption = rawOptions.split('\n')[0]?.trim() ?? '';
                if (firstOption) {
                    doc[field.fieldname] = firstOption;
                }
            } else if (Array.isArray(rawOptions) && rawOptions.length > 0) {
                const first = rawOptions[0];
                const firstOption =
                    typeof first === 'object' && first !== null && 'value' in first
                        ? String((first as { value?: unknown }).value ?? '').trim()
                        : String(first ?? '').trim();
                if (firstOption && !['[Select]', 'Loading...'].includes(firstOption)) {
                    doc[field.fieldname] = firstOption;
                }
            }
        }
    }
    return doc;
}

function pad2(n: number): string {
    return String(n).padStart(2, '0');
}

function formatLocalDate(now: Date): string {
    return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

function formatLocalTime(now: Date): string {
    return `${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`;
}

function parseFieldDefault(field: DocField): unknown {
    const { fieldtype, default: defaultValue } = field;
    if (defaultValue === undefined || defaultValue === null) return undefined;

    switch (fieldtype) {
        case 'Int':
            return parseInt(String(defaultValue), 10) || 0;
        case 'Float':
        case 'Currency':
        case 'Percent':
            return parseFloat(String(defaultValue)) || 0;
        case 'Check':
            return defaultValue === '1' || defaultValue === 1 || defaultValue === true;
        case 'Date': {
            const lower = String(defaultValue).trim().toLowerCase();
            if (lower === 'today' || lower === 'now') {
                return formatLocalDate(new Date());
            }
            return defaultValue;
        }
        case 'Datetime': {
            const lower = String(defaultValue).trim().toLowerCase();
            if (lower === 'now') {
                const now = new Date();
                return `${formatLocalDate(now)} ${formatLocalTime(now)}`;
            }
            if (lower === 'today') {
                return `${formatLocalDate(new Date())} 00:00:00`;
            }
            return defaultValue;
        }
        case 'Time': {
            const lower = String(defaultValue).trim().toLowerCase();
            if (lower === 'now') {
                return formatLocalTime(new Date());
            }
            return defaultValue;
        }
        case 'Table':
            return [];
        default: {
            const rawStr = String(defaultValue).trim();
            if (rawStr === '__user' || rawStr.toLowerCase() === 'user') {
                if (isDeskRuntimeEnabled()) {
                    return getOrCreateFrappeRuntime().session.user;
                }
            } else if (rawStr === 'user_fullname') {
                if (isDeskRuntimeEnabled()) {
                    return getOrCreateFrappeRuntime().session.user_fullname;
                }
            }
            return defaultValue;
        }
    }
}

export function createFormController(
    store: StoreApi<FormState>,
    meta: DocTypeMeta,
    isNew: boolean,
    client: FrappeClient
): FormControllerImpl {
    return new FormControllerImpl(store, meta, isNew, client);
}

function validateChildTableField(
    tableField: DocField,
    rows: readonly unknown[],
    childMeta: DocTypeMeta,
    parentPermCtx: PermissionContext
): string | null {
    const tableLabel = tableField.label || tableField.fieldname;
    // Child rows inherit the parent table's permlevel check for parent-scoped permissions,
    // and evaluate child-level `permlevel` against the same session roles.
    const childPermCtx: PermissionContext = {
        docperms: parentPermCtx.docperms,
        user: parentPermCtx.user,
        userRoles: parentPermCtx.userRoles,
    };
    const missing: string[] = [];

    for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        if (!row || typeof row !== 'object') continue;
        const rowRecord = row as Record<string, unknown>;
        const rowLayoutHidden = collectLayoutHiddenFields(childMeta.fields, rowRecord);

        for (const childField of childMeta.fields) {
            if (LAYOUT_FIELDTYPES.has(childField.fieldtype)) continue;
            if (rowLayoutHidden.has(childField.fieldname)) continue;

            const fieldPerm = resolveFieldPermission(childField, childPermCtx);
            if (!fieldPerm.visible || !fieldPerm.editable) continue;

            const { hidden, reqd } = evaluateFieldVisibility(childField, rowRecord);
            if (!reqd || hidden) continue;

            const val = rowRecord[childField.fieldname];
            const isEmpty =
                val === undefined ||
                val === null ||
                val === '' ||
                (Array.isArray(val) && val.length === 0);
            if (isEmpty) {
                missing.push(
                    `${tableLabel} (row ${i + 1}): ${childField.label || childField.fieldname} is required`
                );
            }
        }
    }

    return missing.length > 0 ? missing.join('; ') : null;
}
