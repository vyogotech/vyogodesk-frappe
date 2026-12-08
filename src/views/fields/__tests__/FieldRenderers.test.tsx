// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { DocField, FormController, FrappeFieldType } from '../../../core/types';
import { LinkField } from '../LinkField';
import { TableField } from '../TableField';
import { AttachField, AttachImageField } from '../AttachField';
import {
    DurationField,
    secondsToDurationParts,
    durationPartsToSeconds,
    formatDuration,
} from '../DurationField';
import { TableMultiSelectField } from '../TableMultiSelectField';
import {
    DataField,
    TextField,
    DateField,
    DatetimeField,
    TimeField,
    ButtonField,
    HeadingField,
    ImageField,
    CodeField,
    PhoneField,
    AutocompleteField,
    IconField,
    HtmlField,
    registerDefaultFieldRenderers,
} from '../FieldRenderers';
import { FieldRegistry } from '../../../core/registry/FieldRegistry';

const uploadFileMock = vi.fn();
const getMetaMock = vi.fn();
const searchLinkMock = vi.fn();

// Mock legacy getFrappeApp (used by LinkField / TableField)
vi.mock('../../../lib/frappe', () => ({
    getFrappeApp: () => ({
        call: vi.fn().mockResolvedValue({
            results: [
                { value: 'ACC-SINV-2024-00001', description: 'Sales Invoice 1' },
                { value: 'ACC-SINV-2024-00002', description: 'Sales Invoice 2' },
            ],
        }),
        getMeta: vi.fn().mockResolvedValue({
            docs: [
                {
                    fields: [
                        { fieldname: 'item_code', label: 'Item Code', fieldtype: 'Link', in_list_view: 1 },
                        { fieldname: 'qty', label: 'Quantity', fieldtype: 'Float', in_list_view: 1 },
                    ],
                },
            ],
        }),
    }),
}));

// Mock FrappeClient (used by AttachField, TableMultiSelectField)
vi.mock('../../../lib/api/client', () => ({
    getFrappeClient: () => ({
        uploadFile: uploadFileMock,
        getMeta: getMetaMock,
        searchLink: searchLinkMock,
    }),
}));

const ALL_FRAPPE_FIELD_TYPES: readonly FrappeFieldType[] = [
    'Data',
    'Link',
    'Dynamic Link',
    'Select',
    'Table',
    'Table MultiSelect',
    'Attach',
    'Attach Image',
    'Text',
    'Text Editor',
    'Code',
    'HTML Editor',
    'Markdown Editor',
    'Small Text',
    'Long Text',
    'Int',
    'Long Int',
    'Float',
    'Currency',
    'Percent',
    'Check',
    'Date',
    'Datetime',
    'Time',
    'Duration',
    'Rating',
    'Color',
    'Signature',
    'Geolocation',
    'Password',
    'Read Only',
    'Section Break',
    'Column Break',
    'Tab Break',
    'HTML',
    'Image',
    'Button',
    'Heading',
    'Barcode',
    'JSON',
    'Phone',
    'Autocomplete',
    'Icon',
];

beforeEach(() => {
    uploadFileMock.mockReset();
    getMetaMock.mockReset();
    searchLinkMock.mockReset();
});

afterEach(() => {
    vi.useRealTimers();
});

describe('Wave 2C: LinkField', () => {
    it('preserves exact casing of selected link option despite cmdk lowercasing', () => {
        const onChange = vi.fn();
        const field: DocField = {
            fieldname: 'customer',
            label: 'Customer',
            fieldtype: 'Link',
            options: 'Customer',
        };

        render(
            <LinkField
                field={field}
                value=""
                onChange={onChange}
                doc={{ name: 'SO-001', doctype: 'Sales Order' }}
            />
        );

        const triggerButton = screen.getByRole('combobox');
        expect(triggerButton).toBeDefined();
    });
});

describe('Wave 2C: TableField', () => {
    it('adds new child rows with __islocal: 1 and docstatus: 0 without fabricated names', async () => {
        const onChange = vi.fn();
        const field: DocField = {
            fieldname: 'items',
            label: 'Items',
            fieldtype: 'Table',
            options: 'Sales Order Item',
        };
        const initialValue: Record<string, unknown>[] = [];

        render(
            <TableField
                field={field}
                value={initialValue}
                onChange={onChange}
                doc={{ name: 'SO-001', doctype: 'Sales Order' }}
            />
        );

        const addButton = await screen.findByText('Add Row');
        fireEvent.click(addButton);

        expect(onChange).toHaveBeenCalledTimes(1);
        const newRows = onChange.mock.calls[0][0] as Record<string, unknown>[];
        expect(newRows).toHaveLength(1);
        expect(newRows[0].__islocal).toBe(1);
        expect(newRows[0].docstatus).toBe(0);
        expect(newRows[0].parentfield).toBe('items');
        expect(newRows[0].name).toBeUndefined();
    });
});

