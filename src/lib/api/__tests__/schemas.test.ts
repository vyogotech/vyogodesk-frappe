import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import getdocExisting from '../../../test/fixtures/frappe/getdoc-existing-response.json';
import getdocMissing from '../../../test/fixtures/frappe/getdoc-missing-response.json';
import savedocsNew from '../../../test/fixtures/frappe/savedocs-new-doc-response.json';
import singleDoc from '../../../test/fixtures/frappe/singledoctype-doc.json';
import singleMeta from '../../../test/fixtures/frappe/singledoctype-meta.json';
import singleSavedocs from '../../../test/fixtures/frappe/singledoctype-savedocs-response.json';
import { createFrappeClient } from '../client';
import { FrappeApiError } from '../errors';
import {
  getDocEnvelopeSchema,
  saveDocsEnvelopeSchema,
  getMetaEnvelopeSchema,
  reportViewResultSchema,
  getCountResultSchema,
  searchLinkEnvelopeSchema,
  uploadFileEnvelopeSchema,
  parseUserSettings,
  parseRpcPayload,
} from '../schemas';

describe('FrappeClient Zod RPC boundary schemas (#22)', () => {
  it('validates real recorded Frappe fixtures without stripping custom fields', () => {
    expect(getDocEnvelopeSchema.safeParse(getdocExisting).success).toBe(true);
    expect(getDocEnvelopeSchema.safeParse(getdocMissing).success).toBe(true);
    expect(getDocEnvelopeSchema.safeParse(singleDoc).success).toBe(true);
    expect(saveDocsEnvelopeSchema.safeParse(savedocsNew).success).toBe(true);
    expect(saveDocsEnvelopeSchema.safeParse(singleSavedocs).success).toBe(true);
    expect(getMetaEnvelopeSchema.safeParse(singleMeta).success).toBe(true);

    const customPayload = {
      docs: [{ name: 'DOC-1', doctype: 'ToDo', custom_flag: 'yes', custom_nested: { a: 1 } }],
      docinfo: { attachments: [], custom_info: true },
    };
    const parsed = parseRpcPayload(getDocEnvelopeSchema, customPayload, 'frappe.desk.form.load.getdoc');
    expect(parsed.docs?.[0]).toMatchObject({ custom_flag: 'yes', custom_nested: { a: 1 } });
    expect(parsed.docinfo).toMatchObject({ custom_info: true });
  });

  it('handles verified Frappe edge shapes', () => {
    expect(reportViewResultSchema.safeParse([]).success).toBe(true);
    expect(reportViewResultSchema.safeParse({}).success).toBe(true);
    expect(reportViewResultSchema.safeParse({ keys: ['name'], values: [['A']] }).success).toBe(true);
    expect(reportViewResultSchema.safeParse(undefined).success).toBe(true);

    expect(getCountResultSchema.safeParse(null).success).toBe(true);
    expect(getCountResultSchema.safeParse(undefined).success).toBe(true);
    expect(getCountResultSchema.safeParse(42).success).toBe(true);
    expect(getCountResultSchema.safeParse('42').success).toBe(true);

    expect(
      searchLinkEnvelopeSchema.safeParse({
        message: [{ value: 'CUST-1', label: 'Acme', description: null }],
      }).success
    ).toBe(true);
    expect(
      searchLinkEnvelopeSchema.safeParse({
        results: [{ value: 'CUST-2', description: 'Beta' }],
      }).success
    ).toBe(true);

    expect(uploadFileEnvelopeSchema.safeParse({ message: { file_url: '/files/a.pdf' } }).success).toBe(true);

    expect(parseUserSettings(JSON.stringify({ GridView: {} }))).toEqual({ GridView: {} });
    expect(parseUserSettings({ GridView: {} })).toEqual({ GridView: {} });
    expect(parseUserSettings('{invalid-json')).toBeUndefined();
    expect(parseUserSettings('[]')).toBeUndefined();
    expect(parseUserSettings(undefined)).toBeUndefined();
  });

  it('throws FrappeApiError naming the RPC endpoint for malformed envelopes', () => {
    expect(() =>
      parseRpcPayload(getDocEnvelopeSchema, { docs: 'not-an-array' }, 'frappe.desk.form.load.getdoc')
    ).toThrow(FrappeApiError);

    expect(() =>
      parseRpcPayload(getMetaEnvelopeSchema, { docs: [{}] }, 'frappe.desk.form.load.getdoctype')
    ).toThrow(/getdoctype/);

    expect(() =>
      parseRpcPayload(searchLinkEnvelopeSchema, { message: 'bad' }, 'frappe.desk.search.search_link')
    ).toThrow(/search_link/);
  });

  describe('FrappeClientImpl integration', () => {
    const fetchMock = vi.fn();

    beforeEach(() => {
      fetchMock.mockReset();
      vi.stubGlobal('fetch', fetchMock);
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('rejects malformed getDoc / getMeta / searchLink responses loudly', async () => {
      const client = createFrappeClient('http://localhost:8000');

      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ docs: 'bad' }), { status: 200 }));
      await expect(client.getDoc('ToDo', 'TD-1')).rejects.toThrow(/getdoc/);

      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ docs: [{}] }), { status: 200 }));
      await expect(client.getMeta('ToDo')).rejects.toThrow(/getdoctype/);

      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ message: 123 }), { status: 200 }));
      await expect(client.searchLink({ doctype: 'User', txt: '' })).rejects.toThrow(/search_link/);
    });

    it('returns null count when backend returns numeric string or null', async () => {
      const client = createFrappeClient('http://localhost:8000');
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ message: '15' }), { status: 200 }));
      await expect(client.getCount({ doctype: 'ToDo' })).resolves.toBe(15);

      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ message: null }), { status: 200 }));
      await expect(client.getCount({ doctype: 'ToDo' })).resolves.toBeNull();
    });
  });
});
