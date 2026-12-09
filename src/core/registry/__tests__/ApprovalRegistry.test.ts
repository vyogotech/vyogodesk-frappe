import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  ApprovalRegistry,
  resetInstalledAppsCache,
} from '../ApprovalRegistry';
import { createExtensionHost } from '../ExtensionHost';
import { registerBuiltInApprovalSources } from '../../../builtins/registerBuiltInOverrides';

const { mockGetList, mockGetDoc, mockSaveDoc, mockCall } = vi.hoisted(() => ({
  mockGetList: vi.fn(),
  mockGetDoc: vi.fn(),
  mockSaveDoc: vi.fn(),
  mockCall: vi.fn(),
}));

vi.mock('../../../lib/api/client', () => ({
  getFrappeClient: () => ({
    getList: mockGetList,
    getDoc: mockGetDoc,
    saveDoc: mockSaveDoc,
    call: mockCall,
  }),
}));

describe('ApprovalRegistry & app-gated generic approvals', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    ApprovalRegistry.clear();
    resetInstalledAppsCache();
  });

  afterEach(() => {
    ApprovalRegistry.clear();
    resetInstalledAppsCache();
  });

  it('skips app-gated HRMS DocType rules with zero requests when hrms is NOT installed', async () => {
    registerBuiltInApprovalSources();

    mockCall.mockImplementation(async (method: string) => {
      if (method === 'frappe.utils.change_log.get_versions') {
        return { frappe: { version: '15.0.0' }, erpnext: { version: '15.0.0' } };
      }
      return {};
    });

    mockGetList.mockImplementation(async ({ doctype }: { doctype: string }) => {
      if (doctype === 'Workflow Action') {
        return {
          rows: [
            {
              name: 'WFA-100',
              reference_doctype: 'Purchase Order',
              reference_name: 'PO-100',
              workflow_state: 'Pending Approval',
              status: 'Open',
              modified: '2026-12-09 10:00:00',
            },
          ],
          keys: [],
          totalCount: 1,
          hasMore: false,
        };
      }
      throw new Error(`Unexpected query for uninstalled DocType: ${doctype}`);
    });

    const items = await ApprovalRegistry.fetchAll('approver@acme.com', 25);

    expect(items).toHaveLength(1);
    expect(items[0].reference_doctype).toBe('Purchase Order');
    expect(mockGetList).toHaveBeenCalledTimes(1);
    expect(mockGetList).toHaveBeenCalledWith(expect.objectContaining({ doctype: 'Workflow Action' }));
  });

  it('queries HRMS approver rules when hrms IS installed, deduplicates Workflow precedence, and executes approve actions', async () => {
    registerBuiltInApprovalSources();

    mockCall.mockImplementation(async (method: string) => {
      if (method === 'frappe.utils.change_log.get_versions') {
        return {
          frappe: { version: '15.0.0' },
          erpnext: { version: '15.0.0' },
          hrms: { version: '15.0.0' },
        };
      }
      return {};
    });

    mockGetList.mockImplementation(async ({ doctype }: { doctype: string }) => {
      if (doctype === 'Workflow Action') {
        return {
          rows: [
            {
              name: 'WFA-LA-1',
              reference_doctype: 'Leave Application',
              reference_name: 'HR-LAP-001',
              workflow_state: 'Pending Manager',
              status: 'Open',
              modified: '2026-12-09 11:00:00',
            },
          ],
          keys: [],
          totalCount: 1,
          hasMore: false,
        };
      }
      if (doctype === 'Leave Application') {
        return {
          rows: [
            // Same doc covered by Workflow Action -> Workflow Action (priority 0) must win
            {
              name: 'HR-LAP-001',
              employee_name: 'Bob Builder',
              leave_type: 'Casual Leave',
              status: 'Open',
              modified: '2026-12-09 11:00:00',
            },
            {
              name: 'HR-LAP-002',
              employee_name: 'Alice Admin',
              leave_type: 'Earned Leave',
              status: 'Open',
              modified: '2026-12-09 10:30:00',
            },
          ],
          keys: [],
          totalCount: 2,
          hasMore: false,
        };
      }
      if (doctype === 'Expense Claim') {
        // Simulate 403 permission error on Expense Claim — should NOT break Leave Application / Workflow
        throw new Error('Insufficient permissions');
      }
      if (doctype === 'Shift Request') {
        return {
          rows: [
            {
              name: 'SR-001',
              employee_name: 'Charlie Day',
              shift_type: 'Morning Shift',
              status: 'Draft',
              modified: '2026-12-09 09:00:00',
            },
          ],
          keys: [],
          totalCount: 1,
          hasMore: false,
        };
      }
      return { rows: [], keys: [], totalCount: 0, hasMore: false };
    });

    const items = await ApprovalRegistry.fetchAll('approver@acme.com', 25);

    expect(items.map((i) => `${i.reference_doctype}:${i.reference_name}`)).toEqual([
      'Leave Application:HR-LAP-001',
      'Leave Application:HR-LAP-002',
      'Shift Request:SR-001',
    ]);

    // Workflow item keeps dynamic Workflow transitions (actions undefined)
    expect(items[0].sourceId).toBe('workflow-action');
    expect(items[0].actions).toBeUndefined();

    // Non-workflow Leave Application carries declarative Approve / Reject actions
    const directLeave = items[1];
    expect(directLeave.title).toBe('Alice Admin');
    expect(directLeave.subtitle).toBe('Earned Leave');
    expect(directLeave.actions?.map((a) => a.label)).toEqual(['Approve', 'Reject']);

    mockGetDoc.mockResolvedValueOnce({
      doc: { doctype: 'Leave Application', name: 'HR-LAP-002', status: 'Open', docstatus: 0 },
      docinfo: {},
    });
    mockSaveDoc.mockResolvedValueOnce({ doc: {}, docinfo: {}, messages: [] });

    await directLeave.actions![0].execute(directLeave);

    expect(mockGetDoc).toHaveBeenCalledWith('Leave Application', 'HR-LAP-002');
    expect(mockSaveDoc).toHaveBeenCalledWith(
      expect.objectContaining({
        doctype: 'Leave Application',
        name: 'HR-LAP-002',
        status: 'Approved',
      }),
      'Submit'
    );
  });

  it('supports custom extension DocType rules and custom sources via host.approvals', async () => {
    const host = createExtensionHost('custom-app-ext');

    const unregisterRule = host.approvals.registerDocType({
      id: 'ext-travel-request',
      doctype: 'Travel Request',
      app: 'custom_travel',
      approverField: 'approver',
      pendingFilters: [['status', '=', 'Pending']],
      titleField: 'traveler_name',
      subtitleField: 'destination',
    });

    const unregisterSource = host.approvals.registerSource({
      id: 'ext-external-source',
      priority: 1,
      fetch: async () => [
        {
          name: 'EXT-1',
          reference_doctype: 'External Task',
          reference_name: 'EXT-1',
          title: 'Budget Signoff',
          status: 'Open',
          modified: '2026-12-09 12:00:00',
        },
      ],
    });

    mockCall.mockResolvedValueOnce({
      frappe: { version: '15.0.0' },
      custom_travel: { version: '1.0.0' },
    });

    mockGetList.mockResolvedValueOnce({
      rows: [
        {
          name: 'TR-009',
          traveler_name: 'Dana White',
          destination: 'Tokyo',
          status: 'Pending',
          modified: '2026-12-09 11:30:00',
        },
      ],
      keys: [],
      totalCount: 1,
      hasMore: false,
    });

    const items = await ApprovalRegistry.fetchAll('approver@acme.com', 25);
    expect(items.map((i) => i.reference_name)).toEqual(['EXT-1', 'TR-009']);
    expect(items[1]).toMatchObject({
      reference_doctype: 'Travel Request',
      title: 'Dana White',
      subtitle: 'Tokyo',
    });

    unregisterRule();
    unregisterSource();
    expect(ApprovalRegistry.getDocTypeRules()).toHaveLength(0);
    expect(ApprovalRegistry.getSources()).toHaveLength(0);
  });
});
