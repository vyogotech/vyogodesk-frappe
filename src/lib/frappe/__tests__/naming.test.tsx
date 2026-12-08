// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import {
  buildInitialNamePrefill,
  createPromptNameField,
  generateLocalDocName,
  getAutonameField,
  prepareDocForSave,
  requiresPromptName,
  validateDocumentName,
} from '../naming';
import { createFormController, createNewDocument } from '../../../controllers/FormController';
import { createFormStore } from '../../../store/formStore';
import SmartForm from '../../../views/forms/SmartForm';
import { registerDefaultFieldRenderers } from '../../../views/fields/FieldRenderers';
import type { DocTypeMeta, Document } from '../../../core/types';
import type { FrappeClient } from '../../api/client';

const { mockGetMeta, mockSaveDoc } = vi.hoisted(() => ({
  mockGetMeta: vi.fn(),
  mockSaveDoc: vi.fn(),
}));

vi.mock('../../api/client', () => ({
  getFrappeClient: () => ({
    getMeta: mockGetMeta,
    saveDoc: mockSaveDoc,
  }),
}));

vi.mock('../../../hooks/use-toast', () => ({
  useToast: () => ({ toast: vi.fn() }),
  toast: vi.fn(),
}));

vi.mock('../../scripts', () => ({
  loadAndRunClientScripts: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../realtime/useDocRealtime', () => ({
  useDocRealtime: vi.fn(),
}));

const WAREHOUSE_TYPE_META: DocTypeMeta = {
  name: 'Warehouse Type',
  module: 'Stock',
  autoname: 'Prompt',
  quick_entry: 1,
  fields: [{ fieldname: 'description', label: 'Description', fieldtype: 'Small Text' }],
};

const COMPANY_META: DocTypeMeta = {
  name: 'Company',
  module: 'Setup',
  autoname: 'field:company_name',
  naming_rule: 'By fieldname',
  fields: [
    { fieldname: 'company_name', label: 'Company', fieldtype: 'Data', reqd: true },
    { fieldname: 'abbr', label: 'Abbr', fieldtype: 'Data', reqd: true },
  ],
};

const SALES_INVOICE_META: DocTypeMeta = {
  name: 'Sales Invoice',
  module: 'Accounts',
  autoname: 'naming_series:',
  fields: [
    {
      fieldname: 'naming_series',
      label: 'Series',
      fieldtype: 'Select',
      options: 'ACC-SINV-.YYYY.-\nACC-SINV-RET-.YYYY.-',
      reqd: true,
    },
    {
      fieldname: 'optional_select',
      label: 'Optional',
      fieldtype: 'Select',
      options: '\nOption A\nOption B',
    },
  ],
};

