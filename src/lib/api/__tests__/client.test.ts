import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createFrappeClient } from '../client';

describe('FrappeClient.getList / getCount Virtual DocType compatibility', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('always sends filters: [] to reportview.get and reportview.get_count when filters are omitted', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes('frappe.desk.reportview.get_count')) {
        // Virtual DocTypes like Bulk Transaction Log return {} (no message key) from get_count
        return new Response(JSON.stringify({}), { status: 200 });
      }
      return new Response(JSON.stringify({ message: [] }), { status: 200 });
    });

    const client = createFrappeClient('http://localhost:8000');
    const result = await client.getList({
      doctype: 'Bulk Transaction Log',
      fields: ['name', 'docstatus', 'modified', 'date', 'log_entries'],
    });

    expect(result).toEqual({
      rows: [],
      keys: [],
      totalCount: null,
      hasMore: false,
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const getCall = fetchMock.mock.calls.find(([url]) =>
      String(url).endsWith('/api/method/frappe.desk.reportview.get')
    );
    const countCall = fetchMock.mock.calls.find(([url]) =>
      String(url).endsWith('/api/method/frappe.desk.reportview.get_count')
    );

    expect(JSON.parse(String(getCall?.[1]?.body))).toMatchObject({
      doctype: 'Bulk Transaction Log',
      filters: [],
    });
    expect(JSON.parse(String(countCall?.[1]?.body))).toEqual({
      doctype: 'Bulk Transaction Log',
      filters: [],
    });
  });

  it('forwards explicit filters unchanged to both reportview.get and reportview.get_count', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes('frappe.desk.reportview.get_count')) {
        return new Response(JSON.stringify({ message: 1 }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          message: {
            keys: ['name', 'date'],
            values: [['2026-12-08', '2026-12-08']],
          },
        }),
        { status: 200 }
      );
    });

    const client = createFrappeClient('http://localhost:8000');
    const filters: [string, '=', string][] = [['date', '=', '2026-12-08']];
    const result = await client.getList({
      doctype: 'Bulk Transaction Log',
      fields: ['name', 'date'],
      filters,
    });

    expect(result.rows).toEqual([{ name: '2026-12-08', date: '2026-12-08' }]);
    expect(result.totalCount).toBe(1);
    expect(result.hasMore).toBe(false);

    const getCall = fetchMock.mock.calls.find(([url]) =>
      String(url).endsWith('/api/method/frappe.desk.reportview.get')
    );
    expect(JSON.parse(String(getCall?.[1]?.body)).filters).toEqual(filters);
  });

  it('getMeta sends with_parent=0, matches the requested child DocType by name, and parses user_settings', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          docs: [
            { name: 'Sales Invoice', module: 'Accounts', fields: [{ fieldname: 'posting_date', fieldtype: 'Date' }] },
            {
              name: 'Sales Invoice Item',
              module: 'Accounts',
              fields: [
                { fieldname: 'item_code', label: 'Item', fieldtype: 'Link', options: 'Item', in_list_view: 1 },
                { fieldname: 'qty', label: 'Quantity', fieldtype: 'Float', in_list_view: 1 },
              ],
            },
          ],
          user_settings: JSON.stringify({
            GridView: {
              'Sales Invoice Item': [{ fieldname: 'item_code', columns: 4 }, { fieldname: 'qty', columns: 2 }],
            },
          }),
        }),
        { status: 200 }
      )
    );

    const client = createFrappeClient('http://localhost:8000');
    const res = await client.getMeta('Sales Invoice Item');

    const requestedUrl = String(fetchMock.mock.calls[0]?.[0]);
    expect(requestedUrl).toContain('with_parent=0');
    expect(res.meta.name).toBe('Sales Invoice Item');
    expect(res.meta.fields.map((f) => f.fieldname)).toEqual(['item_code', 'qty']);
    expect(res.userSettings).toEqual({
      GridView: {
        'Sales Invoice Item': [
          { fieldname: 'item_code', columns: 4 },
          { fieldname: 'qty', columns: 2 },
        ],
      },
    });
  });

  it('supports getBaseUrl, getResource, callRaw, login, logout, and getCurrentUserSession (#26)', async () => {
    const client = createFrappeClient('http://localhost:8000/');
    expect(client.getBaseUrl()).toBe('http://localhost:8000');

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ data: { name: 'Administrator', full_name: 'Admin' } }), { status: 200 })
    );
    const userRes = await client.getResource<{ data?: { name: string } }>('User', 'Administrator');
    expect(userRes.data?.name).toBe('Administrator');

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ results: [{ title: 'INV-1' }] }), { status: 200 })
    );
    const rawRes = await client.callRaw<{ results?: { title: string }[] }>(
      'frappe.utils.global_search.search',
      { text: 'INV' }
    );
    expect(rawRes.results?.[0].title).toBe('INV-1');

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ message: 'Logged In' }), { status: 200 })
    );
    await expect(client.login('Administrator', 'admin')).resolves.toBe(true);

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ message: 'Administrator', csrf_token: 'tok-1' }), { status: 200 })
    );
    const session = await client.getCurrentUserSession();
    expect(session?.user).toBe('Administrator');

    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ message: 'Logged Out' }), { status: 200 }));
    await client.logout();
  });
});
