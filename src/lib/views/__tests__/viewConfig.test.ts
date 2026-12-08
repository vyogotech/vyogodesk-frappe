import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
    getKanbanCandidateFields,
    resolveKanbanConfig,
    getCalendarDateFields,
    resolveCalendarConfig,
    getFilterableFields,
    getPrimaryDateFilterField,
    fetchSavedKanbanBoards,
    fetchKanbanBoardDetails,
    fetchSavedCalendarViews,
    type SavedKanbanBoard,
    type SavedCalendarView,
} from '../viewConfig';
import type { DocField, DocTypeMeta, Document } from '../../../core/types';
import type { FrappeClient } from '../../api/client';

const callMock = vi.fn<FrappeClient['call']>();
const getDocMock = vi.fn<FrappeClient['getDoc']>();
const getListMock = vi.fn<FrappeClient['getList']>();

vi.mock('../../api/client', () => ({
    getFrappeClient: () => ({
        call: callMock,
        getDoc: getDocMock,
        getList: getListMock,
    }),
}));

function makeMeta(
    fields: DocField[],
    overrides: Partial<Omit<DocTypeMeta, 'fields'>> = {}
): DocTypeMeta {
    return {
        name: overrides.name ?? 'Task',
        module: overrides.module ?? 'Projects',
        fields,
        ...overrides,
    };
}

describe('Kanban config resolution', () => {
    it('prefers a saved Kanban Board, excludes archived columns, and falls back to Select options if empty', () => {
        const meta = makeMeta([
            { fieldname: 'priority', fieldtype: 'Select', label: 'Priority', options: 'Low\nHigh' },
            {
                fieldname: 'status',
                fieldtype: 'Select',
                label: 'Status',
                options: '\nOpen\nWorking\nCompleted',
            },
        ]);

        const savedBoard: SavedKanbanBoard = {
            name: 'Engineering Board',
            reference_doctype: 'Task',
            field_name: 'status',
            columns: [
                { name: 'Open', indicator: 'blue', archived: false },
                { name: 'Working', indicator: 'orange', archived: false },
                { name: 'Legacy', indicator: 'gray', archived: true },
            ],
        };

        const config = resolveKanbanConfig(meta, {
            savedBoards: [savedBoard],
            activeBoard: savedBoard,
        });

        expect(config.isSavedBoard).toBe(true);
        expect(config.boardName).toBe('Engineering Board');
        expect(config.fieldName).toBe('status');
        expect(config.fieldLabel).toBe('Status');
        expect(config.canMoveCards).toBe(true);
        expect(config.columns).toEqual([
            { name: 'Open', indicator: 'blue', archived: false },
            { name: 'Working', indicator: 'orange', archived: false },
        ]);
        expect(config.savedBoards).toEqual([savedBoard]);

        // Fallback to Select options when saved board has no active columns
        const emptyBoard: SavedKanbanBoard = {
            name: 'Empty Board',
            reference_doctype: 'Task',
            field_name: 'status',
            columns: [{ name: 'Old', archived: true }],
        };
        const fallbackConfig = resolveKanbanConfig(meta, { activeBoard: emptyBoard });
        expect(fallbackConfig.isSavedBoard).toBe(true);
        expect(fallbackConfig.columns.map((c) => c.name)).toEqual(['Open', 'Working', 'Completed']);
    });

    it('prioritizes status over other Select fields and respects preferredField', () => {
        const meta = makeMeta([
            { fieldname: 'category', fieldtype: 'Select', label: 'Category', options: 'Bug\nFeature' },
            { fieldname: 'priority', fieldtype: 'Select', label: 'Priority', options: 'Low\nMedium\nHigh' },
            { fieldname: 'empty_select', fieldtype: 'Select', label: 'Empty', options: '  \n ' },
            { fieldname: 'status', fieldtype: 'Select', label: 'Status', options: '\nOpen\nClosed\nOpen' },
            { fieldname: 'stage', fieldtype: 'Select', label: 'Stage', options: 'Lead\nWon' },
        ]);

        const candidates = getKanbanCandidateFields(meta);
        expect(candidates.map((c) => c.fieldname)).toEqual([
            'status',
            'priority',
            'stage',
            'category',
        ]);
        expect(candidates[0].options).toEqual(['Open', 'Closed']);

        const defaultConfig = resolveKanbanConfig(meta);
        expect(defaultConfig.isSavedBoard).toBe(false);
        expect(defaultConfig.fieldName).toBe('status');
        expect(defaultConfig.canMoveCards).toBe(true);
        expect(defaultConfig.columns.map((c) => c.name)).toEqual(['Open', 'Closed']);

        const preferredConfig = resolveKanbanConfig(meta, { preferredField: 'priority' });
        expect(preferredConfig.fieldName).toBe('priority');
        expect(preferredConfig.columns.map((c) => c.name)).toEqual(['Low', 'Medium', 'High']);
        expect(preferredConfig.canMoveCards).toBe(true);
    });

    it('appends docstatus for submittable DocTypes and disables card movement for docstatus', () => {
        const submittableWithNoSelect = makeMeta(
            [{ fieldname: 'customer', fieldtype: 'Link', label: 'Customer' }],
            { name: 'Journal Entry', is_submittable: true }
        );

        const config = resolveKanbanConfig(submittableWithNoSelect);
        expect(config.fieldName).toBe('docstatus');
        expect(config.fieldLabel).toBe('Document Status');
        expect(config.columns.map((c) => c.name)).toEqual(['Draft', 'Submitted', 'Cancelled']);
        expect(config.canMoveCards).toBe(false);
        expect(config.isSavedBoard).toBe(false);

        const submittableWithSelect = makeMeta(
            [{ fieldname: 'status', fieldtype: 'Select', label: 'Status', options: 'Draft\nPaid' }],
            { name: 'Sales Invoice', is_submittable: true }
        );
        const candidates = getKanbanCandidateFields(submittableWithSelect);
        expect(candidates.map((c) => c.fieldname)).toEqual(['status', 'docstatus']);

        const docstatusConfig = resolveKanbanConfig(submittableWithSelect, {
            preferredField: 'docstatus',
        });
        expect(docstatusConfig.fieldName).toBe('docstatus');
        expect(docstatusConfig.canMoveCards).toBe(false);
    });
});

