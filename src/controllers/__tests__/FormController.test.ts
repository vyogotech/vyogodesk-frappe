import { describe, it, expect, afterEach } from 'vitest';
import { FormControllerImpl, createNewDocument } from '../FormController';
import { createFormStore } from '../../store/formStore';
import { applyBootPayload, resetDeskRuntime } from '../../lib/deskRuntime';
import { setPermissionSession } from '../../lib/perm/evaluate';
import type { DocPerm, DocTypeMeta } from '../../core/types';
import type { FrappeClient } from '../../lib/api/client';

function makeMeta(fields: DocTypeMeta['fields']): DocTypeMeta {
  return {
    name: 'ToDo',
    module: 'Desk',
    fields,
  };
}

describe('createNewDocument default value resolution', () => {
  afterEach(() => {
    resetDeskRuntime();
  });

  it('resolves Frappe symbolic Date/Datetime/Time defaults ("Today", "Now") to ISO SQL formats', () => {
    const doc = createNewDocument(
      'ToDo',
      makeMeta([
        { fieldname: 'date', fieldtype: 'Date', label: 'Date', default: 'Today' },
        { fieldname: 'created_at', fieldtype: 'Datetime', label: 'Created At', default: 'Now' },
        { fieldname: 'start_of_day', fieldtype: 'Datetime', label: 'Start', default: 'today' },
        { fieldname: 'alarm_time', fieldtype: 'Time', label: 'Alarm', default: 'now' },
        { fieldname: 'fixed_date', fieldtype: 'Date', label: 'Fixed', default: '2026-01-15' },
        { fieldname: 'status', fieldtype: 'Select', label: 'Status', default: 'Open' },
      ])
    );

    expect(doc.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(doc.created_at).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    expect(doc.start_of_day).toMatch(/^\d{4}-\d{2}-\d{2} 00:00:00$/);
    expect(doc.alarm_time).toMatch(/^\d{2}:\d{2}:\d{2}$/);
    expect(doc.fixed_date).toBe('2026-01-15');
    expect(doc.status).toBe('Open');
  });

  it('resolves editable Link field defaults from Frappe user/system defaults while respecting read_only and User links', () => {
    applyBootPayload({
      user: {
        name: 'hr@vyogo.tech',
        full_name: 'HR Manager',
        defaults: { company: 'Vyog', currency: 'AUD' },
      },
      sysdefaults: {
        default_company: 'Vyog',
      },
    });

    const employeeDoc = createNewDocument('Employee', {
      name: 'Employee',
      module: 'HR',
      fields: [
        { fieldname: 'company', fieldtype: 'Link', options: 'Company', label: 'Company', reqd: true },
        { fieldname: 'salary_currency', fieldtype: 'Link', options: 'Currency', label: 'Currency' },
        { fieldname: 'user_id', fieldtype: 'Link', options: 'User', label: 'User ID' },
        { fieldname: 'owner_ref', fieldtype: 'Link', options: 'User', label: 'Owner', default: '__user' },
      ],
    });

    expect(employeeDoc.company).toBe('Vyog');
    expect(employeeDoc.salary_currency).toBe('AUD');
    expect(employeeDoc.user_id).toBeUndefined();
    expect(employeeDoc.owner_ref).toBe('hr@vyogo.tech');

    // Read-only Company field (e.g. Leave Application) must stay unset until Employee is picked
    const leaveDoc = createNewDocument('Leave Application', {
      name: 'Leave Application',
      module: 'HR',
      fields: [
        { fieldname: 'company', fieldtype: 'Link', options: 'Company', label: 'Company', read_only: true },
      ],
    });
    expect(leaveDoc.company).toBeUndefined();
  });
});

describe('FormControllerImpl.validateFields child-table validation (#23)', () => {
  const childMeta: DocTypeMeta = {
    name: 'Sales Invoice Item',
    module: 'Accounts',
    fields: [
      { fieldname: 'item_code', fieldtype: 'Link', options: 'Item', label: 'Item Code', reqd: true },
      { fieldname: 'qty', fieldtype: 'Float', label: 'Quantity', reqd: true },
      {
        fieldname: 'requires_note',
        fieldtype: 'Check',
        label: 'Requires Note',
      },
      {
        fieldname: 'note',
        fieldtype: 'Data',
        label: 'Note',
        mandatory_depends_on: 'eval:doc.requires_note',
      },
      {
        fieldname: 'hidden_sec',
        fieldtype: 'Section Break',
        label: 'Hidden Sec',
        hidden: true,
      },
      {
        fieldname: 'unreachable',
        fieldtype: 'Data',
        label: 'Unreachable',
        reqd: true,
      },
      {
        fieldname: 'restricted_sec',
        fieldtype: 'Section Break',
        label: 'Visible Sec',
      },
      {
        fieldname: 'secret_reqd',
        fieldtype: 'Data',
        label: 'Secret Field',
        reqd: true,
        permlevel: 2,
      },
    ],
  };

  const parentMeta: DocTypeMeta = {
    name: 'Sales Invoice',
    module: 'Accounts',
    fields: [
      { fieldname: 'customer', fieldtype: 'Link', options: 'Customer', label: 'Customer', reqd: true },
      { fieldname: 'items', fieldtype: 'Table', options: 'Sales Invoice Item', label: 'Items', reqd: true },
      { fieldname: 'optional_tags', fieldtype: 'Table MultiSelect', options: 'Tag Link', label: 'Optional Tags' },
      { fieldname: 'reqd_tags', fieldtype: 'Table MultiSelect', options: 'Tag Link', label: 'Required Tags', reqd: true },
    ],
  };

  function makeController(
    draft: Record<string, unknown>,
    docperms: Partial<DocPerm>[] = []
  ) {
    const store = createFormStore({ name: 'new-1', doctype: 'Sales Invoice', ...draft });
    store.getState().setMetaBundle({ 'Sales Invoice Item': childMeta }, {}, docperms as DocPerm[]);
    return new FormControllerImpl(store, parentMeta, true, {} as FrappeClient);
  }

  afterEach(() => {
    setPermissionSession(null, []);
  });

  it('rejects empty required Table and Table MultiSelect fields while allowing empty optional tables', () => {
    const frm = makeController({
      customer: 'Acme',
      items: [],
      optional_tags: [],
      reqd_tags: [],
    });

    const errors = frm.validateFields();
    expect(errors.items).toBe('Items is required');
    expect(errors.reqd_tags).toBe('Required Tags is required');
    expect(errors.optional_tags).toBeUndefined();
  });

  it('validates mandatory and row-scoped mandatory_depends_on child fields while skipping hidden/uneditable ones', () => {
    setPermissionSession('user@example.com', ['Sales User']);
    const frm = makeController(
      {
        customer: 'Acme',
        reqd_tags: [{ tag: 'vip' }],
        items: [
          { item_code: 'ITEM-1', qty: 2, requires_note: 0 },
          { item_code: 'ITEM-2', qty: 1, requires_note: 1, note: '' },
        ],
      },
      [{ role: 'Sales User', permlevel: 0, read: 1, write: 1 }]
    );

    const errors = frm.validateFields();
    expect(errors.items).toContain('Items (row 2): Note is required');
    expect(errors.items).not.toContain('Unreachable');
    expect(errors.items).not.toContain('Secret Field');
  });

  it('accepts valid populated child tables', () => {
    setPermissionSession('user@example.com', ['Sales User']);
    const frm = makeController(
      {
        customer: 'Acme',
        reqd_tags: [{ tag: 'vip' }],
        items: [
          { item_code: 'ITEM-1', qty: 2, requires_note: 0 },
          { item_code: 'ITEM-2', qty: 1, requires_note: 1, note: 'Rush' },
        ],
      },
      [{ role: 'Sales User', permlevel: 0, read: 1, write: 1 }]
    );

    expect(frm.validateFields()).toEqual({});
  });

  it('blocks validateStep on a wizard step containing an invalid required Table field', () => {
    const frm = makeController({ customer: 'Acme', items: [], reqd_tags: [{ tag: 'vip' }] });
    const stepErrors = frm.validateStep(['items']);
    expect(stepErrors.items).toBe('Items is required');
  });
});
