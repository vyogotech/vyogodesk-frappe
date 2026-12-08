// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { ChartWidget } from '../ChartWidget';
import {
  resetDynamicFilterContext,
  resolveDynamicFilters,
  resolveDynamicFilterTuples,
} from '../../../lib/frappe/dynamicFilters';
import { getFilterTuples } from '../../../lib/frappe/reportUtils';

const { callMock } = vi.hoisted(() => ({
  callMock: vi.fn(),
}));

vi.mock('../../../lib/api/client', () => ({
  getFrappeClient: () => ({
    call: callMock,
  }),
}));

describe('ChartWidget & dashboard chart filters', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDynamicFilterContext();
  });

  it('preserves filter tuples as an array for dashboard_chart.get (never converts to a dict)', async () => {
    callMock.mockImplementation(async (method: string) => {
      if (method === 'frappe.client.get') {
        return {
          name: 'Outgoing Bills (Sales Invoice)',
          chart_type: 'Sum',
          document_type: 'Sales Invoice',
          type: 'Bar',
          timespan: 'Last Year',
          time_interval: 'Monthly',
          filters_json: '[["Sales Invoice","docstatus","=",1]]',
          dynamic_filters_json: null,
        };
      }
      if (method === 'frappe.desk.doctype.dashboard_chart.dashboard_chart.get') {
        return {
          labels: ['Nov 2026', 'Dec 2026'],
          datasets: [{ name: 'Outgoing Bills (Sales Invoice)', values: [1000, 2500] }],
        };
      }
      return {};
    });

    render(<ChartWidget chartName="Outgoing Bills (Sales Invoice)" />);

    await waitFor(() => {
      expect(callMock).toHaveBeenCalledWith(
        'frappe.desk.doctype.dashboard_chart.dashboard_chart.get',
        {
          chart_name: 'Outgoing Bills (Sales Invoice)',
          refresh: 0,
          timespan: 'Last Year',
          time_interval: 'Monthly',
          filters: JSON.stringify([['Sales Invoice', 'docstatus', '=', 1]]),
        }
      );
    });
  });

  it('surfaces backend validation errors cleanly instead of hiding them behind No chart data available', async () => {
    callMock.mockImplementation(async (method: string) => {
      if (method === 'frappe.client.get') {
        return {
          name: 'Profit and Loss',
          chart_type: 'Report',
          report_name: 'Profit and Loss Statement',
          type: 'Bar',
          filters_json: '{"filter_based_on":"Fiscal Year"}',
          dynamic_filters_json: null,
        };
      }
      if (method === 'frappe.desk.query_report.get_script') {
        return { filters: [] };
      }
      if (method === 'frappe.desk.query_report.run') {
        throw new Error('Start Year and End Year are mandatory');
      }
      return {};
    });

    render(<ChartWidget chartName="Profit and Loss" />);

    expect(await screen.findByText('Start Year and End Year are mandatory')).toBeInTheDocument();
  });

  it('falls back to the first Company when Global Defaults is empty and evaluates datetime.add_months / tuple dynamic filters', async () => {
    callMock.mockImplementation(async (method: string, args: Record<string, unknown>) => {
      if (method === 'frappe.client.get_value' && args.doctype === 'Global Defaults') {
        return { default_company: null };
      }
      if (method === 'frappe.client.get_list' && args.doctype === 'Company') {
        return [{ name: 'vyogo tech' }];
      }
      if (method === 'frappe.client.get_list' && args.doctype === 'Fiscal Year') {
        return [{ name: '2026-2027' }];
      }
      return [];
    });

    const dictFilters = await resolveDynamicFilters(
      JSON.stringify({
        company: 'frappe.defaults.get_user_default("Company")',
        from_date: 'frappe.datetime.add_months("2026-12-08", -12)',
      })
    );
    expect(dictFilters).toEqual({
      company: 'vyogo tech',
      from_date: '2025-12-08',
    });

    const tupleFilters = await resolveDynamicFilterTuples(
      JSON.stringify([['Sales Invoice', 'company', '=', 'frappe.defaults.get_user_default("Company")']])
    );
    expect(tupleFilters).toEqual([['Sales Invoice', 'company', '=', 'vyogo tech']]);

    expect(
      getFilterTuples({
        document_type: 'Sales Invoice',
        filters_json: '[["Sales Invoice","docstatus","!=",2]]',
      })
    ).toEqual([['Sales Invoice', 'docstatus', '!=', 2]]);
  });
});