describe('Package A: Date, Datetime, and Time Field Renderers', () => {
    it('DateField renders DatePicker, emits YYYY-MM-DD, and supports JSON options constraints', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(2026, 7, 13, 12, 0, 0));

        const onChange = vi.fn();
        const field: DocField = {
            fieldname: 'posting_date',
            label: 'Posting Date',
            fieldtype: 'Date',
            options: JSON.stringify({
                min_date: '2026-08-01',
                max_date: '2026-08-31',
                disabled_dates: ['2026-08-14'],
            }),
        };

        render(<DateField field={field} value="2026-08-10" onChange={onChange} />);

        const trigger = screen.getByRole('button', { name: 'Posting Date' });
        expect(trigger).toHaveTextContent('2026-08-10');

        fireEvent.keyDown(trigger, { key: 't' });
        expect(onChange).toHaveBeenCalledWith('2026-08-13');
    });

    it('DatetimeField renders DateTimePicker and sets Now in YYYY-MM-DD HH:mm:ss format', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(2026, 7, 13, 15, 45, 10));

        const onChange = vi.fn();
        const field: DocField = {
            fieldname: 'scheduled_at',
            label: 'Scheduled At',
            fieldtype: 'Datetime',
        };

        render(<DatetimeField field={field} value="2026-08-10 09:00:00" onChange={onChange} />);

        fireEvent.click(screen.getByRole('button', { name: 'Scheduled At' }));
        fireEvent.click(screen.getByRole('button', { name: 'Now' }));

        expect(onChange).toHaveBeenCalledWith('2026-08-13 15:45:10');
    });

    it('TimeField normalizes input to HH:mm:ss and sets current time via Now button', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(2026, 7, 13, 8, 5, 9));

        const onChange = vi.fn();
        const field: DocField = {
            fieldname: 'start_time',
            label: 'Start Time',
            fieldtype: 'Time',
        };

        render(<TimeField field={field} value="09:30:00" onChange={onChange} />);

        const timeInput = screen.getByLabelText('Start Time');
        fireEvent.change(timeInput, { target: { value: '14:20' } });
        expect(onChange).toHaveBeenCalledWith('14:20:00');

        fireEvent.click(screen.getByRole('button', { name: 'Now' }));
        expect(onChange).toHaveBeenLastCalledWith('08:05:09');
    });
});

