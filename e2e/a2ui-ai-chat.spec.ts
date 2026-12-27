import fs from 'node:fs';
import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { BENCH_ORIGIN } from '../playwright.config';
import {
  installMockFrappeAi,
  type MockFrappeAiController,
  type MockStartStreamRequest,
} from './helpers/mockFrappeAi';

const FRAPPE_A2UI_CATALOG_ID = 'https://vyogo.dev/a2ui/frappe/v1/catalog.json';

async function maybeScreenshot(page: Page, filename: string): Promise<void> {
  const dir = process.env.A2UI_SCREENSHOT_DIR;
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, filename) });
}

async function loginAndOpenAiPanel(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByPlaceholder('https://your-instance.erpnext.com').fill(BENCH_ORIGIN);
  await page.getByPlaceholder('Enter your username').fill('Administrator');
  await page.getByPlaceholder('••••••••').fill('admin');
  await page.getByRole('button', { name: /sign in/i }).click();

  await expect(page).toHaveURL(/\/my-day/, { timeout: 20_000 });
  await page.getByRole('button', { name: 'Toggle AI Assistant' }).click();
  await expect(page.getByTestId('ai-assistant-panel')).toBeVisible({ timeout: 10_000 });
}

async function waitForMockedTransportReady(page: Page): Promise<void> {
  // autoConnectFrappeAiTransport() probes frappe_ai.api.get_settings then loads models.
  await expect(page.getByRole('button', { name: 'Conversation history' })).toBeVisible({
    timeout: 15_000,
  });
}

async function submitAiPrompt(page: Page, prompt: string): Promise<void> {
  const input = page.getByLabel('Ask AI Assistant');
  await input.fill(prompt);
  await page.getByRole('button', { name: 'Send AI prompt' }).click();
}

