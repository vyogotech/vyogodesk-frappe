import type { DocPerm, Document, DocTypeMeta, FrappeFilter, FrappeFilterOperator } from '../core/types';
import { EventBus } from '../core/eventbus/EventBus';
import { ListRegistry } from '../core/registry/ListRegistry';
import { getFrappeClient } from '../lib/api/client';
import { getPermissionSession, resolveFieldPermission } from '../lib/perm/evaluate';
import {
    ensureDeskRuntimeInstalled,
    evaluateDeskScript,
    getOrCreateFrappeRuntime,
    isDeskRuntimeEnabled,
    registerDocTypeMeta,
} from '../lib/deskRuntime';

export interface ListFilter {
    fieldname: string;
    operator: FrappeFilterOperator;
    value: unknown;
}

export interface ListOptions {
    fields?: string[];
    filters?: ListFilter[];
    page?: number;
    pageSize?: number;
    orderBy?: string;
    orderDir?: 'asc' | 'desc';
}

export interface ListState {
    data: Document[];
    /** null means the backend hit its statement timeout — genuinely unknown, not zero (C3). */
    total: number | null;
    hasMore: boolean;
    page: number;
    pageSize: number;
    filters: ListFilter[];
    orderBy?: string;
    orderDir?: 'asc' | 'desc';
    isLoading: boolean;
    error: string | null;
}

/**
 * ListController — real `reportview.get` + separate `get_count` (closes C3: pagination could
 * never advance past page 1 because `total` was `data.length`), fetching every `in_list_view`
 * column instead of just name/creation/modified (closes C4).
 */
export class ListController {
    private doctype: string;
    private meta: DocTypeMeta | null = null;
    private docperms: DocPerm[] = [];
    private state: ListState;
    private subscribers: Set<(state: ListState) => void> = new Set();
    private currentFilters: ListFilter[] = [];
    private currentOrderBy?: string;
    private currentOrderDir?: 'asc' | 'desc';
    private currentFields?: string[];
    private allowedColumns?: readonly string[] | null;
    private loadSeq = 0;
    private suppressEventRefresh = false;

    constructor(doctype: string, allowedColumns?: readonly string[] | null) {
        this.doctype = doctype;
        this.allowedColumns = allowedColumns ?? null;
        this.state = {
            data: [],
            total: null,
            hasMore: false,
            page: 1,
            pageSize: 20,
            filters: [],
            isLoading: false,
            error: null,
        };
    }

    // ============================================================================
    // State Management
    // ============================================================================

    private setState(partial: Partial<ListState>): void {
        this.state = { ...this.state, ...partial };
        this.notifySubscribers();
    }

    private notifySubscribers(): void {
        for (const subscriber of this.subscribers) {
            subscriber(this.state);
        }
    }

    subscribe(callback: (state: ListState) => void): () => void {
        this.subscribers.add(callback);
        callback(this.state);
        return () => this.subscribers.delete(callback);
    }

    getState(): ListState {
        return this.state;
    }

    // ============================================================================
    // Data Operations
    // ============================================================================

    async loadMeta(): Promise<DocTypeMeta> {
        if (!this.meta) {
            const { meta, childMetas, docperms } = await getFrappeClient().getMeta(this.doctype);
            this.meta = meta;
            this.docperms = docperms ?? [];
            if (isDeskRuntimeEnabled() && meta) {
                ensureDeskRuntimeInstalled();
                registerDocTypeMeta(meta, childMetas ?? {});
                if (meta.__list_js) {
                    evaluateDeskScript(meta.__list_js, `${this.doctype}.__list_js`, 'doctype_js', this.doctype);
                }
                if (meta.__custom_list_js) {
                    evaluateDeskScript(meta.__custom_list_js, `${this.doctype}.__custom_list_js`, 'doctype_js', this.doctype);
                }
            }
        }
        return this.meta;
    }

    getDocPerms(): DocPerm[] {
        return this.docperms;
    }

    /** Every readable `in_list_view` field, plus `name`/`docstatus`, which the list UI always needs
     *  (row key, and the real docstatus-based status badge — C8) regardless of DocType config,
     *  plus `title_field` — the list renders it as the leading human-readable column (Desk's
     *  "Subject"), and it is frequently NOT flagged in_list_view (Sales Invoice's customer_name,
     *  Item's item_name), so omitting it here left that column fetching nothing and showing "-". */
    private defaultListFields(): string[] {
        const permCtx = { docperms: this.docperms, ...getPermissionSession() };
        const fields = this.meta?.fields ?? [];
        const fieldByName = new Map(fields.map((f) => [f.fieldname, f]));
        const isReadable = (fieldname: string): boolean => {
            const df = fieldByName.get(fieldname);
            return !df || resolveFieldPermission(df, permCtx).visible;
        };

        const configuredColumns = this.allowedColumns ?? ListRegistry.getVisibleColumns(this.doctype);
        if (configuredColumns && configuredColumns.length > 0) {
            const allowedReadable = configuredColumns.filter(
                (f) => typeof f === 'string' && f.trim().length > 0 && isReadable(f)
            );
            return Array.from(new Set(['name', 'docstatus', 'modified', ...allowedReadable]));
        }

        const inListView = fields
            .filter((f) => f.in_list_view && resolveFieldPermission(f, permCtx).visible)
            .map((f) => f.fieldname);
        const titleField =
            this.meta?.title_field && isReadable(this.meta.title_field)
                ? this.meta.title_field
                : undefined;
        const deskSettings = isDeskRuntimeEnabled()
            ? getOrCreateFrappeRuntime().listview_settings?.[this.doctype]
            : undefined;
        const rawAddFields = deskSettings?.add_fields;
        const addFields = Array.isArray(rawAddFields)
            ? rawAddFields.filter(
                  (f): f is string => typeof f === 'string' && f.trim().length > 0 && isReadable(f)
              )
            : [];
        return Array.from(
            new Set(['name', 'docstatus', 'modified', ...(titleField ? [titleField] : []), ...inListView, ...addFields])
        );
    }

