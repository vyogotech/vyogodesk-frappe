// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { z } from 'zod';
import { createComponentImplementation } from '@a2ui/react';
import type { ActionPayload, ProcessableMessage } from '@a2ui/web_core';
import { CommonSchemas } from '@a2ui/web_core/v1_0';
import { A2uiSurfaceRenderer } from '../A2uiSurfaceRenderer';
import { AIChatBar } from '../../AIChatBar';
import { AiRegistry, type AIChatTransport } from '../../../core/registry/AiRegistry';
import { createExtensionHost } from '../../../core/registry/ExtensionHost';
import {
  BASIC_A2UI_V1_CATALOG_ID,
  FRAPPE_A2UI_CATALOG_ID,
  adaptFrappeSseEventToA2ui,
  buildDocDraftA2uiMessages,
  parseA2uiJsonl,
} from '../../../lib/ai/a2uiAdapters';
import { useUIStore } from '../../../store/uiStore';

vi.mock('../../../hooks/use-mobile', () => ({
  useIsMobile: () => false,
}));

const LocationProbe = () => {
  const loc = useLocation();
  const state = loc.state as { prefill?: Record<string, unknown> } | null;
  return (
    <div>
      <span data-testid="location-path">{loc.pathname}</span>
      <span data-testid="location-prefill">{JSON.stringify(state?.prefill ?? null)}</span>
    </div>
  );
};

beforeEach(() => {
  vi.clearAllMocks();
  AiRegistry.clear();
  useUIStore.setState({
    aiMode: 'panel',
    lastActiveAiMode: 'panel',
    aiModeUserSet: true,
  });
});

afterEach(() => {
  cleanup();
  AiRegistry.clear();
});