describe('Calendar config resolution', () => {
    it('prefers a saved Calendar View when activeView is provided', () => {
        const meta = makeMeta(
            [
                { fieldname: 'starts_on', fieldtype: 'Datetime', label: 'Starts On' },
                { fieldname: 'ends_on', fieldtype: 'Datetime', label: 'Ends On' },
            ],
            { name: 'Event', title_field: 'subject' }
        );

        const savedView: SavedCalendarView = {
            name: 'Team Schedule',
            reference_doctype: 'Event',
            subject_field: 'event_title',
            start_date_field: 'starts_on',
            end_date_field: 'ends_on',
            all_day: 1,
        };

        const config = resolveCalendarConfig(meta, {
            savedViews: [savedView],
            activeView: savedView,
        });

        expect(config.isSavedView).toBe(true);
        expect(config.viewName).toBe('Team Schedule');
        expect(config.startField).toBe('starts_on');
        expect(config.endField).toBe('ends_on');
        expect(config.subjectField).toBe('event_title');
        expect(config.allDay).toBe(true);
        expect(config.savedViews).toEqual([savedView]);
    });

    it('infers starts_on/ends_on (Datetime, allDay=false) and posting_date/due_date (Date, allDay=true)', () => {
        const eventMeta = makeMeta(
            [
                { fieldname: 'subject', fieldtype: 'Data', label: 'Subject' },
                { fieldname: 'starts_on', fieldtype: 'Datetime', label: 'Starts On' },
                { fieldname: 'ends_on', fieldtype: 'Datetime', label: 'Ends On' },
            ],
            { name: 'Event', title_field: 'subject' }
        );

        const eventConfig = resolveCalendarConfig(eventMeta);
        expect(eventConfig.isSavedView).toBe(false);
        expect(eventConfig.startField).toBe('starts_on');
        expect(eventConfig.endField).toBe('ends_on');
        expect(eventConfig.subjectField).toBe('subject');
        expect(eventConfig.allDay).toBe(false);

        const invoiceMeta = makeMeta(
            [
                { fieldname: 'posting_date', fieldtype: 'Date', label: 'Posting Date' },
                { fieldname: 'due_date', fieldtype: 'Date', label: 'Due Date' },
            ],
            { name: 'Sales Invoice', title_field: 'customer_name' }
        );

        const invoiceConfig = resolveCalendarConfig(invoiceMeta);
        expect(invoiceConfig.startField).toBe('posting_date');
        expect(invoiceConfig.endField).toBe('due_date');
        expect(invoiceConfig.subjectField).toBe('customer_name');
        expect(invoiceConfig.allDay).toBe(true);
    });

    it('falls back to creation (allDay=false) when no date fields exist and respects manual overrides', () => {
        const customerMeta = makeMeta(
            [{ fieldname: 'customer_name', fieldtype: 'Data', label: 'Customer Name' }],
            { name: 'Customer' }
        );

        const dateFields = getCalendarDateFields(customerMeta);
        expect(dateFields.map((f) => f.fieldname)).toEqual(['creation', 'modified']);

        const fallbackConfig = resolveCalendarConfig(customerMeta);
        expect(fallbackConfig.startField).toBe('creation');
        expect(fallbackConfig.endField).toBeUndefined();
        expect(fallbackConfig.subjectField).toBe('name');
        expect(fallbackConfig.allDay).toBe(false);

        const overrideConfig = resolveCalendarConfig(customerMeta, {
            preferredStartField: 'modified',
        });
        expect(overrideConfig.startField).toBe('modified');
        expect(overrideConfig.allDay).toBe(false);
    });
});

