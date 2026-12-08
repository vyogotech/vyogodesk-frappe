// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { DashboardView } from '../DashboardView';

const callMock = vi.fn();
const getDocMock = vi.fn();

vi.mock('../../../lib/api/client', () => ({
  getFrappeClient: () => ({
    call: callMock,
    getDoc: getDocMock,
  }),
}));

vi.mock('../../../lib/frappe/dynamicFilters', () => ({
  resolveDynamicFilters: vi.fn(async () => ({ company: 'vyogo tech' })),
  resolveDynamicFilterTuples: vi.fn(async () => [
    ['Sales Invoice', 'company', '=', 'vyogo tech'],
  ]),
}));

describe('DashboardView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders permitted Number Cards and Charts via Frappe Desk APIs instead of the raw Dashboard form', async () => {
    callMock.mockImplementation(async (method: string, args?: Record<string, unknown>) => {
      if (method === 'frappe.client.get_list' && args?.doctype === 'Dashboard') {
        return [
          { name: 'Project', dashboard_name: 'Project', module: 'Projects', is_default: 0, is_standard: 1 },
          { name: 'Accounts', dashboard_name: 'Accounts', module: 'Accounts', is_default: 1, is_standard: 1 },
        ];
      }
      if (method === 'frappe.desk.doctype.dashboard.dashboard.get_permitted_cards') {
        return [{ name: 'card-1', card: 'Total Outgoing Bills' }];
      }
      if (method === 'frappe.desk.doctype.dashboard.dashboard.get_permitted_charts') {
        return [
          {
            name: 'chart-1',
            chart: 'Project Summary',
            width: 'Full',
            custom_options: '{"colors": ["#2563eb"]}',
          },
          {
            name: 'chart-2',
            chart: 'Outgoing Bills (Sales Invoice)',
            width: 'Half',
          },
        ];
      }
      if (method === 'frappe.desk.doctype.number_card.number_card.get_result') {
        return 12500;
      }
      if (method === 'frappe.client.get' && args?.doctype === 'Dashboard Chart') {
        if (args.name === 'Project Summary') {
          return {
            name: 'Project Summary',
            chart_type: 'Report',
            report_name: 'Project Summary',
            use_report_chart: 1,
            type: 'Bar',
            filters_json: '{"status":"Open"}',
          };
        }
        return {
          name: 'Outgoing Bills (Sales Invoice)',
          chart_type: 'Sum',
          document_type: 'Sales Invoice',
          type: 'Bar',
          filters_json: '[["Sales Invoice","docstatus","=",1]]',
          time_interval: 'Monthly',
        };
      }
      if (method === 'frappe.desk.query_report.run') {
        return {
          chart: {
            type: 'bar',
            barOptions: { stacked: true },
            data: {
              labels: ['PROJ-0001'],
              datasets: [{ name: 'Completed', values: [3] }],
            },
          },
        };
      }
      if (method === 'frappe.desk.doctype.dashboard_chart.dashboard_chart.get') {
        return {
          labels: ['Nov 2026', 'Dec 2026'],
          datasets: [{ name: 'Outgoing Bills (Sales Invoice)', values: [100, 250] }],
        };
      }
      return [];
    });

    getDocMock.mockResolvedValue({
      doc: {
        name: 'Total Outgoing Bills',
        label: 'Outgoing Bills (This Year)',
        type: 'Document Type',
        document_type: 'Sales Invoice',
        function: 'Sum',
        aggregate_function_based_on: 'base_net_total',
        filters_json: '[["Sales Invoice","docstatus","=",1]]',
        dynamic_filters_json: '[["Sales Invoice","company","=","frappe.defaults.get_user_default(\\"Company\\")"]]',
      },
    });

    render(
      <MemoryRouter initialEntries={['/dashboard/Project']}>
        <Routes>
          <Route path="/dashboard/:dashboardName" element={<DashboardView />} />
          <Route path="/doctype/Dashboard/:name" element={<div>Edit Dashboard Form</div>} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText('Project Dashboard')).toBeInTheDocument();
    expect(screen.getByText('Projects')).toBeInTheDocument();
    expect(await screen.findByText('Outgoing Bills (This Year)')).toBeInTheDocument();
    expect(await screen.findByText('12.5K')).toBeInTheDocument();
    expect(await screen.findByText('Project Summary')).toBeInTheDocument();
    expect(await screen.findByText('Outgoing Bills (Sales Invoice)')).toBeInTheDocument();

    // Must not render raw Dashboard DocType form fields
    expect(screen.queryByText('Is Default')).not.toBeInTheDocument();

    // Verify NumberCard resolved dynamic filters into tuple array
    const numberCardCall = callMock.mock.calls.find(
      ([method]) => method === 'frappe.desk.doctype.number_card.number_card.get_result'
    );
    expect(numberCardCall).toBeDefined();
    expect(JSON.parse(numberCardCall?.[1]?.filters as string)).toEqual([
      ['Sales Invoice', 'docstatus', '=', 1],
      ['Sales Invoice', 'company', '=', 'vyogo tech'],
    ]);

    // Verify Full vs Half grid span classes on charts
    const chartsSection = screen.getByLabelText('Dashboard Charts');
    const chartWrappers = Array.from(chartsSection.children);
    expect(chartWrappers[0].className).toContain('md:col-span-2');
    expect(chartWrappers[1].className).toContain('col-span-1');
    expect(chartWrappers[1].className).not.toContain('md:col-span-2');

    // Clicking Edit navigates to `/doctype/Dashboard/Project`
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /edit/i }));
    expect(await screen.findByText('Edit Dashboard Form')).toBeInTheDocument();
  });

  it('redirects `/dashboard` to the default Dashboard automatically', async () => {
    callMock.mockImplementation(async (method: string, args?: Record<string, unknown>) => {
      if (method === 'frappe.client.get_list' && args?.doctype === 'Dashboard') {
        return [
          { name: 'Buying', dashboard_name: 'Buying', is_default: 0 },
          { name: 'Accounts', dashboard_name: 'Accounts', is_default: 1 },
        ];
      }
      if (method === 'frappe.desk.doctype.dashboard.dashboard.get_permitted_cards') return [];
      if (method === 'frappe.desk.doctype.dashboard.dashboard.get_permitted_charts') return [];
      return [];
    });

    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <Routes>
          <Route path="/dashboard" element={<DashboardView />} />
          <Route path="/dashboard/:dashboardName" element={<DashboardView />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Accounts Dashboard')).toBeInTheDocument();
    });
  });
});