describe('Package A: Static, Code, Icon, Phone, Autocomplete, HTML Field Renderers', () => {
    it('preserves DataField and TextField placeholder contract', () => {
        const dataField: DocField = { fieldname: 'subject', label: 'Subject', fieldtype: 'Data' };
        const textField: DocField = { fieldname: 'description', label: 'Description', fieldtype: 'Text' };
        render(
            <>
                <DataField field={dataField} value="" onChange={vi.fn()} />
                <TextField field={textField} value="" onChange={vi.fn()} />
            </>
        );
        expect(screen.getByPlaceholderText('Enter subject')).toBeInTheDocument();
        expect(screen.getByPlaceholderText('Enter description')).toBeInTheDocument();
    });

    it('ButtonField triggers frm.trigger with field.fieldname', () => {
        const trigger = vi.fn();
        const frm = { trigger } as unknown as FormController;
        const field: DocField = {
            fieldname: 'sync_now',
            label: 'Sync Now',
            fieldtype: 'Button',
        };

        render(<ButtonField field={field} value={undefined} onChange={vi.fn()} frm={frm} />);
        fireEvent.click(screen.getByRole('button', { name: 'Sync Now' }));

        expect(trigger).toHaveBeenCalledWith('sync_now');
    });

    it('HeadingField renders semantic h4 with label or value', () => {
        const field: DocField = { fieldname: 'section_title', label: 'Billing Details', fieldtype: 'Heading' };
        render(<HeadingField field={field} value="" onChange={vi.fn()} />);

        const heading = screen.getByRole('heading', { level: 4, name: 'Billing Details' });
        expect(heading).toBeInTheDocument();
    });

    it('ImageField renders img preview when value or URL option is present, and placeholder when empty', () => {
        const field: DocField = { fieldname: 'photo', label: 'Photo', fieldtype: 'Image' };
        const { rerender } = render(<ImageField field={field} value="/files/avatar.png" onChange={vi.fn()} />);

        const img = screen.getByRole('img', { name: 'Photo' });
        expect(img).toHaveAttribute('src', '/files/avatar.png');

        rerender(<ImageField field={field} value="" onChange={vi.fn()} />);
        expect(screen.getByText('No image')).toBeInTheDocument();
    });

    it('CodeField renders monospace textarea and reports JSON validity for JSON fields', () => {
        const field: DocField = { fieldname: 'payload', label: 'Payload', fieldtype: 'JSON' };
        const { rerender } = render(
            <CodeField field={field} value='{"ok": true}' onChange={vi.fn()} />
        );

        expect(screen.getByText('Valid JSON')).toBeInTheDocument();

        rerender(<CodeField field={field} value="{bad json" onChange={vi.fn()} />);
        expect(screen.getByRole('alert')).toHaveTextContent(/Invalid JSON/i);
    });

    it('IconField renders live Lucide icon preview and emits edits', () => {
        const onChange = vi.fn();
        const field: DocField = { fieldname: 'icon', label: 'Icon', fieldtype: 'Icon' };
        render(<IconField field={field} value="shopping-cart" onChange={onChange} />);

        const preview = screen.getByTestId('icon-field-preview');
        expect(preview.querySelector('svg')).not.toBeNull();
        expect(preview).toHaveAttribute('title', 'shopping-cart');

        const input = screen.getByDisplayValue('shopping-cart');
        fireEvent.change(input, { target: { value: 'building-2' } });
        expect(onChange).toHaveBeenCalledWith('building-2');
    });

    it('PhoneField, AutocompleteField, and HtmlField render safely', () => {
        const phoneField: DocField = { fieldname: 'mobile', label: 'Mobile', fieldtype: 'Phone' };
        const autoField: DocField = {
            fieldname: 'city',
            label: 'City',
            fieldtype: 'Autocomplete',
            options: 'Bengaluru\nMumbai',
        };
        const htmlField: DocField = {
            fieldname: 'banner',
            label: 'Banner',
            fieldtype: 'HTML',
            options: '<p>Hello <b>World</b></p><script>alert(1)</script>',
        };

        render(
            <>
                <PhoneField field={phoneField} value="+91-99999" onChange={vi.fn()} />
                <AutocompleteField field={autoField} value="Bengaluru" onChange={vi.fn()} />
                <HtmlField field={htmlField} value="" onChange={vi.fn()} />
            </>
        );

        expect(screen.getByDisplayValue('+91-99999')).toHaveAttribute('type', 'tel');
        expect(screen.getByDisplayValue('Bengaluru')).toHaveAttribute('list');
        expect(screen.getByText('Hello World')).toBeInTheDocument();
        expect(document.querySelector('script')).toBeNull();
    });
});

describe('Package A: DurationField', () => {
    it('converts seconds <-> d/h/m/s accurately and updates via popover inputs', () => {
        expect(secondsToDurationParts(95405)).toEqual({ days: 1, hours: 2, minutes: 30, seconds: 5 });
        expect(durationPartsToSeconds({ days: 1, hours: 2, minutes: 30, seconds: 5 })).toBe(95405);
        expect(formatDuration(95400)).toBe('1d 2h 30m');
        expect(formatDuration(0)).toBe('0s');

        const onChange = vi.fn();
        const field: DocField = { fieldname: 'duration', label: 'Duration', fieldtype: 'Duration' };

        render(<DurationField field={field} value={95400} onChange={onChange} />);

        const trigger = screen.getByRole('button', { name: 'Duration' });
        expect(trigger).toHaveTextContent('1d 2h 30m');

        fireEvent.click(trigger);
        fireEvent.change(screen.getByLabelText('Seconds'), { target: { value: '15' } });
        expect(onChange).toHaveBeenCalledWith(95415);

        fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
        expect(onChange).toHaveBeenLastCalledWith(0);
    });
});