describe('Filterable fields and primary date filter field', () => {
    it('orders in_standard_filter first, excludes layout/table/password/hidden fields, and appends creation/modified', () => {
        const meta = makeMeta([
            { fieldname: 'sec_1', fieldtype: 'Section Break', label: 'Details' },
            { fieldname: 'col_1', fieldtype: 'Column Break' },
            { fieldname: 'items', fieldtype: 'Table', label: 'Items', in_standard_filter: true },
            { fieldname: 'secret', fieldtype: 'Password', label: 'Secret', in_standard_filter: true },
            { fieldname: 'hidden_flag', fieldtype: 'Data', label: 'Hidden', hidden: true, in_standard_filter: true },
            { fieldname: 'preview', fieldtype: 'HTML', label: 'Preview' },
            { fieldname: 'run_btn', fieldtype: 'Button', label: 'Run' },
            { fieldname: 'title', fieldtype: 'Data', label: 'Title' },
            { fieldname: 'customer', fieldtype: 'Link', label: 'Customer', in_standard_filter: true },
            { fieldname: 'status', fieldtype: 'Select', label: 'Status', options: 'Open\nClosed' },
            { fieldname: 'posting_date', fieldtype: 'Date', label: 'Posting Date', in_standard_filter: true },
        ]);

        const filterable = getFilterableFields(meta);
        const names = filterable.map((f) => f.fieldname);

        expect(names.slice(0, 2)).toEqual(['customer', 'posting_date']);
        expect(names[2]).toBe('status');
        expect(names).toContain('title');
        expect(names).toContain('creation');
        expect(names).toContain('modified');

        for (const excluded of ['sec_1', 'col_1', 'items', 'secret', 'hidden_flag', 'preview', 'run_btn']) {
            expect(names).not.toContain(excluded);
        }
    });

    it('caps filterable fields at 24 while still retaining creation and modified', () => {
        const manyFields: DocField[] = Array.from({ length: 30 }, (_, i) => ({
            fieldname: `field_${i}`,
            fieldtype: 'Data',
            label: `Field ${i}`,
        }));

        const filterable = getFilterableFields(makeMeta(manyFields));
        expect(filterable.length).toBe(24);
        expect(filterable.some((f) => f.fieldname === 'creation')).toBe(true);
        expect(filterable.some((f) => f.fieldname === 'modified')).toBe(true);
    });

    it('selects best primary date filter field with fallback to creation', () => {
        expect(
            getPrimaryDateFilterField(
                makeMeta([
                    { fieldname: 'due_date', fieldtype: 'Date', label: 'Due Date' },
                    { fieldname: 'posting_date', fieldtype: 'Date', label: 'Posting Date' },
                ])
            ).fieldname
        ).toBe('posting_date');

        expect(
            getPrimaryDateFilterField(
                makeMeta([{ fieldname: 'custom_dt', fieldtype: 'Datetime', label: 'Custom DT' }])
            ).fieldname
        ).toBe('custom_dt');

        expect(getPrimaryDateFilterField(null)).toEqual({
            fieldname: 'creation',
            label: 'Created On',
            fieldtype: 'Datetime',
        });
    });
});