describe('Frappe Desk document naming helpers (lib/frappe/naming.ts)', () => {
  it('generates Desk-compatible temporary local names (`new-<slug>-<10chars>`)', () => {
    const name = generateLocalDocName('Warehouse Type');
    expect(name).toMatch(/^new-warehouse-type-[a-z0-9]{10}$/);
  });

  it('detects prompt naming (autoname Prompt/prompt/name and naming_rule Set by user)', () => {
    expect(requiresPromptName(WAREHOUSE_TYPE_META)).toBe(true);
    expect(requiresPromptName({ name: 'X', module: 'M', autoname: 'name', fields: [] })).toBe(true);
    expect(
      requiresPromptName({ name: 'X', module: 'M', naming_rule: 'Set by user', fields: [] })
    ).toBe(true);
    expect(requiresPromptName(COMPANY_META)).toBe(false);
    expect(
      requiresPromptName({ name: 'Settings', module: 'M', issingle: 1, autoname: 'Prompt', fields: [] })
    ).toBe(false);
  });

  it('extracts field:<fieldname> autoname fields and builds initial prefills', () => {
    expect(getAutonameField(COMPANY_META)).toBe('company_name');
    expect(getAutonameField(WAREHOUSE_TYPE_META)).toBeNull();

    expect(buildInitialNamePrefill(WAREHOUSE_TYPE_META, 'Cold Storage')).toEqual({
      __newname: 'Cold Storage',
    });
    expect(buildInitialNamePrefill(COMPANY_META, 'Acme Pty Ltd')).toEqual({
      company_name: 'Acme Pty Ltd',
    });
    expect(createPromptNameField(WAREHOUSE_TYPE_META)).toMatchObject({
      fieldname: '__newname',
      label: 'Warehouse Type Name',
      fieldtype: 'Data',
      reqd: true,
    });
  });

  it('validates __newname for Prompt doctypes without blocking hidden controller-named fields like Item.item_code', () => {
    const blankPromptDoc = createNewDocument('Warehouse Type', WAREHOUSE_TYPE_META);
    expect(validateDocumentName(WAREHOUSE_TYPE_META, blankPromptDoc, true)).toEqual({
      __newname: 'Warehouse Type Name is required',
    });
    expect(
      validateDocumentName(WAREHOUSE_TYPE_META, { ...blankPromptDoc, __newname: 'Bad<Name>' }, true)
    ).toEqual({
      __newname: "Name cannot contain special characters like '<', '>'",
    });
    expect(
      validateDocumentName(WAREHOUSE_TYPE_META, { ...blankPromptDoc, __newname: 'Cold Storage' }, true)
    ).toEqual({});

    // Visible field:* rejects illegal < or > characters while normal reqd validation handles blank
    const badCompany = { ...createNewDocument('Company', COMPANY_META), company_name: 'Bad<Co>' };
    expect(validateDocumentName(COMPANY_META, badCompany, true)).toEqual({
      company_name: "Name cannot contain special characters like '<', '>'",
    });

    // ERPNext Item with Stock Settings -> Item Naming By = "Naming Series":
    // autoname is still 'field:item_code' in DB meta, while item_code is hidden=1, reqd=0.
    const itemNamingSeriesMeta: DocTypeMeta = {
      name: 'Item',
      module: 'Stock',
      autoname: 'field:item_code',
      fields: [
        { fieldname: 'naming_series', label: 'Series', fieldtype: 'Select', options: 'STO-ITEM-.YYYY.-' },
        { fieldname: 'item_code', label: 'Item Code', fieldtype: 'Data', hidden: true, reqd: false },
        { fieldname: 'item_group', label: 'Item Group', fieldtype: 'Link', options: 'Item Group', reqd: true },
        { fieldname: 'stock_uom', label: 'Default Unit of Measure', fieldtype: 'Link', options: 'UOM', reqd: true },
      ],
    };
    const newItem = {
      ...createNewDocument('Item', itemNamingSeriesMeta),
      item_group: 'Products',
      stock_uom: 'Nos',
    };
    expect(validateDocumentName(itemNamingSeriesMeta, newItem, true)).toEqual({});
    const itemStore = createFormStore(newItem);
    const itemFrm = createFormController(
      itemStore,
      itemNamingSeriesMeta,
      true,
      { saveDoc: vi.fn() } as unknown as FrappeClient
    );
    expect(itemFrm.validate()).toEqual({});
  });

  it('initializes Select first option (naming_series) while keeping leading-blank Selects empty', () => {
    const inv = createNewDocument('Sales Invoice', SALES_INVOICE_META);
    expect(inv.name).toMatch(/^new-sales-invoice-[a-z0-9]{10}$/);
    expect(inv.__islocal).toBe(1);
    expect(inv.naming_series).toBe('ACC-SINV-.YYYY.-');
    expect(inv.optional_select).toBeUndefined();
  });

  it('prepares savedocs payload with trimmed __newname and __islocal: 1', () => {
    const draft = {
      ...createNewDocument('Warehouse Type', WAREHOUSE_TYPE_META),
      __newname: '  Transit  ',
    };
    const prepared = prepareDocForSave(WAREHOUSE_TYPE_META, draft, true);
    expect(prepared.__islocal).toBe(1);
    expect(prepared.__newname).toBe('Transit');
    expect(prepared.name).toMatch(/^new-warehouse-type-[a-z0-9]{10}$/);
  });

  it('blocks FormController.save() with inline error when __newname is blank on Prompt doctypes', async () => {
    const draft = createNewDocument('Warehouse Type', WAREHOUSE_TYPE_META);
    const store = createFormStore(draft);
    const saveDoc = vi.fn();
    const frm = createFormController(
      store,
      WAREHOUSE_TYPE_META,
      true,
      { saveDoc } as unknown as FrappeClient
    );

    await expect(frm.save('Save')).rejects.toThrow('Required: Warehouse Type Name');
    expect(saveDoc).not.toHaveBeenCalled();
    expect(store.getState().errors.__newname).toBe('Warehouse Type Name is required');
  });
});

describe('SmartForm Prompt naming UI integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    registerDefaultFieldRenderers();
  });

  it('renders the synthetic __newname input for Prompt doctypes and submits __newname to savedocs', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();

    mockGetMeta.mockResolvedValue({
      meta: WAREHOUSE_TYPE_META,
      childMetas: {},
      docperms: [{ permlevel: 0, read: 1, write: 1, create: 1 }],
    });
    mockSaveDoc.mockImplementation(async (doc: Document & { __newname?: string }) => ({
      doc: { ...doc, name: doc.__newname || 'Transit', __islocal: 0 },
      docinfo: {},
      messages: [],
    }));

    render(
      <MemoryRouter initialEntries={['/doctype/Warehouse%20Type/new']}>
        <Routes>
          <Route
            path="/doctype/:doctype/:name"
            element={<SmartForm onSave={onSave} />}
          />
        </Routes>
      </MemoryRouter>
    );

    const nameInput = await screen.findByPlaceholderText('Enter warehouse type name');
    await user.type(nameInput, 'Cold Storage');
    await user.click(screen.getAllByRole('button', { name: 'Create' })[0]);

    await waitFor(() => {
      expect(mockSaveDoc).toHaveBeenCalledTimes(1);
      const sentDoc = mockSaveDoc.mock.calls[0][0] as Document & {
        __newname?: string;
        __islocal?: number;
      };
      expect(sentDoc.__newname).toBe('Cold Storage');
      expect(sentDoc.__islocal).toBe(1);
      expect(sentDoc.name).toMatch(/^new-warehouse-type-[a-z0-9]{10}$/);
      expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ name: 'Cold Storage' }));
    });
  });
});