describe('A2uiSurfaceRenderer & Shadcn/Frappe A2UI Catalog', () => {
  it('renders standard A2UI v1.0 basic catalog with two-way data binding and resolved action context', async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();

    const messages: ProcessableMessage[] = [
      {
        version: '1.0',
        createSurface: {
          surfaceId: 'invoice-wizard',
          catalogId: BASIC_A2UI_V1_CATALOG_ID,
        },
      },
      {
        version: '1.0',
        updateComponents: {
          surfaceId: 'invoice-wizard',
          components: [
            { id: 'root', component: 'Card', child: 'layout' },
            {
              id: 'layout',
              component: 'Column',
              children: ['heading', 'customer_input', 'urgent_toggle', 'submit_btn'],
            },
            { id: 'heading', component: 'Text', text: { '@path': '/title' } },
            {
              id: 'customer_input',
              component: 'TextField',
              label: 'Customer',
              value: { '@path': '/form/customer' },
              placeholder: 'Enter customer',
            },
            {
              id: 'urgent_toggle',
              component: 'CheckBox',
              label: 'Mark urgent',
              value: { '@path': '/form/urgent' },
            },
            {
              id: 'submit_btn',
              component: 'Button',
              variant: 'primary',
              child: 'submit_text',
              action: {
                event: {
                  name: 'submit_invoice',
                  context: {
                    customer: { '@path': '/form/customer' },
                    urgent: { '@path': '/form/urgent' },
                  },
                },
              },
            },
            { id: 'submit_text', component: 'Text', text: 'Create Invoice', variant: 'caption' },
          ],
        },
      },
      {
        version: '1.0',
        updateDataModel: {
          surfaceId: 'invoice-wizard',
          path: '/',
          value: {
            title: 'Quick Invoice Builder',
            form: {
              customer: 'Acme',
              urgent: false,
            },
          },
        },
      },
    ];

    render(<A2uiSurfaceRenderer messages={messages} onAction={onAction} />);

    expect(await screen.findByText('Quick Invoice Builder')).toBeInTheDocument();

    const customerInput = screen.getByLabelText('Customer');
    expect(customerInput).toHaveValue('Acme');

    // Two-way bind: edit TextField and toggle CheckBox
    await user.clear(customerInput);
    await user.type(customerInput, 'Globex Ltd');
    await user.click(screen.getByLabelText('Mark urgent'));

    // Trigger A2UI button action and verify resolved context reflects updated DataModel
    await user.click(screen.getByRole('button', { name: 'Create Invoice' }));

    await waitFor(() => {
      expect(onAction).toHaveBeenCalledWith(
        expect.objectContaining<Partial<ActionPayload>>({
          name: 'submit_invoice',
          surfaceId: 'invoice-wizard',
          context: {
            customer: 'Globex Ltd',
            urgent: true,
          },
        })
      );
    });
  });

  it('renders FrappeDraftPreview and navigates to the new DocType route with prefill on action click', async () => {
    const user = userEvent.setup();
    const messages = buildDocDraftA2uiMessages(
      'draft-1',
      'Sales Invoice',
      { customer: 'Acme Corp', due_date: '2026-12-20' },
      'Create invoice for Acme Corp'
    );

    render(
      <React.StrictMode>
        <MemoryRouter initialEntries={['/']}>
          <Routes>
            <Route
              path="*"
              element={
                <>
                  <LocationProbe />
                  <A2uiSurfaceRenderer messages={messages} surfaceId="draft-1" />
                </>
              }
            />
          </Routes>
        </MemoryRouter>
      </React.StrictMode>
    );

    expect(await screen.findByText('New Sales Invoice')).toBeInTheDocument();
    expect(screen.getByText('Acme Corp')).toBeInTheDocument();
    expect(screen.getByText('2026-12-20')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /open draft form/i }));

    await waitFor(() => {
      expect(screen.getByTestId('location-path')).toHaveTextContent('/doctype/Sales%20Invoice/new');
      expect(screen.getByTestId('location-prefill')).toHaveTextContent(
        JSON.stringify({ customer: 'Acme Corp', due_date: '2026-12-20' })
      );
    });
  });

  it('incrementally applies streamed A2UI messages to an active surface', async () => {
    const initial: ProcessableMessage[] = [
      {
        version: '1.0',
        createSurface: {
          surfaceId: 'stream-1',
          catalogId: BASIC_A2UI_V1_CATALOG_ID,
        },
      },
      {
        version: '1.0',
        updateComponents: {
          surfaceId: 'stream-1',
          components: [{ id: 'root', component: 'Text', text: { '@path': '/status' } }],
        },
      },
      {
        version: '1.0',
        updateDataModel: {
          surfaceId: 'stream-1',
          path: '/',
          value: { status: 'Loading metrics…' },
        },
      },
    ];

    const { rerender } = render(<A2uiSurfaceRenderer messages={initial} />);
    expect(await screen.findByText('Loading metrics…')).toBeInTheDocument();

    const streamed: ProcessableMessage[] = [
      ...initial,
      {
        version: '1.0',
        updateDataModel: {
          surfaceId: 'stream-1',
          path: '/status',
          value: 'Revenue up 18% this quarter',
        },
      },
    ];

    rerender(<A2uiSurfaceRenderer messages={streamed} />);
    expect(await screen.findByText('Revenue up 18% this quarter')).toBeInTheDocument();
  });

  it('renders custom components registered by extensions via ExtensionHost.ai.registerComponent', async () => {
    const MetricTileApi = {
      name: 'ExtensionMetricTile',
      schema: z.object({
        title: CommonSchemas.DynamicString,
        metric: CommonSchemas.DynamicString,
      }),
    };
    const MetricTile = createComponentImplementation(MetricTileApi, ({ props }) => (
      <div data-testid="extension-metric-tile">
        <span>{props.title}</span>
        <strong>{props.metric}</strong>
      </div>
    ));

    const host = createExtensionHost('analytics-ext');
    const dispose = host.ai.registerComponent(MetricTile);

    const messages: ProcessableMessage[] = [
      {
        version: '1.0',
        createSurface: {
          surfaceId: 'ext-surface',
          catalogId: FRAPPE_A2UI_CATALOG_ID,
        },
      },
      {
        version: '1.0',
        updateComponents: {
          surfaceId: 'ext-surface',
          components: [
            {
              id: 'root',
              component: 'ExtensionMetricTile',
              title: 'Open Invoices',
              metric: '$42,500',
            },
          ],
        },
      },
    ];

    const { unmount } = render(<A2uiSurfaceRenderer messages={messages} />);

    const tile = await screen.findByTestId('extension-metric-tile');
    expect(tile).toHaveTextContent('Open Invoices');
    expect(tile).toHaveTextContent('$42,500');

    unmount();
    dispose();
  });

  it('blocks external/javascript URLs on frappe.navigate actions for safety', async () => {
    const user = userEvent.setup();
    const messages: ProcessableMessage[] = [
      {
        version: '1.0',
        createSurface: {
          surfaceId: 'sec-surface',
          catalogId: BASIC_A2UI_V1_CATALOG_ID,
        },
      },
      {
        version: '1.0',
        updateComponents: {
          surfaceId: 'sec-surface',
          components: [
            {
              id: 'root',
              component: 'Button',
              child: 'lbl',
              action: {
                event: {
                  name: 'frappe.navigate',
                  context: { route: '//evil.example/phish' },
                },
              },
            },
            { id: 'lbl', component: 'Text', text: 'Unsafe Nav' },
          ],
        },
      },
    ];

    render(
      <MemoryRouter initialEntries={['/workspace/Home']}>
        <Routes>
          <Route
            path="*"
            element={
              <>
                <LocationProbe />
                <A2uiSurfaceRenderer messages={messages} />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    );

    await user.click(await screen.findByRole('button', { name: 'Unsafe Nav' }));
    expect(screen.getByTestId('location-path')).toHaveTextContent('/workspace/Home');
  });
});

