// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import {
  TableField,
  getGridColumnWidth,
  resolveChildTableColumns,
} from '../TableField';
import { registerDefaultFieldRenderers } from '../FieldRenderers';
import { createFormStore, FormStoreProvider } from '../../../store/formStore';
import type { DocField, DocTypeMeta } from '../../../core/types';

const { getMetaMock } = vi.hoisted(() => ({
  getMetaMock: vi.fn(),
}));

vi.mock('../../../lib/api/client', () => ({
  getFrappeClient: () => ({
    getMeta: getMetaMock,
    searchLink: vi.fn().mockResolvedValue([]),
  }),
}));

const SALES_INVOICE_ITEM_FIELDS: DocField[] = [
  { fieldname: 'item_code', label: 'Item', fieldtype: 'Link', options: 'Item', in_list_view: true, columns: 4 },
  { fieldname: 'item_name', label: 'Item Name', fieldtype: 'Data', in_list_view: false },
  { fieldname: 'qty', label: 'Quantity', fieldtype: 'Float', in_list_view: true, columns: 2 },
  { fieldname: 'rate', label: 'Rate', fieldtype: 'Currency', in_list_view: true, columns: 2 },
  { fieldname: 'amount', label: 'Amount', fieldtype: 'Currency', in_list_view: true, columns: 2 },
  { fieldname: 'warehouse', label: 'Warehouse', fieldtype: 'Link', options: 'Warehouse', in_list_view: true },
  { fieldname: 'hidden_col', label: 'Hidden', fieldtype: 'Data', in_list_view: true, hidden: true },
  { fieldname: 'sec_1', label: 'Section', fieldtype: 'Section Break', in_list_view: true },
];

describe('TableField Desk Grid column resolution (matches frappe/form/grid.js)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    registerDefaultFieldRenderers();
  });

  it('selects visible in_list_view fields, excludes hidden/layout fields, and applies Desk column widths', () => {
    const { columns } = resolveChildTableColumns(SALES_INVOICE_ITEM_FIELDS);
    expect(columns.map((c) => c.field.fieldname)).toEqual([
      'item_code',
      'qty',
      'rate',
      'amount',
      'warehouse',
    ]);
    // Matches LEGACY_COLSIZE_TO_PX (4->200, 2->100) and default (140)
    expect(columns.map((c) => c.widthPx)).toEqual([200, 100, 100, 100, 140]);
    expect(getGridColumnWidth({ fieldname: 'flag', fieldtype: 'Check' })).toBe(60);
  });

  it('honors Frappe Desk user_settings.GridView[childDocType] order and explicit column widths', () => {
    const { columns } = resolveChildTableColumns(SALES_INVOICE_ITEM_FIELDS, [
      { fieldname: 'item_name', columns: 5 },
      { fieldname: 'qty', width: 120 },
    ]);
    expect(columns.map((c) => c.field.fieldname)).toEqual(['item_name', 'qty']);
    expect(columns.map((c) => c.widthPx)).toEqual([250, 120]);
  });

  it('reuses parent FormStore childMetas + GridView settings without extra getMeta calls and never shows parent fields', async () => {
    const store = createFormStore({ name: 'SINV-1', doctype: 'Sales Invoice', items: [] });
    const childMeta: DocTypeMeta = {
      name: 'Sales Invoice Item',
      module: 'Accounts',
      fields: SALES_INVOICE_ITEM_FIELDS,
    };
    store.getState().setMetaBundle(
      { 'Sales Invoice Item': childMeta },
      {
        GridView: {
          'Sales Invoice Item': [
            { fieldname: 'item_code', columns: 4 },
            { fieldname: 'qty', columns: 2 },
            { fieldname: 'amount', columns: 2 },
          ],
        },
      }
    );

    const tableField: DocField = {
      fieldname: 'items',
      label: 'Items',
      fieldtype: 'Table',
      options: 'Sales Invoice Item',
      reqd: true,
    };

    render(
      <MemoryRouter>
        <FormStoreProvider value={store}>
          <TableField
            field={tableField}
            value={[{ idx: 1, item_code: 'ITEM-001', qty: 2, amount: 200 }]}
            onChange={vi.fn()}
            doc={{ name: 'SINV-1', doctype: 'Sales Invoice' }}
          />
        </FormStoreProvider>
      </MemoryRouter>
    );

    expect(await screen.findByText('Item')).toBeInTheDocument();
    expect(screen.getByText('Quantity')).toBeInTheDocument();
    expect(screen.getByText('Amount')).toBeInTheDocument();
    // Custom GridView omitted Warehouse & Rate
    expect(screen.queryByText('Warehouse')).not.toBeInTheDocument();
    // Never leaks parent Sales Invoice fields!
    expect(screen.queryByText('Posting Date')).not.toBeInTheDocument();
    expect(getMetaMock).not.toHaveBeenCalled();
  });
});
