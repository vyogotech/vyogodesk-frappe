import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { BankingView } from '../BankingView';

const mockCall = vi.fn();
const mockGetList = vi.fn();
const mockSearchLink = vi.fn();

vi.mock('../../../lib/api/client', () => ({
  getFrappeClient: () => ({
    call: mockCall,
    getList: mockGetList,
    searchLink: mockSearchLink,
  }),
}));

const SAMPLE_BANK_ACCOUNTS = [
  {
    name: 'Main Bank Account - HDFC Bank',
    account_name: 'Main Bank Account',
    bank: 'HDFC Bank',
    account: 'Main Bank - vyg',
    bank_account_no: '50200018492011',
    company: 'vyogo tech',
    is_default: 1 as const,
    is_credit_card: 0 as const,
  },
];

const SAMPLE_TRANSACTIONS = [
  {
    name: 'ACC-BTN-2026-00001',
    date: '2026-12-01',
    deposit: 180000,
    withdrawal: 0,
    currency: 'INR',
    description: 'NEFT Receipt - Acme Corp',
    bank_account: 'Main Bank Account - HDFC Bank',
    company: 'vyogo tech',
    allocated_amount: 0,
    unallocated_amount: 180000,
    reference_number: 'UTR-ACME-001',
    party_type: 'Customer',
    party: 'Acme Corp',
    status: 'Unreconciled',
  },
  {
    name: 'ACC-BTN-2026-00002',
    date: '2026-12-02',
    deposit: 0,
    withdrawal: 95000,
    currency: 'INR',
    description: 'Vendor Payout - CloudStack Supplies',
    bank_account: 'Main Bank Account - HDFC Bank',
    company: 'vyogo tech',
    allocated_amount: 95000,
    unallocated_amount: 0,
    reference_number: 'UTR-CS-002',
    party_type: 'Supplier',
    party: 'CloudStack Supplies',
    status: 'Reconciled',
  },
];

const SAMPLE_VOUCHERS = [
  {
    rank: 4,
    doctype: 'Payment Entry',
    name: 'ACC-PAY-2026-00002',
    paid_amount: 180000,
    reference_no: 'UTR-ACME-001',
    reference_date: '2026-12-01',
    posting_date: '2026-12-01',
    party_type: 'Customer',
    party: 'Acme Corp',
    currency: 'INR',
  },
];

function setupDefaultMocks() {
  mockGetList.mockImplementation(({ doctype }: { doctype: string }) => {
    if (doctype === 'Company') {
      return Promise.resolve({
        rows: [{ name: 'vyogo tech', default_currency: 'INR' }],
        keys: ['name', 'default_currency'],
        totalCount: 1,
        hasMore: false,
      });
    }
    if (doctype === 'Fiscal Year') {
      return Promise.resolve({
        rows: [
          {
            name: '2026-2027',
            year_start_date: '2026-04-01',
            year_end_date: '2027-03-31',
          },
        ],
        keys: ['name', 'year_start_date', 'year_end_date'],
        totalCount: 1,
        hasMore: false,
      });
    }
    if (doctype === 'Bank Account') {
      return Promise.resolve({
        rows: SAMPLE_BANK_ACCOUNTS,
        keys: ['name'],
        totalCount: 1,
        hasMore: false,
      });
    }
    if (doctype === 'Account') {
      return Promise.resolve({
        rows: [{ name: 'Main Bank - vyg', account_currency: 'INR' }],
        keys: ['name', 'account_currency'],
        totalCount: 1,
        hasMore: false,
      });
    }
    if (doctype === 'Bank Account Balance') {
      return Promise.resolve({
        rows: [{ balance: 325000, date: '2026-12-09' }],
        keys: ['balance', 'date'],
        totalCount: 1,
        hasMore: false,
      });
    }
    return Promise.resolve({ rows: [], keys: [], totalCount: 0, hasMore: false });
  });

  mockCall.mockImplementation((method: string, args?: Record<string, unknown>) => {
    if (method === 'frappe.client.get_value') {
      return Promise.resolve({
        default_company: 'vyogo tech',
        current_fiscal_year: '2026-2027',
      });
    }
    if (method.endsWith('.get_account_balance')) {
      const tillDate = String(args?.till_date ?? '');
      // Opening balance (2026-03-31) vs closing balance
      return Promise.resolve(tillDate.startsWith('2026-03') ? 0 : 325000);
    }
    if (method.endsWith('.get_bank_transactions')) {
      return Promise.resolve(SAMPLE_TRANSACTIONS);
    }
    if (method.endsWith('.get_linked_payments')) {
      return Promise.resolve(SAMPLE_VOUCHERS);
    }
    if (method.endsWith('.reconcile_vouchers')) {
      return Promise.resolve({ ...SAMPLE_TRANSACTIONS[0], status: 'Reconciled', unallocated_amount: 0 });
    }
    if (method === 'frappe.desk.query_report.run') {
      return Promise.resolve({
        columns: [
          { fieldname: 'posting_date', label: 'Posting Date', fieldtype: 'Date' },
          { fieldname: 'payment_entry', label: 'Payment Entry', fieldtype: 'Link', options: 'Payment Entry' },
          { fieldname: 'debit', label: 'Debit', fieldtype: 'Currency' },
        ],
        result: [
          {
            posting_date: '2026-12-01',
            payment_entry: 'ACC-PAY-2026-00002',
            debit: 180000,
          },
        ],
      });
    }
    return Promise.resolve({});
  });
}