describe('A2UI Adapters & Frappe AI SSE Compatibility', () => {
  it('parses single JSON, arrays, and SSE data: JSONL streams cleanly', () => {
    const stream = [
      'event: message',
      'data: {"version":"1.0","createSurface":{"surfaceId":"s1","catalogId":"https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json"}}',
      'not json prose',
      'data: {"version":"1.0","updateDataModel":{"surfaceId":"s1","path":"/","value":{"x":1}}}',
      'data: [DONE]',
    ].join('\n');

    const parsed = parseA2uiJsonl(stream);
    expect(parsed).toHaveLength(2);
    expect('createSurface' in parsed[0]).toBe(true);
    expect('updateDataModel' in parsed[1]).toBe(true);
  });

  it('adapts frappe-ai-agent tool_confirm SSE event into an interactive A2UI confirmation card', async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();

    const messages = adaptFrappeSseEventToA2ui(
      {
        type: 'tool_confirm',
        id: 'call-99',
        name: 'submit_sales_invoice',
        risk: 'high',
        arguments: { name: 'SINV-009', total: 1200 },
      },
      'confirm-99'
    );

    render(<A2uiSurfaceRenderer messages={messages} onAction={onAction} />);

    expect(await screen.findByText('Confirm action: Submit Sales Invoice')).toBeInTheDocument();
    expect(screen.getByText('Risk: high')).toBeInTheDocument();
    expect(screen.getByText('SINV-009')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Approve & Run' }));

    await waitFor(() => {
      expect(onAction).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'frappe.tool_confirm',
          context: expect.objectContaining({
            id: 'call-99',
            name: 'submit_sales_invoice',
            approved: true,
          }),
        })
      );
    });
  });
});

describe('AIChatBar A2UI Transport End-to-End', () => {
  it('streams A2UI surfaces from a registered transport and round-trips actions back to update the surface', async () => {
    const user = userEvent.setup();
    const sendActionMock = vi.fn();

    const mockTransport: AIChatTransport = {
      async sendPrompt(prompt) {
        return {
          summary: `Found matching record for "${prompt}"`,
          surfaceId: 'search-res-1',
          a2uiMessages: [
            {
              version: '1.0',
              createSurface: {
                surfaceId: 'search-res-1',
                catalogId: FRAPPE_A2UI_CATALOG_ID,
              },
            },
            {
              version: '1.0',
              updateComponents: {
                surfaceId: 'search-res-1',
                components: [
                  { id: 'root', component: 'Column', children: ['doc_card', 'confirm_btn'] },
                  {
                    id: 'doc_card',
                    component: 'FrappeDocCard',
                    doctype: 'Customer',
                    docname: 'CUST-001',
                    title: 'Acme Corp',
                    status: { '@path': '/status' },
                    indicator: 'green',
                    onOpen: {
                      event: {
                        name: 'frappe.open_doc',
                        context: { doctype: 'Customer', name: 'CUST-001' },
                      },
                    },
                  },
                  {
                    id: 'confirm_btn',
                    component: 'Button',
                    variant: 'primary',
                    child: 'confirm_lbl',
                    action: {
                      event: {
                        name: 'verify_customer',
                        context: { docname: 'CUST-001' },
                      },
                    },
                  },
                  { id: 'confirm_lbl', component: 'Text', text: 'Mark Verified', variant: 'caption' },
                ],
              },
            },
            {
              version: '1.0',
              updateDataModel: {
                surfaceId: 'search-res-1',
                path: '/',
                value: { status: 'Pending' },
              },
            },
          ],
        };
      },
      async sendAction(action) {
        sendActionMock(action);
        if (action.name === 'verify_customer') {
          return {
            a2uiMessages: [
              {
                version: '1.0',
                updateDataModel: {
                  surfaceId: action.surfaceId,
                  path: '/status',
                  value: 'Verified',
                },
              },
            ],
          };
        }
      },
    };

    AiRegistry.setTransport(mockTransport);

    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route
            path="*"
            element={
              <>
                <LocationProbe />
                <AIChatBar mode="panel" />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    );

    await user.type(screen.getByLabelText('Ask AI Assistant'), 'Find Acme{Enter}');

    // A2UI FrappeDocCard renders via lazy A2uiSurfaceRenderer
    expect(await screen.findByText('Acme Corp')).toBeInTheDocument();
    expect(screen.getByText('Pending')).toBeInTheDocument();

    // Clicking A2UI action round-trips to transport.sendAction and updates DataModel live
    await user.click(screen.getByRole('button', { name: 'Mark Verified' }));

    await waitFor(() => {
      expect(sendActionMock).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'verify_customer',
          context: { docname: 'CUST-001' },
        })
      );
      expect(screen.getByText('Verified')).toBeInTheDocument();
    });

    // Clicking built-in Open Customer button navigates cleanly
    await user.click(screen.getByRole('button', { name: /open customer/i }));
    await waitFor(() => {
      expect(screen.getByTestId('location-path')).toHaveTextContent('/doctype/Customer/CUST-001');
    });
  });
});
