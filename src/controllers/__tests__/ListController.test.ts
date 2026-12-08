import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createListController, type ListFilter } from '../ListController';
import type { DocTypeMeta, Document, GetListArgs } from '../../core/types';
import type { FrappeClient } from '../../lib/api/client';

const getMetaMock = vi.fn<FrappeClient['getMeta']>();
const getListMock = vi.fn<FrappeClient['getList']>();
const deleteDocMock = vi.fn<FrappeClient['deleteDoc']>();

vi.mock('../../lib/api/client', () => ({
    getFrappeClient: () => ({
        getMeta: getMetaMock,
        getList: getListMock,
        deleteDoc: deleteDocMock,
    }),
}));

const SAMPLE_META: DocTypeMeta = {
    name: 'Sales Invoice',
    module: 'Accounts',
    title_field: 'customer_name',
    fields: [
        { fieldname: 'customer_name', fieldtype: 'Data', label: 'Customer Name' },
        { fieldname: 'posting_date', fieldtype: 'Date', label: 'Posting Date', in_list_view: true },
        { fieldname: 'status', fieldtype: 'Select', label: 'Status', in_list_view: true },
    ],
};

function makeListResponse(rows: Record<string, unknown>[], totalCount: number) {
    return {
        rows: rows as Document[],
        keys: ['name', 'posting_date', 'status'],
        totalCount,
        hasMore: rows.length < totalCount,
    };
}

describe('ListController server-side filters and query persistence', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        getMetaMock.mockResolvedValue({
            meta: SAMPLE_META,
            childMetas: {},
            docperms: [],
        });
        getListMock.mockResolvedValue(
            makeListResponse(
                [{ name: 'SINV-001', posting_date: '2026-01-15', status: 'Open' }],
                45
            )
        );
        deleteDocMock.mockResolvedValue(undefined);
    });

    it('setFilters resets to page 1 and sends between, =, and is filters to getList', async () => {
        const controller = createListController('Sales Invoice');
        await controller.load({ page: 2, pageSize: 20 });

        const filters: ListFilter[] = [
            { fieldname: 'posting_date', operator: 'between', value: ['2026-01-01', '2026-01-31'] },
            { fieldname: 'status', operator: '=', value: 'Open' },
            { fieldname: 'due_date', operator: 'is', value: 'set' },
        ];

        await controller.setFilters(filters);

        const lastCallArgs = getListMock.mock.calls.at(-1)?.[0] as GetListArgs;
        expect(lastCallArgs.doctype).toBe('Sales Invoice');
        expect(lastCallArgs.start).toBe(0);
        expect(lastCallArgs.pageLength).toBe(20);
        expect(lastCallArgs.filters).toEqual([
            ['posting_date', 'between', ['2026-01-01', '2026-01-31']],
            ['status', '=', 'Open'],
            ['due_date', 'is', 'set'],
        ]);

        expect(controller.getState().page).toBe(1);
        expect(controller.getState().filters).toEqual(filters);
        expect(controller.getFilters()).toEqual(filters);
        // Defensive copy check
        expect(controller.getFilters()).not.toBe(filters);
    });

    it('goToPage, refresh, and setPageSize preserve active filters, sort order, and fields', async () => {
        const controller = createListController('Sales Invoice');
        const activeFilters: ListFilter[] = [
            { fieldname: 'posting_date', operator: 'between', value: ['2026-01-01', '2026-01-31'] },
            { fieldname: 'status', operator: '=', value: 'Open' },
        ];

        await controller.load({
            page: 1,
            pageSize: 10,
            orderBy: 'posting_date',
            orderDir: 'asc',
            fields: ['name', 'posting_date', 'status'],
            filters: activeFilters,
        });

        await controller.goToPage(2);
        const page2Args = getListMock.mock.calls.at(-1)?.[0] as GetListArgs;
        expect(page2Args.start).toBe(10);
        expect(page2Args.pageLength).toBe(10);
        expect(page2Args.orderBy).toBe('posting_date asc');
        expect(page2Args.fields).toEqual(['name', 'posting_date', 'status']);
        expect(page2Args.filters).toEqual([
            ['posting_date', 'between', ['2026-01-01', '2026-01-31']],
            ['status', '=', 'Open'],
        ]);

        await controller.refresh();
        const refreshArgs = getListMock.mock.calls.at(-1)?.[0] as GetListArgs;
        expect(refreshArgs.start).toBe(10);
        expect(refreshArgs.orderBy).toBe('posting_date asc');
        expect(refreshArgs.filters).toEqual([
            ['posting_date', 'between', ['2026-01-01', '2026-01-31']],
            ['status', '=', 'Open'],
        ]);

        await controller.setPageSize(25);
        const pageSizeArgs = getListMock.mock.calls.at(-1)?.[0] as GetListArgs;
        expect(pageSizeArgs.start).toBe(0);
        expect(pageSizeArgs.pageLength).toBe(25);
        expect(pageSizeArgs.orderBy).toBe('posting_date asc');
        expect(pageSizeArgs.filters).toEqual([
            ['posting_date', 'between', ['2026-01-01', '2026-01-31']],
            ['status', '=', 'Open'],
        ]);
    });

    it('clearFilters resets filters to [] and reloads page 1 without filters param', async () => {
        const controller = createListController('Sales Invoice');
        await controller.setFilters([{ fieldname: 'status', operator: '=', value: 'Open' }]);
        await controller.goToPage(3);
        expect(controller.getState().page).toBe(3);

        await controller.clearFilters();

        const lastArgs = getListMock.mock.calls.at(-1)?.[0] as GetListArgs;
        expect(lastArgs.start).toBe(0);
        expect(lastArgs.filters).toBeUndefined();
        expect(controller.getState().page).toBe(1);
        expect(controller.getState().filters).toEqual([]);
        expect(controller.getFilters()).toEqual([]);
    });

    it('omits filters on initial load when none are set and preserves filters across delete()', async () => {
        const controller = createListController('Sales Invoice');
        await controller.load();

        const initialArgs = getListMock.mock.calls[0]?.[0] as GetListArgs;
        expect(initialArgs.filters).toBeUndefined();

        await controller.setFilters([{ fieldname: 'status', operator: '=', value: 'Open' }]);
        await controller.delete('SINV-001');

        expect(deleteDocMock).toHaveBeenCalledWith('Sales Invoice', 'SINV-001');
        const postDeleteArgs = getListMock.mock.calls.at(-1)?.[0] as GetListArgs;
        expect(postDeleteArgs.filters).toEqual([['status', '=', 'Open']]);
    });
});
