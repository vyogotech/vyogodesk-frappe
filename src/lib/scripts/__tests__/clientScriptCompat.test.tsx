// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { createFormStore } from '../../../store/formStore';
import { FormControllerImpl } from '../../../controllers/FormController';
import { ScriptRegistry } from '../../../core/registry/ScriptRegistry';
import { FormRegistry } from '../../../core/registry/FormRegistry';
import { EventBus } from '../../../core/eventbus/EventBus';
import {
  clearListViewClientSettings,
  executeClientScript,
  getListViewClientSettings,
  invalidateClientScriptsCache,
  loadAndRunClientScripts,
  loadAndRunListClientScripts,
  resolveDeskRoute,
  setScriptRouterNavigate,
} from '../index';
import { LinkField, __resetLinkCanCreateCache } from '../../../views/fields/LinkField';
import type { DocField, DocTypeMeta, Document } from '../../../core/types';
import type { FrappeClient } from '../../api/client';

const { callMock, searchLinkMock, getMetaMock } = vi.hoisted(() => ({
  callMock: vi.fn(),
  searchLinkMock: vi.fn(),
  getMetaMock: vi.fn(),
}));

vi.mock('../../api/client', () => ({
  getFrappeClient: () => ({
    call: callMock,
    searchLink: searchLinkMock,
    getMeta: getMetaMock,
    getDoc: vi.fn(),
    getCount: vi.fn().mockResolvedValue(5),
  }),
}));

vi.mock('../../../hooks/use-toast', () => ({
  toast: vi.fn(),
  useToast: () => ({ toast: vi.fn() }),
}));

function makeController(
  doctype: string,
  doc: Document,
  fields: DocTypeMeta['fields'] = [],
  isNew = false
) {
  const meta: DocTypeMeta = { name: doctype, module: 'Test', fields };
  const store = createFormStore(doc);
  return {
    controller: new FormControllerImpl(store, meta, isNew, {} as FrappeClient),
    store,
  };
}