describe('Async Desk view fetchers', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('fetchSavedKanbanBoards returns boards and degrades cleanly to [] on error', async () => {
        const boards: SavedKanbanBoard[] = [
            { name: 'Task Board', reference_doctype: 'Task', field_name: 'status' },
        ];
        callMock.mockResolvedValueOnce(boards);

        const result = await fetchSavedKanbanBoards('Task');
        expect(callMock).toHaveBeenCalledWith(
            'frappe.desk.doctype.kanban_board.kanban_board.get_kanban_boards',
            { doctype: 'Task' }
        );
        expect(result).toEqual(boards);

        callMock.mockRejectedValueOnce(new Error('PermissionError'));
        expect(await fetchSavedKanbanBoards('Task')).toEqual([]);
    });

    it('fetchKanbanBoardDetails parses columns/archived status and degrades cleanly to null on error', async () => {
        const boardDoc: Document = {
            name: 'Task Board',
            doctype: 'Kanban Board',
            reference_doctype: 'Task',
            field_name: 'status',
            filters: '[["Task","priority","=","High"]]',
            private: 1,
            columns: [
                { column_name: 'Open', indicator: 'Blue', status: 'Active' },
                { column_name: 'Done', indicator: 'Green', status: 'Archived' },
            ],
        };
        getDocMock.mockResolvedValueOnce({ doc: boardDoc, docinfo: {} });

        const details = await fetchKanbanBoardDetails('Task Board');
        expect(getDocMock).toHaveBeenCalledWith('Kanban Board', 'Task Board');
        expect(details).toEqual({
            name: 'Task Board',
            reference_doctype: 'Task',
            field_name: 'status',
            filters: '[["Task","priority","=","High"]]',
            private: 1,
            columns: [
                { name: 'Open', indicator: 'Blue', archived: false },
                { name: 'Done', indicator: 'Green', archived: true },
            ],
        });

        getDocMock.mockRejectedValueOnce(new Error('Not found'));
        expect(await fetchKanbanBoardDetails('Missing Board')).toBeNull();
    });

    it('fetchSavedCalendarViews fetches Calendar View rows and degrades cleanly to [] on error', async () => {
        const views: SavedCalendarView[] = [
            {
                name: 'Project Milestones',
                reference_doctype: 'Task',
                subject_field: 'subject',
                start_date_field: 'exp_start_date',
                end_date_field: 'exp_end_date',
                all_day: 1,
            },
        ];
        getListMock.mockResolvedValueOnce({
            rows: views,
            keys: ['name', 'reference_doctype', 'subject_field', 'start_date_field', 'end_date_field', 'all_day'],
            totalCount: 1,
            hasMore: false,
        });

        const result = await fetchSavedCalendarViews('Task');
        expect(getListMock).toHaveBeenCalledWith({
            doctype: 'Calendar View',
            fields: [
                'name',
                'reference_doctype',
                'subject_field',
                'start_date_field',
                'end_date_field',
                'all_day',
            ],
            filters: [['reference_doctype', '=', 'Task']],
            pageLength: 50,
        });
        expect(result).toEqual(views);

        getListMock.mockRejectedValueOnce(new Error('Forbidden'));
        expect(await fetchSavedCalendarViews('Task')).toEqual([]);
    });
});
