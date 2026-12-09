import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fetchWorkspaces } from '../useWorkspaces';

const { mockCall, mockGetDoc } = vi.hoisted(() => ({
  mockCall: vi.fn(),
  mockGetDoc: vi.fn(),
}));

vi.mock('../../lib/api/client', () => ({
  getFrappeClient: () => ({
    call: mockCall,
    getDoc: mockGetDoc,
  }),
}));

describe('fetchWorkspaces sidebar resolution across Frappe versions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('resolves Frappe v16 Sidebar DocType items by workspace module and name, filtering hidden/child workspaces', async () => {
    mockCall.mockImplementation(async (_method: string, args: { doctype: string }) => {
      if (args.doctype === 'Workspace') {
        return [
          { name: 'Home', title: 'Home', icon: 'house', module: 'Setup', parent_page: '', public: 1, is_hidden: 0 },
          { name: 'Invoicing', title: 'Invoicing', icon: 'wallet', module: 'Accounts', parent_page: '', public: 1, is_hidden: 0 },
          { name: 'HiddenWS', title: 'Hidden', icon: 'lock', module: 'Setup', parent_page: '', public: 1, is_hidden: 1 },
          { name: 'ChildWS', title: 'Child', icon: 'file', module: 'Accounts', parent_page: 'Invoicing', public: 1, is_hidden: 0 },
        ];
      }
      if (args.doctype === 'Sidebar') {
        return [
          { name: 'Setup', title: 'Setup', module: 'Setup' },
          { name: 'Accounts', title: 'Accounts', module: 'Accounts' },
        ];
      }
      return [];
    });

    mockGetDoc.mockImplementation(async (doctype: string, name: string) => {
      if (doctype === 'Sidebar' && name === 'Setup') {
        return {
          doc: {
            name: 'Setup',
            module: 'Setup',
            items: [
              { idx: 1, type: 'Link', label: 'Company', link_type: 'DocType', link_to: 'Company', icon: 'building-2', child: 0 },
              { idx: 2, type: 'Section Break', label: 'Organization', icon: 'building-2', collapsible: 1, indent: 1, keep_closed: 1 },
              { idx: 3, type: 'Link', label: 'Branch', link_type: 'DocType', link_to: 'Branch', child: 1 },
            ],
          },
        };
      }
      if (doctype === 'Sidebar' && name === 'Accounts') {
        return {
          doc: {
            name: 'Accounts',
            module: 'Accounts',
            items: [
              { idx: 1, type: 'Link', label: 'Sales Invoice', link_type: 'DocType', link_to: 'Sales Invoice', icon: 'receipt-text', child: 0 },
              { idx: 2, type: 'Link', label: 'Payment Entry', link_type: 'DocType', link_to: 'Payment Entry', icon: 'banknote', child: 0 },
            ],
          },
        };
      }
      return { doc: { name, content: '[]', links: [], shortcuts: [] } };
    });

    const workspaces = await fetchWorkspaces();
    expect(workspaces.map((w) => w.name)).toEqual(['Home', 'Invoicing']);

    const home = workspaces[0];
    expect(home.sidebarTree).toHaveLength(2);
    expect(home.sidebarTree[0]).toMatchObject({ kind: 'link', label: 'Company', route: '/doctype/Company' });
    expect(home.sidebarTree[1]).toMatchObject({ kind: 'section', label: 'Organization' });

    const invoicing = workspaces[1];
    expect(invoicing.sidebarTree.map((n) => n.label)).toEqual(['Sales Invoice', 'Payment Entry']);
    expect(invoicing.shortcuts.map((s) => s.link_to)).toEqual(['Sales Invoice', 'Payment Entry']);
  });

  it('prefers Workspace.sidebar_items (Frappe v17) when present and falls back to Workspace.links Card Breaks (Frappe v15)', async () => {
    mockCall.mockImplementation(async (_method: string, args: { doctype: string }) => {
      if (args.doctype === 'Workspace') {
        return [
          { name: 'V17WS', title: 'V17', module: 'Custom', parent_page: '', public: 1 },
          { name: 'V15WS', title: 'V15', module: 'Selling', parent_page: '', public: 1 },
        ];
      }
      // Simulate Frappe v15/v17 bench without Sidebar DocType
      throw new Error('DocType Sidebar not found');
    });

    mockGetDoc.mockImplementation(async (_doctype: string, name: string) => {
      if (name === 'V17WS') {
        return {
          doc: {
            name: 'V17WS',
            content: '[]',
            sidebar_items: [
              { idx: 1, type: 'Link', label: 'Custom Doc', link_type: 'DocType', link_to: 'Custom Doc', child: 0 },
            ],
          },
        };
      }
      return {
        doc: {
          name: 'V15WS',
          content: '[]',
          shortcuts: [{ label: 'Quick Lead', type: 'DocType', link_to: 'Lead' }],
          links: [
            { type: 'Card Break', label: 'Sales' },
            { type: 'Link', label: 'Sales Order', link_type: 'DocType', link_to: 'Sales Order' },
            { type: 'Link', label: 'Hidden Link', link_type: 'DocType', link_to: 'Hidden', hidden: 1 },
          ],
        },
      };
    });

    const workspaces = await fetchWorkspaces();
    expect(workspaces[0].sidebarTree).toMatchObject([
      { kind: 'link', label: 'Custom Doc', route: '/doctype/Custom Doc' },
    ]);

    expect(workspaces[1].sidebarTree).toHaveLength(2);
    expect(workspaces[1].sidebarTree[0]).toMatchObject({
      kind: 'link',
      label: 'Quick Lead',
      route: '/doctype/Lead',
    });
    expect(workspaces[1].sidebarTree[1]).toMatchObject({
      kind: 'section',
      label: 'Sales',
      items: [{ kind: 'link', label: 'Sales Order', route: '/doctype/Sales Order' }],
    });
  });

  it('resolves Workspace content number_card and chart labels to real DocType names via child tables', async () => {
    mockCall.mockImplementation(async (_method: string, args: { doctype: string }) => {
      if (args.doctype === 'Workspace') {
        return [{ name: 'Leaves', title: 'Leaves', module: 'HR', parent_page: '', public: 1 }];
      }
      return [];
    });

    mockGetDoc.mockResolvedValue({
      doc: {
        name: 'Leaves',
        module: 'HR',
        content: JSON.stringify([
          { id: 'nc1', type: 'number_card', data: { number_card_name: 'Employees on leave today', col: 4 } },
          { id: 'ch1', type: 'chart', data: { chart_name: 'Monthly Attendance', col: 12 } },
        ]),
        number_cards: [
          {
            label: 'Employees on leave today',
            number_card_name: 'Number of Employees on Leave (Today)',
          },
        ],
        charts: [
          {
            label: 'Monthly Attendance',
            chart_name: 'Attendance Count',
          },
        ],
      },
    });

    const workspaces = await fetchWorkspaces();
    expect(workspaces[0].widgets).toEqual([
      {
        id: 'nc1',
        type: 'number_card',
        data: {
          number_card_name: 'Number of Employees on Leave (Today)',
          label: 'Employees on leave today',
          col: 4,
        },
      },
      {
        id: 'ch1',
        type: 'chart',
        data: {
          chart_name: 'Attendance Count',
          label: 'Monthly Attendance',
          col: 12,
        },
      },
    ]);
  });
});
