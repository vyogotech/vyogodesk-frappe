import { describe, it, expect, afterEach } from 'vitest';
import type { DocPerm, DocTypeMeta } from '../../../core/types';
import { setPermissionSession } from '../../perm/evaluate';
import { docTypeMetaToZod, zodIssuesToFieldErrors } from '../metaToZod';

const itemMeta: DocTypeMeta = {
  name: 'Invoice Item',
  module: 'Accounts',
  fields: [
    { fieldname: 'item_code', fieldtype: 'Link', options: 'Item', label: 'Item Code', reqd: true },
    { fieldname: 'qty', fieldtype: 'Float', label: 'Quantity', reqd: true },
    { fieldname: 'needs_batch', fieldtype: 'Check', label: 'Needs Batch' },
    {
      fieldname: 'batch_no',
      fieldtype: 'Data',
      label: 'Batch No',
      mandatory_depends_on: 'eval:doc.needs_batch',
    },
  ],
};

const invoiceMeta: DocTypeMeta = {
  name: 'Test Invoice',
  module: 'Accounts',
  fields: [
    { fieldname: 'title', fieldtype: 'Data', label: 'Title', reqd: true },
    { fieldname: 'priority', fieldtype: 'Select', label: 'Priority', options: '\nLow\nMedium\nHigh' },
    { fieldname: 'count', fieldtype: 'Int', label: 'Count' },
    { fieldname: 'amount', fieldtype: 'Currency', label: 'Amount' },
    { fieldname: 'is_paid', fieldtype: 'Check', label: 'Is Paid' },
    { fieldname: 'payload', fieldtype: 'JSON', label: 'Payload' },
    { fieldname: 'items', fieldtype: 'Table', options: 'Invoice Item', label: 'Items', reqd: true },
    { fieldname: 'tags', fieldtype: 'Table MultiSelect', options: 'Tag Link', label: 'Tags' },
    { fieldname: 'hidden_sec', fieldtype: 'Section Break', label: 'Hidden', hidden: true },
    { fieldname: 'unreachable', fieldtype: 'Data', label: 'Unreachable', reqd: true },
    { fieldname: 'open_sec', fieldtype: 'Section Break', label: 'Open' },
    { fieldname: 'secret', fieldtype: 'Data', label: 'Secret', reqd: true, permlevel: 2 },
  ],
};

describe('docTypeMetaToZod (#24)', () => {
  afterEach(() => {
    setPermissionSession(null, []);
  });

  it('preserves Frappe metadata and custom fields via passthrough', () => {
    const schema = docTypeMetaToZod(invoiceMeta, { mode: 'prefill' });
    const parsed = schema.parse({
      name: 'INV-1',
      doctype: 'Test Invoice',
      docstatus: 0,
      modified: '2026-12-26 10:00:00',
      custom_flag: 'enabled',
      title: 'Hello',
    });

    expect(parsed).toMatchObject({
      name: 'INV-1',
      doctype: 'Test Invoice',
      docstatus: 0,
      modified: '2026-12-26 10:00:00',
      custom_flag: 'enabled',
      title: 'Hello',
    });
  });

  it('validates types accurately in prefill mode while allowing incomplete drafts', () => {
    const schema = docTypeMetaToZod(invoiceMeta, {
      mode: 'prefill',
      childMetas: { 'Invoice Item': itemMeta },
    });

    expect(schema.safeParse({ title: 'Draft', count: 3, amount: 99.5, is_paid: 1 }).success).toBe(true);
    expect(schema.safeParse({ is_paid: true, priority: 'High' }).success).toBe(true);
    expect(schema.safeParse({ is_paid: 0, payload: '{"ok":true}' }).success).toBe(true);
    expect(schema.safeParse({ payload: { ok: true } }).success).toBe(true);

    expect(schema.safeParse({ count: 'abc' }).success).toBe(false);
    expect(schema.safeParse({ count: 1.5 }).success).toBe(false);
    expect(schema.safeParse({ priority: 'Urgent' }).success).toBe(false);
    expect(schema.safeParse({ payload: '{broken' }).success).toBe(false);
  });

  it('enforces mandatory, child-table, and dynamic rules in save mode matching FormController parity', () => {
    setPermissionSession('user@example.com', ['Sales User']);
    const schema = docTypeMetaToZod(invoiceMeta, {
      mode: 'save',
      childMetas: { 'Invoice Item': itemMeta },
      docperms: [{ role: 'Sales User', permlevel: 0, read: 1, write: 1 } as DocPerm],
    });

    const bad = schema.safeParse({
      title: '',
      items: [],
    });
    expect(bad.success).toBe(false);
    if (!bad.success) {
      const fieldErrors = zodIssuesToFieldErrors(bad.error);
      expect(fieldErrors.title).toContain('Title is required');
      expect(fieldErrors.items).toContain('Items is required');
      expect(fieldErrors.unreachable).toBeUndefined();
      expect(fieldErrors.secret).toBeUndefined();
    }

    const badRow = schema.safeParse({
      title: 'Order 1',
      items: [{ item_code: 'ITEM-1', qty: 1, needs_batch: 1, batch_no: '' }],
    });
    expect(badRow.success).toBe(false);
    if (!badRow.success) {
      const fieldErrors = zodIssuesToFieldErrors(badRow.error);
      expect(fieldErrors['items.0.batch_no']).toContain('Batch No is required');
    }

    const good = schema.safeParse({
      title: 'Order 1',
      priority: 'Medium',
      items: [{ item_code: 'ITEM-1', qty: 1, needs_batch: 1, batch_no: 'B-01' }],
    });
    expect(good.success).toBe(true);
  });
});
