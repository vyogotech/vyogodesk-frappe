import { describe, it, expect } from 'vitest';
import { createNewDocument } from '../FormController';
import type { DocTypeMeta } from '../../core/types';

function makeMeta(fields: DocTypeMeta['fields']): DocTypeMeta {
  return {
    name: 'ToDo',
    module: 'Desk',
    fields,
  };
}

describe('createNewDocument default value resolution', () => {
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
});