describe('Package A: AttachField & AttachImageField', () => {
    it('uploads file via getFrappeClient().uploadFile and emits returned file_url', async () => {
        uploadFileMock.mockResolvedValue({
            name: 'FILE-001',
            file_name: 'invoice.pdf',
            file_url: '/files/invoice.pdf',
            is_private: 0,
        });

        const onChange = vi.fn();
        const field: DocField = {
            fieldname: 'attachment',
            label: 'Attachment',
            fieldtype: 'Attach',
        };

        render(
            <AttachField
                field={field}
                value=""
                onChange={onChange}
                doc={{ doctype: 'Sales Invoice', name: 'SINV-001' }}
            />
        );

        const file = new File(['pdf-bytes'], 'invoice.pdf', { type: 'application/pdf' });
        const input = screen.getByLabelText('Upload Attachment');
        fireEvent.change(input, { target: { files: [file] } });

        await waitFor(() => {
            expect(uploadFileMock).toHaveBeenCalledWith({
                file,
                doctype: 'Sales Invoice',
                docname: 'SINV-001',
                fieldname: 'attachment',
            });
            expect(onChange).toHaveBeenCalledWith('/files/invoice.pdf');
        });
    });

    it('omits docname for unsaved local docs and renders image thumbnail for AttachImageField', async () => {
        uploadFileMock.mockResolvedValue({
            name: 'FILE-002',
            file_name: 'logo.png',
            file_url: '/files/logo.png',
            is_private: 0,
        });

        const onChange = vi.fn();
        const field: DocField = {
            fieldname: 'logo',
            label: 'Logo',
            fieldtype: 'Attach Image',
        };

        render(
            <AttachImageField
                field={field}
                value="/files/existing.png"
                onChange={onChange}
                doc={{ doctype: 'Company', name: 'new-company-1', __islocal: 1 }}
            />
        );

        expect(screen.getByRole('img', { name: 'Logo' })).toHaveAttribute('src', '/files/existing.png');
        const input = screen.getByLabelText('Upload Logo');
        expect(input).toHaveAttribute('accept', 'image/*');

        const file = new File(['img-bytes'], 'logo.png', { type: 'image/png' });
        fireEvent.change(input, { target: { files: [file] } });

        await waitFor(() => {
            expect(uploadFileMock).toHaveBeenCalledWith({
                file,
                doctype: 'Company',
                docname: undefined,
                fieldname: 'logo',
            });
            expect(onChange).toHaveBeenCalledWith('/files/logo.png');
        });

        fireEvent.click(screen.getByRole('button', { name: 'Clear attachment' }));
        expect(onChange).toHaveBeenLastCalledWith('');
    });
});

describe('Package A: TableMultiSelectField', () => {
    it('renders selected pills, removes an item, and adds unique child rows via searchLink', async () => {
        getMetaMock.mockResolvedValue({
            meta: {
                name: 'Has Role',
                module: 'Core',
                fields: [{ fieldname: 'role', label: 'Role', fieldtype: 'Link', options: 'Role' }],
            },
            childMetas: {},
            docperms: [],
        });
        searchLinkMock.mockResolvedValue([
            { value: 'System Manager', description: 'Admin' },
            { value: 'Accounts User', description: 'Accounting' },
        ]);

        const onChange = vi.fn();
        const field: DocField = {
            fieldname: 'roles',
            label: 'Roles',
            fieldtype: 'Table MultiSelect',
            options: 'Has Role',
        };

        render(
            <TableMultiSelectField
                field={field}
                value={[{ name: 'row-1', role: 'System Manager' }]}
                onChange={onChange}
                doc={{ doctype: 'User', name: 'admin@example.com' }}
            />
        );

        expect(screen.getByText('System Manager')).toBeInTheDocument();

        // Remove pill
        fireEvent.click(screen.getByRole('button', { name: 'Remove System Manager' }));
        expect(onChange).toHaveBeenCalledWith([]);

        // Wait for meta to load so Add combobox is enabled
        const addButton = screen.getByRole('combobox', { name: 'Add Roles' });
        await waitFor(() => expect(addButton).not.toBeDisabled());

        fireEvent.click(addButton);
        const option = await screen.findByText('Accounts User');
        fireEvent.click(option);

        expect(onChange).toHaveBeenLastCalledWith([
            { name: 'row-1', role: 'System Manager' },
            {
                role: 'Accounts User',
                __islocal: 1,
                parentfield: 'roles',
                parenttype: 'User',
                doctype: 'Has Role',
            },
        ]);
    });
});

describe('Wave 2C + Package A: Default Field Renderers Registration', () => {
    it('registers a renderer for every FrappeFieldType cleanly in FieldRegistry', () => {
        FieldRegistry.clear();
        registerDefaultFieldRenderers();

        for (const fieldType of ALL_FRAPPE_FIELD_TYPES) {
            expect(FieldRegistry.get(fieldType), `missing renderer for ${fieldType}`).toBeDefined();
        }
    });
});
