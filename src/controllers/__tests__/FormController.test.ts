import { describe, it, expect, afterEach } from 'vitest';
import { createNewDocument } from '../FormController';
import { applyBootPayload, resetDeskRuntime } from '../../lib/deskRuntime';
import type { DocTypeMeta } from '../../core/types';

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
