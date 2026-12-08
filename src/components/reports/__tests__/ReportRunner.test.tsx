// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ReportRunner } from '../ReportRunner';
import { resetReportFilterCache } from '../../../lib/frappe/reportScript';

const { callMock, searchLinkMock, getMetaMock } = vi.hoisted(() => ({
  callMock: vi.fn(),
  searchLinkMock: vi.fn(),
  getMetaMock: vi.fn(),
}));

vi.mock('../../../lib/api/client', () => ({
  getFrappeClient: () => ({
    call: callMock,
    searchLink: searchLinkMock,
    getMeta: getMetaMock,
  }),
}));

vi.mock('../../../lib/frappe/dynamicFilters', () => ({
  getFrappeEvalContext: vi.fn().mockResolvedValue({
    defaultCompany: 'Acme Corp',
    currentFiscalYear: '2026-2027',
    fiscalYearStartDate: '2026-04-01',
    fiscalYearEndDate: '2027-03-31',
  }),
}));

describe('ReportRunner Link, Dynamic Link, MultiSelectList filters & clickable cell links', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetReportFilterCache();
  });

  it('renders searchable Link & MultiSelectList filter pickers with live get_data / get_query and clickable Link / Dynamic Link cells', async () => {
    const user = userEvent.setup();

    callMock.mockImplementation(async (method: string) => {
      if (method === 'frappe.desk.query_report.get_script') {
        return {
          script: `
            frappe.query_reports["General Ledger"] = {
              filters: [
                {
                  fieldname: "company",
                  label: __("Company"),
                  fieldtype: "Link",
                  options: "Company",
                  default: frappe.defaults.get_user_default("Company"),
                  reqd: 1,
                },
                {
                  fieldname: "account",
                  label: __("Account"),
                  fieldtype: "MultiSelectList",
                  options: "Account",
                  get_data: function (txt) {
                    return erpnext.utils.get_link_options("Account", txt, {
                      company: frappe.query_report.get_filter_value("company"),
                    });
                  },
                },
                {
                  fieldname: "party_type",
                  label: __("Party Type"),
                  fieldtype: "Select",
                  options: "\\nCustomer\\nSupplier",
                },
                {
                  fieldname: "party",
                  label: __("Party"),
                  fieldtype: "Dynamic Link",
                  options: "party_type",
                },
                {
                  fieldname: "categorize_by",
                  label: __("Categorize by"),
                  fieldtype: "Select",
                  options: [
                    "",
                    { label: __("Categorize by Voucher"), value: "Categorize by Voucher" },
                    { label: __("Categorize by Account"), value: "Categorize by Account" },
                  ],
                  default: "Categorize by Voucher",
                },
                { fieldname: "opt_1", label: __("Show Opening"), fieldtype: "Check", default: 1 },
                { fieldname: "opt_2", label: __("Show Cancelled"), fieldtype: "Check" },
                { fieldname: "opt_3", label: __("Show Remarks"), fieldtype: "Check" },
                { fieldname: "opt_4", label: __("Show Net"), fieldtype: "Check" },
                { fieldname: "opt_5", label: __("Show Credit"), fieldtype: "Check" },
              ],
            };
          `,
        };
      }
      if (method === 'frappe.desk.query_report.run') {
        return {
          columns: [
            { fieldname: 'account', label: 'Account', fieldtype: 'Link', options: 'Account' },
            { fieldname: 'voucher_type', label: 'Voucher Type', fieldtype: 'Data' },
            {
              fieldname: 'voucher_no',
              label: 'Voucher No',
              fieldtype: 'Dynamic Link',
              options: 'voucher_type',
            },
            'Debit:Currency:120',
          ],
          result: [
            {
              account: 'Debtors - AC',
              voucher_type: 'Sales Invoice',
              voucher_no: 'SINV-0001',
              Debit: 1500,
            },
          ],
        };
      }
      return {};
    });

    searchLinkMock.mockImplementation(async ({ doctype }: { doctype: string }) => {
      if (doctype === 'Company') return [{ value: 'Acme Corp' }, { value: 'Globex Inc' }];
      if (doctype === 'Account') return [{ value: 'Debtors - AC' }, { value: 'Cash - AC' }];
      return [];
    });

    render(
      <MemoryRouter>
        <ReportRunner reportName="General Ledger" />
      </MemoryRouter>
    );

    // 1. Report Link & Dynamic Link cells render as clickable links
    const accountLink = await screen.findByRole('link', { name: 'Debtors - AC' });
    expect(accountLink).toHaveAttribute('href', '/doctype/Account/Debtors%20-%20AC');

    const voucherLink = screen.getByRole('link', { name: 'SINV-0001' });
    expect(voucherLink).toHaveAttribute('href', '/doctype/Sales%20Invoice/SINV-0001');

    // 1b. Object-shaped Select options (`{ label, value }`) render default value cleanly
    expect(screen.getByRole('combobox', { name: 'Categorize by' })).toHaveTextContent(
      'Categorize by Voucher'
    );

    // 1c. >4 checkbox filters tuck cleanly under the compact "Options (1/5)" toggle
    const optionsToggle = screen.getByRole('button', { name: /Options \(1\/5\)/i });
    expect(screen.queryByLabelText('Show Cancelled')).not.toBeInTheDocument();
    await user.click(optionsToggle);
    expect(screen.getByLabelText('Show Cancelled')).toBeInTheDocument();

    // 2. Link filter (`Company`) opens a real searchable combobox picker and updates selection
    await user.click(screen.getByRole('combobox', { name: 'Company' }));
    const globexOption = await screen.findByRole('option', { name: 'Globex Inc' });
    await user.click(globexOption);

    // 3. MultiSelectList filter (`Account`) runs live `get_data` using the newly selected `Company`
    await user.click(screen.getByRole('combobox', { name: 'Account' }));
    await waitFor(() => {
      expect(searchLinkMock).toHaveBeenCalledWith({
        doctype: 'Account',
        txt: '',
        filters: { company: 'Globex Inc' },
      });
    });

    await user.click(await screen.findByRole('option', { name: 'Cash - AC' }));

    // 4. Running report sends selected Link string + MultiSelectList array
    callMock.mockClear();
    await user.click(screen.getByRole('button', { name: /Run Report/i }));

    await waitFor(() => {
      expect(callMock).toHaveBeenCalledWith(
        'frappe.desk.query_report.run',
        expect.objectContaining({
          report_name: 'General Ledger',
          filters: expect.objectContaining({
            company: 'Globex Inc',
            account: ['Cash - AC'],
          }),
        })
      );
    });
  });

  it('resolves erpnext.utils.get_fiscal_year(date, true) to [name, start_date, end_date] for Job Card Summary', async () => {
    callMock.mockImplementation(async (method: string, args?: Record<string, unknown>) => {
      if (method === 'frappe.client.get_value' && args?.doctype === 'Global Defaults') {
        return { default_company: 'vyogo tech' };
      }
      if (method === 'frappe.client.get_list' && args?.doctype === 'Fiscal Year') {
        return [{ name: '2026-2027', year_start_date: '2026-04-01', year_end_date: '2027-03-31' }];
      }
      if (method === 'frappe.desk.query_report.get_script') {
        return {
          filters: [],
          script: `
            frappe.query_reports["Job Card Summary"] = {
              filters: [
                { fieldname: "fiscal_year", label: "Fiscal Year", fieldtype: "Link", options: "Fiscal Year",
                  default: erpnext.utils.get_fiscal_year(frappe.datetime.get_today()) },
                { fieldname: "from_date", label: "From Posting Date", fieldtype: "Date",
                  default: erpnext.utils.get_fiscal_year(frappe.datetime.get_today(), true)[1], reqd: 1 },
                { fieldname: "to_date", label: "To Posting Date", fieldtype: "Date",
                  default: erpnext.utils.get_fiscal_year(frappe.datetime.get_today(), true)[2], reqd: 1 }
              ]
            };
          `,
        };
      }
      if (method === 'frappe.desk.query_report.run') {
        return { columns: [], result: [] };
      }
      return {};
    });

    render(
      <MemoryRouter>
        <ReportRunner reportName="Job Card Summary" />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(callMock).toHaveBeenCalledWith(
        'frappe.desk.query_report.run',
        expect.objectContaining({
          report_name: 'Job Card Summary',
          filters: expect.objectContaining({
            fiscal_year: '2026-2027',
            from_date: '2026-04-01',
            to_date: '2027-03-31',
          }),
        })
      );
    });
  });

  it('never executes a newly selected report with stale filters from the previous report', async () => {
    callMock.mockImplementation(async (method: string, args?: Record<string, unknown>) => {
      if (method === 'frappe.desk.query_report.get_script') {
        if (args?.report_name === 'Report A') {
          return {
            script: `
              frappe.query_reports["Report A"] = {
                filters: [{ fieldname: "company", label: "Company", fieldtype: "Link", options: "Company", default: "vyogo tech" }]
              };
            `,
          };
        }
        return {
          script: `
            frappe.query_reports["Production Planning Report"] = {
              filters: [
                { fieldname: "company", label: "Company", fieldtype: "Link", options: "Company", default: "vyogo tech" },
                { fieldname: "based_on", label: "Based On", fieldtype: "Select", options: ["Sales Order", "Work Order"], default: "Sales Order" },
                { fieldname: "order_by", label: "Order By", fieldtype: "Select", options: ["Delivery Date"], default: "Delivery Date" }
              ]
            };
          `,
        };
      }
      if (method === 'frappe.desk.query_report.run') {
        if (args?.report_name === 'Production Planning Report' && !(args.filters as Record<string, unknown>)?.based_on) {
          throw new Error("TypeError: expected string or bytes-like object, got 'NoneType'");
        }
        return { columns: [], result: [] };
      }
      return {};
    });

    const { rerender } = render(
      <MemoryRouter>
        <ReportRunner reportName="Report A" />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(callMock).toHaveBeenCalledWith(
        'frappe.desk.query_report.run',
        expect.objectContaining({ report_name: 'Report A' })
      );
    });

    callMock.mockClear();

    rerender(
      <MemoryRouter>
        <ReportRunner reportName="Production Planning Report" />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(callMock).toHaveBeenCalledWith(
        'frappe.desk.query_report.run',
        expect.objectContaining({
          report_name: 'Production Planning Report',
          filters: expect.objectContaining({
            company: 'vyogo tech',
            based_on: 'Sales Order',
            order_by: 'Delivery Date',
          }),
        })
      );
    });

    const pprCalls = callMock.mock.calls.filter(
      ([method, args]) =>
        method === 'frappe.desk.query_report.run' && args?.report_name === 'Production Planning Report'
    );
    expect(pprCalls).toHaveLength(1);
  });
});