test.describe('A2UI AI chat (mocked LLM over live SNE)', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('streams KPI, chart, table, and doc card surfaces and navigates on action click', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await installMockFrappeAi(page, {
      onTurn: async (req: MockStartStreamRequest, controller: MockFrappeAiController) => {
        const text = (req.message ?? '').toLowerCase();
        if (text.startsWith('list top overdue')) {
          await controller.emitEvents(req.session_id, [
            {
              type: 'content',
              text: 'Found 3 overdue invoices and highlighted your primary account contact:',
            },
            {
              type: 'content_block',
              block: {
                type: 'table',
                title: 'Overdue Sales Invoices',
                columns: [
                  { key: 'invoice', label: 'Invoice' },
                  { key: 'customer', label: 'Customer' },
                  { key: 'outstanding', label: 'Outstanding', format: 'currency' },
                ],
                rows: [
                  {
                    values: {
                      invoice: 'SINV-2026-0042',
                      customer: 'Globex Pty Ltd',
                      outstanding: 18400,
                    },
                  },
                  {
                    values: {
                      invoice: 'SINV-2026-0039',
                      customer: 'Acme Hardware',
                      outstanding: 9650,
                    },
                  },
                  {
                    values: {
                      invoice: 'SINV-2026-0031',
                      customer: 'Northwind Studio',
                      outstanding: 6150,
                    },
                  },
                ],
              },
            },
            {
              type: 'content_block',
              block: {
                doctype: 'User',
                name: 'Administrator',
                title: 'Administrator',
                status: 'Active',
                indicator: 'green',
                subtitle: 'System Manager',
              },
            },
            {
              type: 'done',
              tools_called: ['list_overdue_invoices', 'get_doc'],
              data_quality: 'high',
              timestamp: '2026-12-27T09:30:05Z',
            },
          ]);
          return;
        }

        await controller.emitEvents(req.session_id, [
          {
            type: 'content',
            text: 'Here is your Q4 revenue and receivables snapshot from ERPNext:',
          },
          {
            type: 'content_block',
            block: {
              type: 'kpi',
              metrics: [
                {
                  label: 'Q4 Revenue',
                  value: 482500,
                  format: 'currency',
                  trend: 'up',
                  trendValue: '+18.4%',
                },
                {
                  label: 'Overdue AR',
                  value: 34200,
                  format: 'currency',
                  trend: 'down',
                  trendValue: '-12.1%',
                },
              ],
            },
          },
          {
            type: 'content_block',
            block: {
              type: 'chart',
              chart_type: 'bar',
              title: 'Monthly Revenue (AUD)',
              data: {
                labels: ['Oct', 'Nov', 'Dec'],
                datasets: [
                  { name: 'Billed', values: [142000, 164500, 176000] },
                  { name: 'Collected', values: [138000, 152000, 158300] },
                ],
              },
              options: { format: 'currency', currency: 'AUD' },
            },
          },
          {
            type: 'done',
            tools_called: ['get_revenue_summary'],
            data_quality: 'high',
            timestamp: '2026-12-27T09:30:00Z',
          },
        ]);
      },
    });

    await loginAndOpenAiPanel(page);
    await waitForMockedTransportReady(page);

    await submitAiPrompt(page, 'Show Q4 revenue KPIs, monthly trend chart, and overdue invoices');
    const kpiGrid = page.getByTestId('a2ui-frappe-kpi-grid');
    await expect(kpiGrid).toBeVisible({ timeout: 15_000 });
    await expect(kpiGrid).toContainText('Q4 Revenue');
    await expect(kpiGrid).toContainText('+18.4%');
    const chartCard = page.getByTestId('a2ui-frappe-chart');
    await expect(chartCard).toBeVisible({ timeout: 10_000 });
    await expect(chartCard).toContainText('Monthly Revenue (AUD)');
    await page.waitForTimeout(250);
    await maybeScreenshot(page, '01-a2ui-panel-kpi-chart.png');

    await submitAiPrompt(page, 'List top overdue invoices and highlight the highest one');
    const table = page.getByTestId('a2ui-frappe-table');
    await expect(table).toBeVisible({ timeout: 15_000 });
    await expect(table).toContainText('SINV-2026-0042');
    const openUserBtn = page.getByRole('button', { name: /open user/i });
    await expect(openUserBtn).toBeVisible({ timeout: 10_000 });
    await openUserBtn.scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    await maybeScreenshot(page, '02-a2ui-table-and-doc-card.png');

    await openUserBtn.click();
    await expect(page).toHaveURL(/\/doctype\/User\/Administrator/, { timeout: 15_000 });
    expect(pageErrors).toEqual([]);
  });

  test('round-trips interactive tool_confirm approval and renders execution status list', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    const mock = await installMockFrappeAi(page, {
      onTurn: async (req: MockStartStreamRequest, controller: MockFrappeAiController) => {
        if (req.confirmation) {
          await controller.emitEvents(req.session_id, [
            {
              type: 'content',
              text: 'Submitted SINV-2026-0042 and posted GL entries.',
            },
            {
              type: 'content_block',
              block: {
                type: 'status_list',
                title: 'Execution Result',
                items: [
                  {
                    label: 'SINV-2026-0042 — Globex Pty Ltd',
                    status: 'Submitted',
                    color: 'green',
                  },
                  {
                    label: 'GL Entry Posting',
                    status: 'Completed',
                    color: 'green',
                  },
                ],
              },
            },
            {
              type: 'done',
              tools_called: ['submit_sales_invoice'],
              data_quality: 'high',
              timestamp: '2026-12-27T09:31:00Z',
            },
          ]);
          return;
        }

        await controller.emitEvents(req.session_id, [
          {
            type: 'content',
            text: 'Submitting an invoice posts accounting entries. Please confirm:',
          },
          {
            type: 'tool_confirm',
            id: 'call-42',
            name: 'submit_sales_invoice',
            risk: 'high',
            arguments: {
              name: 'SINV-2026-0042',
              customer: 'Globex Pty Ltd',
              grand_total: 12450,
            },
          },
          {
            type: 'done',
            tools_called: [],
            data_quality: 'high',
            timestamp: '2026-12-27T09:30:45Z',
          },
        ]);
      },
    });

    await loginAndOpenAiPanel(page);
    await waitForMockedTransportReady(page);

    await submitAiPrompt(page, 'Submit Sales Invoice SINV-2026-0042');
    await expect(page.getByText('Confirm action: Submit Sales Invoice')).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText('Risk: high')).toBeVisible();
    await expect(page.getByText('SINV-2026-0042').first()).toBeVisible();
    const approveBtn = page.getByRole('button', { name: 'Approve & Run' });
    await expect(approveBtn).toBeVisible();
    await page.waitForTimeout(250);
    await maybeScreenshot(page, '03-a2ui-tool-confirm.png');

    await approveBtn.click();
    const statusList = page.getByTestId('a2ui-frappe-status-list');
    await expect(statusList).toBeVisible({ timeout: 15_000 });
    await expect(statusList).toContainText('Execution Result');
    await expect(statusList).toContainText('Submitted');
    await statusList.scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    await maybeScreenshot(page, '04-a2ui-tool-approved.png');

    const confirmReq = mock.recordedRequests.find((r) => Boolean(r.confirmation));
    expect(confirmReq).toBeTruthy();
    const parsedConfirmation = JSON.parse(confirmReq?.confirmation ?? '{}') as {
      tool?: string;
      arguments?: { name?: string };
    };
    expect(parsedConfirmation.tool).toBe('submit_sales_invoice');
    expect(parsedConfirmation.arguments?.name).toBe('SINV-2026-0042');
    expect(pageErrors).toEqual([]);
  });

  test('renders FrappeDraftPreview and prefills the live SNE ToDo form', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    const draftText = 'Reconcile Q4 GST ledger before BAS filing.';

    await installMockFrappeAi(page, {
      onTurn: async (req: MockStartStreamRequest, controller: MockFrappeAiController) => {
        const surfaceId = 'draft-todo-1';
        await controller.emitEvents(req.session_id, [
          {
            type: 'content',
            text: 'Prepared a draft ToDo ready for review:',
          },
          {
            version: '1.0',
            createSurface: {
              surfaceId,
              catalogId: FRAPPE_A2UI_CATALOG_ID,
            },
          },
          {
            version: '1.0',
            updateComponents: {
              surfaceId,
              components: [
                {
                  id: 'root',
                  component: 'FrappeDraftPreview',
                  doctype: { '@path': '/doctype' },
                  summary: { '@path': '/summary' },
                  fields: { '@path': '/fields' },
                  actionLabel: 'Open Draft Form',
                  onOpenForm: {
                    event: {
                      name: 'frappe.open_draft',
                      context: {
                        doctype: { '@path': '/doctype' },
                        prefill: { '@path': '/prefill' },
                      },
                    },
                  },
                },
              ],
            },
          },
          {
            version: '1.0',
            updateDataModel: {
              surfaceId,
              path: '/',
              value: {
                doctype: 'ToDo',
                summary: 'Drafted a high-priority ToDo from your prompt.',
                fields: [
                  { label: 'Priority', value: 'High' },
                  { label: 'Status', value: 'Open' },
                  { label: 'Description', value: draftText },
                ],
                prefill: {
                  description: `<p>${draftText}</p>`,
                  priority: 'High',
                  status: 'Open',
                },
              },
            },
          },
          {
            type: 'done',
            tools_called: ['draft_document'],
            data_quality: 'high',
            timestamp: '2026-12-27T09:32:00Z',
          },
        ]);
      },
    });

    await loginAndOpenAiPanel(page);
    await waitForMockedTransportReady(page);

    await submitAiPrompt(page, 'Draft a high-priority ToDo to reconcile Q4 GST');
    await expect(page.getByText('New ToDo')).toBeVisible({ timeout: 15_000 });
    const openDraftBtn = page.getByRole('button', { name: /open draft form/i });
    await expect(openDraftBtn).toBeVisible();

    await openDraftBtn.click();
    await expect(page).toHaveURL(/\/doctype\/ToDo\/new/, { timeout: 15_000 });
    const descBox = page.getByRole('textbox', { name: /enter description/i });
    await expect(descBox).toBeVisible({ timeout: 15_000 });
    await expect(descBox).toContainText(draftText);
    await page.waitForTimeout(250);
    await maybeScreenshot(page, '05-a2ui-draft-prefill-form.png');
    expect(pageErrors).toEqual([]);
  });

  test('loads conversation history and switches between floating and sidebar layout modes', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await installMockFrappeAi(page, {
      onTurn: async (req: MockStartStreamRequest, controller: MockFrappeAiController) => {
        await controller.emitEvents(req.session_id, [
          { type: 'content', text: 'Acknowledged.' },
          {
            type: 'done',
            tools_called: [],
            data_quality: 'high',
            timestamp: '2026-12-27T09:33:00Z',
          },
        ]);
      },
    });

    await loginAndOpenAiPanel(page);
    await waitForMockedTransportReady(page);
    await expect(page.getByRole('link', { name: 'Home' }).first()).toBeVisible({ timeout: 10_000 }).catch(() => {});

    await page.getByRole('button', { name: 'Conversation history' }).click();
    await expect(page.getByText('Q4 Revenue & Receivables')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('Pending Purchase Approvals')).toBeVisible();
    await page.getByRole('button', { name: 'Pending Purchase Approvals' }).click();

    const statusList = page.getByTestId('a2ui-frappe-status-list');
    await expect(statusList).toBeVisible({ timeout: 15_000 });
    await expect(statusList).toContainText('Approval Queue');

    await page.getByRole('button', { name: 'AI Assistant layout' }).click();
    await page.getByRole('menuitem', { name: 'Floating bar' }).click();
    await expect(page.getByTestId('ai-assistant-floating')).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(250);
    await maybeScreenshot(page, '06-a2ui-floating-bar.png');

    await page.getByRole('button', { name: 'AI Assistant layout' }).click();
    await page.getByRole('menuitem', { name: 'Dock in sidebar' }).click();
    await expect(page.getByTestId('ai-assistant-sidebar')).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(250);
    await maybeScreenshot(page, '07-a2ui-sidebar-mode.png');

    expect(pageErrors).toEqual([]);
  });
});
