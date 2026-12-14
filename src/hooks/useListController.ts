import { useState, useEffect, useCallback, useRef } from 'react';
import {
    ListController,
    createListController,
    type ListFilter,
    type ListState,
} from '../controllers/ListController';
import type { DocPerm, DocTypeMeta } from '../core/types';

export type { ListFilter } from '../controllers/ListController';

export interface UseListControllerOptions {
    doctype: string;
    pageSize?: number;
    autoLoad?: boolean;
    initialFilters?: ListFilter[];
    /** Optional explicit column allowlist (fetches only these columns + name/docstatus/modified). */
    allowedColumns?: readonly string[] | null;
}

export interface UseListControllerReturn extends ListState {
    controller: ListController | null;
    meta: DocTypeMeta | null;
    docperms: DocPerm[];
    filters: ListFilter[];
    refresh: () => Promise<void>;
    goToPage: (page: number) => Promise<void>;
    setPageSize: (size: number) => Promise<void>;
    setSort: (orderBy: string | undefined, orderDir?: 'asc' | 'desc') => Promise<void>;
    setFilters: (filters: ListFilter[]) => Promise<void>;
    clearFilters: () => Promise<void>;
    deleteItem: (name: string) => Promise<void>;
    deleteItems: (names: string[]) => Promise<void>;
}

/**
 * useListController — React hook for managing list views
 */
export function useListController(options: UseListControllerOptions): UseListControllerReturn {
    const { doctype, pageSize = 20, autoLoad = true, initialFilters, allowedColumns } = options;

    const controllerRef = useRef<ListController | null>(null);
    const initialFiltersRef = useRef<ListFilter[] | undefined>(initialFilters);
    initialFiltersRef.current = initialFilters;
    const allowedColumnsKey = allowedColumns ? allowedColumns.join(',') : '';

    const [state, setState] = useState<ListState>({
        data: [],
        total: null,
        hasMore: false,
        page: 1,
        pageSize,
        filters: initialFilters ?? [],
        isLoading: false,
        error: null,
    });
    const [meta, setMeta] = useState<DocTypeMeta | null>(null);
    const [docperms, setDocPerms] = useState<DocPerm[]>([]);

    // Initialize controller
    useEffect(() => {
        let cancelled = false;
        const controller = createListController(doctype, allowedColumns);
        controllerRef.current = controller;

        // Subscribe to state changes and cross-component document mutations
        const unsubscribe = controller.subscribe((nextState) => {
            if (!cancelled) setState(nextState);
        });
        const unsubscribeEvents = controller.connectDocumentEvents();

        // Load meta and data
        const init = async () => {
            try {
                const docMeta = await controller.loadMeta();
                if (cancelled) return;
                setMeta(docMeta);
                setDocPerms(controller.getDocPerms());

                if (autoLoad && !docMeta?.issingle) {
                    const seedFilters = initialFiltersRef.current;
                    await controller.load(
                        seedFilters !== undefined
                            ? { pageSize, filters: seedFilters }
                            : { pageSize }
                    );
                }
            } catch (error) {
                if (!cancelled) {
                    setState((prev) => ({
                        ...prev,
                        error: error instanceof Error ? error.message : 'Failed to load metadata',
                        isLoading: false,
                    }));
                }
            }
        };

        init();

        return () => {
            cancelled = true;
            unsubscribe();
            unsubscribeEvents();
        };
    }, [doctype, pageSize, autoLoad, allowedColumnsKey]);

    const refresh = useCallback(async () => {
        await controllerRef.current?.refresh();
    }, []);

    const goToPage = useCallback(async (page: number) => {
        await controllerRef.current?.goToPage(page);
    }, []);

    const setPageSizeFn = useCallback(async (size: number) => {
        await controllerRef.current?.setPageSize(size);
    }, []);

    const setSortFn = useCallback(async (orderBy: string | undefined, orderDir?: 'asc' | 'desc') => {
        await controllerRef.current?.setSort(orderBy, orderDir);
    }, []);

    const setFilters = useCallback(async (filters: ListFilter[]) => {
        await controllerRef.current?.setFilters(filters);
    }, []);

    const clearFilters = useCallback(async () => {
        await controllerRef.current?.clearFilters();
    }, []);

    const deleteItem = useCallback(async (name: string) => {
        await controllerRef.current?.delete(name);
    }, []);

    const deleteItems = useCallback(async (names: string[]) => {
        await controllerRef.current?.deleteMultiple(names);
    }, []);

    return {
        controller: controllerRef.current,
        meta,
        docperms,
        ...state,
        refresh,
        goToPage,
        setPageSize: setPageSizeFn,
        setSort: setSortFn,
        setFilters,
        clearFilters,
        deleteItem,
        deleteItems,
    };
}