describe('Frappe Desk Client Script compatibility layer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    ScriptRegistry.clear();
    FormRegistry.clear();
    clearListViewClientSettings();
    invalidateClientScriptsCache();
    __resetLinkCanCreateCache();
    setScriptRouterNavigate(null);
  });

  it('supports options-object frappe.call, Desk globals (__, flt, cint, cstr, datetime), and bare fieldname triggers', async () => {
    callMock.mockResolvedValue({ credit_limit: '2500.50' });
    const navSpy = vi.fn();
    setScriptRouterNavigate(navSpy);

    const script = `
      frappe.ui.form.on('Sales Order', {
        refresh(frm) {
          if (frm.is_new()) {
            frm.set_intro(__('Draft order for {0}', [cstr(frm.doc.customer || 'TBD')]), 'blue');
          }
          frm.add_custom_button(__('View Ledger'), () => {
            frappe.set_route('query-report', 'General Ledger');
          }, __('Actions'));
        },
        customer(frm) {
          return frappe.call({
            method: 'custom.api.get_credit',
            args: { customer: frm.doc.customer },
            callback(r) {
              frm.set_value({
                credit_limit: flt(r.message.credit_limit, 2),
                due_date: frappe.datetime.add_days('2026-12-01', cint('14')),
              });
            }
          });
        }
      });
    `;

    expect(executeClientScript(script, 'CS-SO-1').ok).toBe(true);

    const { controller, store } = makeController(
      'Sales Order',
      { name: 'new-so-1', doctype: 'Sales Order', __islocal: 1 },
      [],
      true
    );

    // Run refresh twice — custom button must be deduplicated, not stacked!
    await ScriptRegistry.executeHook('Sales Order', 'refresh', controller);
    await ScriptRegistry.executeHook('Sales Order', 'refresh', controller);

    expect(store.getState().intro).toEqual({
      message: 'Draft order for TBD',
      color: 'blue',
    });
    const buttons = FormRegistry.getButtons('Sales Order');
    expect(buttons).toHaveLength(1);
    expect(buttons[0].label).toBe('View Ledger');
    expect(buttons[0].group).toBe('Actions');

    // Click custom button -> frappe.set_route navigates via router bridge
    buttons[0].onClick(controller);
    expect(navSpy).toHaveBeenCalledWith('/reports/General%20Ledger');

    // Changing `customer` triggers bare `customer(frm)` hook!
    await controller.set_value('customer' as never, 'Acme Corp' as never);

    expect(callMock).toHaveBeenCalledWith('custom.api.get_credit', { customer: 'Acme Corp' });
    expect(controller.get_value('credit_limit')).toBe(2500.5);
    expect(controller.get_value('due_date')).toBe('2026-12-15');
  });

  it('supports child-table hooks with locals[cdt][cdn] and frappe.model.set_value', async () => {
    const script = `
      frappe.ui.form.on('Sales Invoice Item', {
        qty(frm, cdt, cdn) {
          const row = locals[cdt][cdn];
          frappe.model.set_value(cdt, cdn, 'amount', flt(row.qty) * flt(row.rate));
        }
      });
    `;

    expect(executeClientScript(script, 'CS-SII-1').ok).toBe(true);

    const { controller } = makeController(
      'Sales Invoice',
      {
        name: 'SINV-001',
        doctype: 'Sales Invoice',
        items: [{ idx: 1, doctype: 'Sales Invoice Item', qty: 4, rate: 25, amount: 0 }],
      },
      [{ fieldname: 'items', fieldtype: 'Table', options: 'Sales Invoice Item' }]
    );

    await ScriptRegistry.executeFieldChange(
      'Sales Invoice',
      'qty',
      controller,
      'Sales Invoice Item',
      '1'
    );

    const rows = controller.get_value('items') as Record<string, unknown>[];
    expect(rows[0].amount).toBe(100);
  });

  it('supports frm.disable_save / enable_save and 3-arg child-table frm.set_query', async () => {
    const script = `
      frappe.ui.form.on('Purchase Order', {
        refresh(frm) {
          frm.disable_save();
          frm.set_query('item_code', 'items', () => ({ filters: { is_purchase_item: 1 } }));
        }
      });
    `;
    expect(executeClientScript(script, 'CS-PO-1').ok).toBe(true);

    const { controller, store } = makeController('Purchase Order', {
      name: 'PO-1',
      doctype: 'Purchase Order',
    });

    await ScriptRegistry.executeHook('Purchase Order', 'refresh', controller);
    expect(store.getState().saveDisabled).toBe(true);
    expect(typeof store.getState().overrides.get('items.item_code')?.link_filters).toBe('function');
  });

  it('evaluates frm.set_query function callbacks in LinkField (unwrapping filters and custom query)', async () => {
    const user = userEvent.setup();
    searchLinkMock.mockResolvedValue([{ value: 'CUST-ACTIVE' }]);
    getMetaMock.mockResolvedValue({
      meta: { name: 'Customer', module: 'Selling', fields: [] },
      childMetas: {},
      docperms: [{ permlevel: 0, read: 1, write: 1, create: 1 }],
    });

    const field: DocField = {
      fieldname: 'customer',
      label: 'Customer',
      fieldtype: 'Link',
      options: 'Customer',
      link_filters: (doc: Record<string, unknown>) => ({
        query: 'erpnext.controllers.queries.customer_query',
        filters: { territory: doc.territory, disabled: 0 },
      }),
    };

    render(
      <MemoryRouter>
        <LinkField
          field={field}
          value=""
          onChange={vi.fn()}
          doc={{ name: 'SO-1', doctype: 'Sales Order', territory: 'Australia' }}
        />
      </MemoryRouter>
    );

    await user.click(screen.getByRole('combobox', { name: 'Customer' }));

    await waitFor(() => {
      expect(searchLinkMock).toHaveBeenCalledWith({
        doctype: 'Customer',
        txt: '',
        filters: { territory: 'Australia', disabled: 0 },
        query: 'erpnext.controllers.queries.customer_query',
      });
    });
  });

  it('loads view="List" Client Scripts via frappe.listview_settings and auto-invalidates cache on Client Script save', async () => {
    callMock.mockResolvedValueOnce([
      {
        name: 'CS-LIST-1',
        dt: 'Sales Order',
        view: 'List',
        enabled: 1,
        script: `
          frappe.listview_settings['Sales Order'] = {
            get_indicator(doc) {
              return [__('VIP'), 'green', 'status,=,VIP'];
            }
          };
        `,
      },
    ]);

    const settings = await loadAndRunListClientScripts('Sales Order');
    expect(settings).toBeDefined();
    expect(settings?.get_indicator?.({ name: 'SO-1', doctype: 'Sales Order' })).toEqual([
      'VIP',
      'green',
      'status,=,VIP',
    ]);
    expect(getListViewClientSettings('Sales Order')).toBe(settings);

    // Saving a Client Script for Sales Order invalidates both Form and List caches immediately
    EventBus.emit('doc:saved', {
      doctype: 'Client Script',
      name: 'CS-LIST-1',
      doc: { name: 'CS-LIST-1', doctype: 'Client Script', dt: 'Sales Order' },
    });
    expect(getListViewClientSettings('Sales Order')).toBeUndefined();

    callMock.mockResolvedValueOnce([]);
    await loadAndRunClientScripts('Sales Order');
    expect(callMock).toHaveBeenLastCalledWith('frappe.client.get_list', {
      doctype: 'Client Script',
      filters: { dt: 'Sales Order', enabled: 1, view: 'Form' },
      fields: ['name', 'dt', 'view', 'script', 'enabled'],
    });
  });

  it('resolves Desk set_route arguments accurately', () => {
    expect(resolveDeskRoute(['Form', 'Sales Order', 'SO-001'])).toBe('/doctype/Sales%20Order/SO-001');
    expect(resolveDeskRoute([['List', 'Item']])).toBe('/doctype/Item');
    expect(resolveDeskRoute(['List', 'Task', 'Kanban'])).toBe('/doctype/Task/kanban');
    expect(resolveDeskRoute(['query-report', 'Stock Balance'])).toBe('/reports/Stock%20Balance');
    expect(resolveDeskRoute(['/doctype/Company'])).toBe('/doctype/Company');
  });
});
