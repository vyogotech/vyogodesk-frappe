import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  resolveDynamicFilters,
  resolveDynamicFilterTuples,
  resetDynamicFilterContext,
} from '../dynamicFilters';
import type { FrappeClient } from '../../api/client';

const callMock = vi.fn<FrappeClient['call']>();

vi.mock('../../api/client', () => ({
  getFrappeClient: () => ({
    call: callMock,
  }),
}));

describe('dynamicFilters evaluation for ERPNext & HRMS charts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDynamicFilterContext();
    callMock.mockImplementation(async (method: string, args?: Record<string, unknown>) => {
      if (method === 'frappe.client.get_value' && args?.doctype === 'Global Defaults') {
        return { default_company: 'Vyog' };
      }
      if (method === 'frappe.client.get_list' && args?.doctype === 'Fiscal Year') {
        return [{ name: '2026-2027', year_start_date: '2026-04-01', year_end_date: '2027-03-31' }];
      }
      return [];
    });
  });

  it('evaluates HRMS Attendance Count dynamic_filters_json with str_to_obj and trailing semicolons', async () => {
    const hrmsJson = JSON.stringify({
      month: 'frappe.datetime.str_to_obj(frappe.datetime.get_today()).getMonth() + 1',
      year: 'frappe.datetime.str_to_obj(frappe.datetime.get_today()).getFullYear();',
      company: 'frappe.defaults.get_user_default("Company")',
    });

    const resolved = await resolveDynamicFilters(hrmsJson);
    const now = new Date();
    expect(resolved).toEqual({
      month: now.getMonth() + 1,
      year: now.getFullYear(),
      company: 'Vyog',
    });
  });

  it('evaluates tuple-shaped dynamic_filters_json with trailing semicolons', async () => {
    const tupleJson = JSON.stringify([
      ['Attendance', 'company', '=', 'frappe.defaults.get_user_default("Company");'],
    ]);

    const resolved = await resolveDynamicFilterTuples(tupleJson);
    expect(resolved).toEqual([['Attendance', 'company', '=', 'Vyog']]);
  });
});
