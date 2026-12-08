// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import type { DocField, DocTypeMeta, Document } from '../../../core/types';
import { LinkField, __resetLinkCanCreateCache } from '../LinkField';
import {
  buildInitialNamePrefill,
  resolveQuickEntryFields,
  supportsQuickEntry,
} from '../../forms/QuickEntryDialog';
import { registerDefaultFieldRenderers } from '../FieldRenderers';
import { Sheet, SheetContent, SheetTitle } from '../../../components/ui/sheet';
import { Dialog, DialogContent, DialogTitle } from '../../../components/ui/dialog';

const { mockSearchLink, mockGetMeta, mockSaveDoc, mockCall } = vi.hoisted(() => ({
  mockSearchLink: vi.fn(),
  mockGetMeta: vi.fn(),
  mockSaveDoc: vi.fn(),
  mockCall: vi.fn(),
}));

vi.mock('../../../lib/api/client', () => ({
  getFrappeClient: () => ({
    searchLink: mockSearchLink,
    getMeta: mockGetMeta,
    saveDoc: mockSaveDoc,
    call: mockCall,
  }),
}));

vi.mock('../../../hooks/use-toast', () => ({
  useToast: () => ({ toast: vi.fn() }),
  toast: vi.fn(),
}));

vi.mock('../../../lib/scripts', () => ({
  loadAndRunClientScripts: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../../lib/realtime/useDocRealtime', () => ({
  useDocRealtime: vi.fn(),
}));

describe('QuickEntryDialog helpers', () => {
  it('resolves quick-entry fields matching Frappe Desk rules including prompt autoname', () => {
    const meta: DocTypeMeta = {
      name: 'Tag',
      module: 'Core',
      quick_entry: 1,
      autoname: 'prompt',
      fields: [
        { fieldname: 'title', label: 'Title', fieldtype: 'Data', reqd: true },
        { fieldname: 'notes', label: 'Notes', fieldtype: 'Small Text', allow_in_quick_entry: 1 },
        { fieldname: 'computed', label: 'Computed', fieldtype: 'Data', reqd: true, is_virtual: 1 },
        { fieldname: 'ro', label: 'RO', fieldtype: 'Data', reqd: true, read_only: true },
        { fieldname: 'optional', label: 'Optional', fieldtype: 'Data' },
      ],
    };

    const qeFields = resolveQuickEntryFields(meta);
    expect(qeFields.map((f) => f.fieldname)).toEqual(['__newname', 'title', 'notes']);
    expect(supportsQuickEntry(meta, qeFields)).toBe(true);
  });

  it('disables quick entry when meta.quick_entry is 0 or when a mandatory Table field exists', () => {
    const companyMeta: DocTypeMeta = {
      name: 'Company',
      module: 'Setup',
      quick_entry: 0,
      autoname: 'field:company_name',
      fields: [{ fieldname: 'company_name', label: 'Company', fieldtype: 'Data', reqd: true }],
    };
    expect(supportsQuickEntry(companyMeta, resolveQuickEntryFields(companyMeta))).toBe(false);

    const tableMeta: DocTypeMeta = {
      name: 'Sales Order',
      module: 'Selling',
      quick_entry: 1,
      fields: [{ fieldname: 'items', label: 'Items', fieldtype: 'Table', reqd: true, options: 'Sales Order Item' }],
    };
    expect(supportsQuickEntry(tableMeta, resolveQuickEntryFields(tableMeta))).toBe(false);
  });

  it('builds initial name prefill from autoname (prompt / field:), title_field, or first required Data field', () => {
    const companyMeta: DocTypeMeta = {
      name: 'Company',
      module: 'Setup',
      autoname: 'field:company_name',
      fields: [{ fieldname: 'company_name', label: 'Company', fieldtype: 'Data', reqd: true }],
    };
    expect(buildInitialNamePrefill(companyMeta, 'Acme Pty Ltd')).toEqual({
      company_name: 'Acme Pty Ltd',
    });

    const customerMeta: DocTypeMeta = {
      name: 'Customer',
      module: 'Selling',
      autoname: 'naming_series:',
      title_field: 'customer_name',
      fields: [{ fieldname: 'customer_name', label: 'Customer Name', fieldtype: 'Data', reqd: true }],
    };
    expect(buildInitialNamePrefill(customerMeta, 'Globex')).toEqual({
      customer_name: 'Globex',
    });

    const promptMeta: DocTypeMeta = {
      name: 'Role',
      module: 'Core',
      autoname: 'prompt',
      fields: [],
    };
    expect(buildInitialNamePrefill(promptMeta, 'Auditor')).toEqual({
      __newname: 'Auditor',
    });
  });
});