describe('BankingView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupDefaultMocks();
  });

  it('loads bank accounts, KPI balances, unreconciled queue, and matching vouchers', async () => {
    render(
      <MemoryRouter>
        <BankingView />
      </MemoryRouter>
    );

    expect(await screen.findByText('Main Bank Account')).toBeInTheDocument();
    expect(screen.getByText(/HDFC Bank · •••• 2011/)).toBeInTheDocument();

    // Unreconciled transaction and its matched Payment Entry voucher render
    expect(await screen.findByText('NEFT Receipt - Acme Corp')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'ACC-PAY-2026-00002' })).toBeInTheDocument();
    expect(screen.getByText('Exact match')).toBeInTheDocument();
    expect(screen.getByText('1 / 2 reconciled')).toBeInTheDocument();
  });

  it('reconciles a matching voucher via ERPNext reconcile_vouchers RPC', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <BankingView />
      </MemoryRouter>
    );

    await screen.findByRole('link', { name: 'ACC-PAY-2026-00002' });
    const matchBtn = screen.getByRole('button', { name: /^Match$/i });
    await user.click(matchBtn);

    await waitFor(() => {
      expect(mockCall).toHaveBeenCalledWith(
        'erpnext.accounts.doctype.bank_reconciliation_tool.bank_reconciliation_tool.reconcile_vouchers',
        {
          bank_transaction_name: 'ACC-BTN-2026-00001',
          vouchers: JSON.stringify([
            {
              payment_doctype: 'Payment Entry',
              payment_name: 'ACC-PAY-2026-00002',
              amount: 180000,
            },
          ]),
        }
      );
    });
  });

  it('switches to Bank Transactions and Bank Reconciliation Statement tabs', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <BankingView />
      </MemoryRouter>
    );

    await screen.findByText('Main Bank Account');

    // Switch to Bank Transactions tab
    await user.click(screen.getByRole('tab', { name: /Transactions/i }));
    const txTable = await screen.findByRole('table');
    expect(within(txTable).getByText('ACC-BTN-2026-00001')).toBeInTheDocument();
    expect(within(txTable).getByText('ACC-BTN-2026-00002')).toBeInTheDocument();

    // Switch to Bank Reconciliation Statement tab
    await user.click(screen.getByRole('tab', { name: /Reconciliation Statement/i }));
    await waitFor(() => {
      expect(mockCall).toHaveBeenCalledWith(
        'frappe.desk.query_report.run',
        expect.objectContaining({
          report_name: 'Bank Reconciliation Statement',
          filters: expect.objectContaining({
            company: 'vyogo tech',
            account: 'Main Bank - vyg',
          }),
        })
      );
    });
    expect(await screen.findByRole('link', { name: 'ACC-PAY-2026-00002' })).toBeInTheDocument();
  });

  it('shows empty state with Create Bank Account link when no company bank accounts exist', async () => {
    mockGetList.mockImplementation(({ doctype }: { doctype: string }) => {
      if (doctype === 'Company') {
        return Promise.resolve({
          rows: [{ name: 'vyogo tech', default_currency: 'INR' }],
          keys: ['name', 'default_currency'],
          totalCount: 1,
          hasMore: false,
        });
      }
      return Promise.resolve({ rows: [], keys: [], totalCount: 0, hasMore: false });
    });

    render(
      <MemoryRouter>
        <BankingView />
      </MemoryRouter>
    );

    expect(await screen.findByText('No company bank accounts configured')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Create Bank Account/i })).toHaveAttribute(
      'href',
      '/doctype/Bank%20Account/new'
    );
  });
});