    async load(options: ListOptions = {}): Promise<void> {
        const {
            page = 1,
            pageSize = this.state.pageSize,
            fields,
            filters,
            orderBy,
            orderDir,
        } = options;

        if (filters !== undefined) {
            this.currentFilters = [...filters];
        }
        if (orderBy !== undefined) {
            this.currentOrderBy = orderBy;
        }
        if (orderDir !== undefined) {
            this.currentOrderDir = orderDir;
        }
        if (fields !== undefined) {
            this.currentFields = [...fields];
        }

        const seq = ++this.loadSeq;
        this.setState({ isLoading: true, error: null, filters: [...this.currentFilters] });

        try {
            const meta = await this.loadMeta();
            if (seq !== this.loadSeq) return;
            if (meta?.issingle) {
                this.setState({
                    data: [],
                    total: 0,
                    hasMore: false,
                    filters: [...this.currentFilters],
                    isLoading: false,
                });
                return;
            }

            const frappeFilters: FrappeFilter[] | undefined =
                this.currentFilters.length > 0
                    ? this.currentFilters.map((f) => [f.fieldname, f.operator, f.value])
                    : undefined;

            const queryFields =
                this.currentFields && this.currentFields.length > 0
                    ? this.currentFields
                    : this.defaultListFields();

            const { rows, totalCount, hasMore } = await getFrappeClient().getList<Document>({
                doctype: this.doctype,
                fields: queryFields,
                filters: frappeFilters,
                orderBy: this.currentOrderBy
                    ? `${this.currentOrderBy} ${this.currentOrderDir || 'desc'}`
                    : undefined,
                start: (page - 1) * pageSize,
                pageLength: pageSize,
            });
            if (seq !== this.loadSeq) return;

            this.setState({
                data: rows.map((row) => ({ ...row, doctype: this.doctype })),
                page,
                pageSize,
                total: totalCount,
                hasMore,
                filters: [...this.currentFilters],
                orderBy: this.currentOrderBy,
                orderDir: this.currentOrderDir,
                isLoading: false,
            });
        } catch (error) {
            if (seq !== this.loadSeq) return;
            this.setState({
                error: error instanceof Error ? error.message : 'Failed to load data',
                isLoading: false,
            });
        }
    }

    async setFilters(filters: ListFilter[]): Promise<void> {
        this.currentFilters = [...filters];
        await this.load({ page: 1, pageSize: this.state.pageSize, filters: this.currentFilters });
    }

    async clearFilters(): Promise<void> {
        this.currentFilters = [];
        await this.load({ page: 1, pageSize: this.state.pageSize, filters: [] });
    }

    getFilters(): ListFilter[] {
        return [...this.currentFilters];
    }

    async refresh(): Promise<void> {
        await this.load({ page: this.state.page, pageSize: this.state.pageSize });
    }

    async goToPage(page: number): Promise<void> {
        await this.load({ page, pageSize: this.state.pageSize });
    }

    async setPageSize(pageSize: number): Promise<void> {
        await this.load({ page: 1, pageSize });
    }

    async setSort(orderBy: string | undefined, orderDir: 'asc' | 'desc' = 'asc'): Promise<void> {
        this.currentOrderBy = orderBy;
        this.currentOrderDir = orderBy ? orderDir : undefined;
        await this.load({
            page: 1,
            pageSize: this.state.pageSize,
            orderBy: this.currentOrderBy,
            orderDir: this.currentOrderDir,
        });
    }

    // ============================================================================
    // Document Operations
    // ============================================================================

    /**
     * Subscribes this list controller to `EventBus` document mutations (`doc:saved`, `doc:deleted`)
     * for its DocType so creating, editing, submitting, cancelling, amending, or deleting a record
     * anywhere in the app (Sheet form, Quick Entry, Kanban, etc.) automatically refreshes the list.
     */
    connectDocumentEvents(): () => void {
        const handleMutation = (payload: { doctype: string }) => {
            if (payload.doctype !== this.doctype) return;
            if (this.suppressEventRefresh || this.meta?.issingle) return;
            void this.refresh();
        };

        const unsubSaved = EventBus.on('doc:saved', handleMutation);
        const unsubDeleted = EventBus.on('doc:deleted', handleMutation);
        return () => {
            unsubSaved();
            unsubDeleted();
        };
    }

    async delete(name: string): Promise<void> {
        await getFrappeClient().deleteDoc(this.doctype, name);
        this.suppressEventRefresh = true;
        try {
            EventBus.emit('doc:deleted', { doctype: this.doctype, name });
        } finally {
            this.suppressEventRefresh = false;
        }
        await this.refresh();
    }

    /** One batch of parallel requests, not N sequential round trips (closes half of C10). */
    async deleteMultiple(names: string[]): Promise<void> {
        const client = getFrappeClient();
        await Promise.all(names.map((name) => client.deleteDoc(this.doctype, name)));
        this.suppressEventRefresh = true;
        try {
            for (const name of names) {
                EventBus.emit('doc:deleted', { doctype: this.doctype, name });
            }
        } finally {
            this.suppressEventRefresh = false;
        }
        await this.refresh();
    }

    // ============================================================================
    // Getters
    // ============================================================================

    getMeta(): DocTypeMeta | null {
        return this.meta;
    }

    getDoctype(): string {
        return this.doctype;
    }
}

export function createListController(
    doctype: string,
    allowedColumns?: readonly string[] | null
): ListController {
    return new ListController(doctype, allowedColumns);
}