describe('LinkField Create New & Quick Entry flow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    __resetLinkCanCreateCache();
    registerDefaultFieldRenderers();
  });

  it('shows "Create a new <DocType>" even when search returns empty, opens Quick Entry prefilled, and selects the created record', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    const customerMeta: DocTypeMeta = {
      name: 'Customer',
      module: 'Selling',
      quick_entry: 1,
      autoname: 'naming_series:',
      title_field: 'customer_name',
      fields: [
        { fieldname: 'customer_name', label: 'Customer Name', fieldtype: 'Data', reqd: true },
        {
          fieldname: 'customer_type',
          label: 'Customer Type',
          fieldtype: 'Select',
          options: 'Company\nIndividual',
          default: 'Company',
          reqd: true,
        },
      ],
    };

    mockSearchLink.mockResolvedValue([]);
    mockGetMeta.mockResolvedValue({
      meta: customerMeta,
      childMetas: {},
      docperms: [{ permlevel: 0, read: 1, write: 1, create: 1 }],
    });
    mockSaveDoc.mockImplementation(async (doc: Document) => ({
      doc: { ...doc, name: 'CUST-0001' },
      docinfo: {},
      messages: [],
    }));

    const field: DocField = {
      fieldname: 'customer',
      label: 'Customer',
      fieldtype: 'Link',
      options: 'Customer',
    };

    render(
      <MemoryRouter>
        <LinkField
          field={field}
          value=""
          onChange={onChange}
          doc={{ name: 'SO-001', doctype: 'Sales Order' }}
        />
      </MemoryRouter>
    );

    await user.click(screen.getByRole('combobox', { name: 'Customer' }));

    expect(await screen.findByText('No results found.')).toBeInTheDocument();
    const searchInput = screen.getByPlaceholderText('Search Customer...');
    await user.type(searchInput, 'Acme Labs');

    const createOption = await screen.findByText(/Create a new Customer/i);
    await user.click(createOption);

    // Quick Entry dialog opens with Customer Name pre-filled from search input
    expect(await screen.findByText('New Customer')).toBeInTheDocument();
    const nameInput = await screen.findByPlaceholderText('Enter customer name');
    await waitFor(() => {
      expect(nameInput).toHaveValue('Acme Labs');
    });

    await user.click(screen.getByRole('button', { name: 'Create Customer' }));

    await waitFor(() => {
      expect(mockSaveDoc).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith('CUST-0001');
    });
  });

  it('hides "Create a new" when field.only_select is set or user lacks create permission', async () => {
    const user = userEvent.setup();
    mockSearchLink.mockResolvedValue([]);
    mockGetMeta.mockResolvedValue({
      meta: { name: 'Role', module: 'Core', fields: [] },
      childMetas: {},
      docperms: [{ permlevel: 0, read: 1, write: 0, create: 0 }],
    });

    const onlySelectField: DocField = {
      fieldname: 'company',
      label: 'Company',
      fieldtype: 'Link',
      options: 'Company',
      only_select: 1,
    };

    const first = render(
      <MemoryRouter>
        <LinkField field={onlySelectField} value="" onChange={vi.fn()} />
      </MemoryRouter>
    );

    await user.click(screen.getByRole('combobox', { name: 'Company' }));
    expect(await screen.findByText('No results found.')).toBeInTheDocument();
    expect(screen.queryByText(/Create a new Company/i)).toBeNull();
    first.unmount();

    const readOnlyPermField: DocField = {
      fieldname: 'role',
      label: 'Role',
      fieldtype: 'Link',
      options: 'Role',
    };

    render(
      <MemoryRouter>
        <LinkField field={readOnlyPermField} value="" onChange={vi.fn()} />
      </MemoryRouter>
    );

    await user.click(screen.getByRole('combobox', { name: 'Role' }));
    await waitFor(() => {
      expect(mockGetMeta).toHaveBeenCalledWith('Role');
      expect(screen.queryByText(/Create a new Role/i)).toBeNull();
    });
  });

  it('hides "Create a new" when target DocType sets in_create: 1', async () => {
    const user = userEvent.setup();
    mockSearchLink.mockResolvedValue([]);
    mockGetMeta.mockResolvedValue({
      meta: { name: 'Bulk Transaction Log', module: 'Bulk Transaction', is_virtual: 1, in_create: 1, fields: [] },
      childMetas: {},
      docperms: [{ permlevel: 0, read: 1, write: 0, create: 1 }],
    });

    const logField: DocField = {
      fieldname: 'log',
      label: 'Bulk Transaction Log',
      fieldtype: 'Link',
      options: 'Bulk Transaction Log',
    };

    render(
      <MemoryRouter>
        <LinkField field={logField} value="" onChange={vi.fn()} />
      </MemoryRouter>
    );

    await user.click(screen.getByRole('combobox', { name: 'Bulk Transaction Log' }));
    await waitFor(() => {
      expect(mockGetMeta).toHaveBeenCalledWith('Bulk Transaction Log');
      expect(screen.queryByText(/Create a new Bulk Transaction Log/i)).toBeNull();
    });
  });

  it('renders Clear and Open Link buttons when a value is selected', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const field: DocField = {
      fieldname: 'company',
      label: 'Company',
      fieldtype: 'Link',
      options: 'Company',
    };

    render(
      <MemoryRouter>
        <LinkField field={field} value="Acme Corp" onChange={onChange} />
      </MemoryRouter>
    );

    const openLink = screen.getByRole('link', { name: 'Open Company Acme Corp' });
    expect(openLink).toHaveAttribute('href', '/doctype/Company/Acme%20Corp');

    await user.click(screen.getByRole('button', { name: 'Clear Company' }));
    expect(onChange).toHaveBeenCalledWith('');
  });

  it('allows focusing and typing into the search input when rendered inside a modal Sheet', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const onSheetOpenChange = vi.fn();

    mockSearchLink.mockImplementation(async ({ txt }: { txt?: string }) => {
      const all = [
        { value: 'Afghanistan' },
        { value: 'Australia' },
        { value: 'India' },
      ];
      const q = (txt ?? '').toLowerCase();
      return all.filter((item) => item.value.toLowerCase().includes(q));
    });
    mockGetMeta.mockResolvedValue({
      meta: { name: 'Country', module: 'Geo', fields: [] },
      childMetas: {},
      docperms: [{ permlevel: 0, read: 1, write: 1, create: 1 }],
    });

    const countryField: DocField = {
      fieldname: 'country',
      label: 'Country',
      fieldtype: 'Link',
      options: 'Country',
    };

    render(
      <MemoryRouter>
        <Sheet open onOpenChange={onSheetOpenChange}>
          <SheetContent>
            <SheetTitle>New Company</SheetTitle>
            <LinkField field={countryField} value="" onChange={onChange} />
          </SheetContent>
        </Sheet>
      </MemoryRouter>
    );

    await user.click(screen.getByRole('combobox', { name: 'Country' }));

    const searchInput = await screen.findByPlaceholderText('Search Country...');
    // FocusScope automatically focuses the search input on open without Dialog stealing it back
    await waitFor(() => {
      expect(searchInput).toHaveFocus();
    });

    await user.click(searchInput);
    expect(searchInput).toHaveFocus();

    await user.type(searchInput, 'India');
    expect(searchInput).toHaveValue('India');

    await waitFor(() => {
      expect(mockSearchLink).toHaveBeenCalledWith(
        expect.objectContaining({ doctype: 'Country', txt: 'India' })
      );
    });

    const indiaOption = await screen.findByRole('option', { name: 'India' });
    await user.click(indiaOption);

    expect(onChange).toHaveBeenCalledWith('India');
    expect(onSheetOpenChange).not.toHaveBeenCalledWith(false);
  });

  it('allows focusing and typing into the search input inside a modal Dialog and Escape only closes the popover', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const onDialogOpenChange = vi.fn();

    mockSearchLink.mockResolvedValue([{ value: 'Australia' }, { value: 'Austria' }]);
    mockGetMeta.mockResolvedValue({
      meta: { name: 'Country', module: 'Geo', fields: [] },
      childMetas: {},
      docperms: [{ permlevel: 0, read: 1, write: 1, create: 1 }],
    });

    const countryField: DocField = {
      fieldname: 'country',
      label: 'Country',
      fieldtype: 'Link',
      options: 'Country',
    };

    render(
      <MemoryRouter>
        <Dialog open onOpenChange={onDialogOpenChange}>
          <DialogContent>
            <DialogTitle>Quick Entry</DialogTitle>
            <LinkField field={countryField} value="" onChange={onChange} />
          </DialogContent>
        </Dialog>
      </MemoryRouter>
    );

    await user.click(screen.getByRole('combobox', { name: 'Country' }));

    const searchInput = await screen.findByPlaceholderText('Search Country...');
    await user.click(searchInput);
    expect(searchInput).toHaveFocus();

    await user.type(searchInput, 'Aus');
    expect(searchInput).toHaveValue('Aus');

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByPlaceholderText('Search Country...')).toBeNull();
    });
    expect(onDialogOpenChange).not.toHaveBeenCalledWith(false);
  });
});
