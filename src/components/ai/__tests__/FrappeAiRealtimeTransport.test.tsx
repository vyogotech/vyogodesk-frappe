import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AIChatBar } from '../../AIChatBar';
import { AiRegistry } from '../../../core/registry/AiRegistry';
import {
  autoConnectFrappeAiTransport,
  createFrappeAiRealtimeTransport,
  type RealtimeSocketLike,
} from '../../../lib/ai/frappeAiTransport';
import { useUIStore } from '../../../store/uiStore';

class FakeRealtimeSocket implements RealtimeSocketLike {
  connected = true;
  private listeners = new Map<string, Set<(payload: unknown) => void>>();

  on(event: string, listener: (payload: unknown) => void): this {
    const set = this.listeners.get(event) ?? new Set<(payload: unknown) => void>();
    set.add(listener);
    this.listeners.set(event, set);
    return this;
  }

  off(event: string, listener: (payload: unknown) => void): this {
    this.listeners.get(event)?.delete(listener);
    return this;
  }

  once(event: string, listener: () => void): this {
    const wrapped = () => {
      this.off(event, wrapped);
      listener();
    };
    return this.on(event, wrapped);
  }

  emit(event: string, payload: unknown): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const listener of Array.from(set)) {
      listener(payload);
    }
  }

  listenerCount(event: string): number {
    return this.listeners.get(event)?.size ?? 0;
  }
}

const LocationProbe = () => {
  const loc = useLocation();
  return <div data-testid="location-path">{loc.pathname}</div>;
};

describe('createFrappeAiRealtimeTransport & A2UI block rendering', () => {
  beforeEach(() => {
    AiRegistry.clear();
    localStorage.clear();
    useUIStore.setState({ aiMode: 'panel', aiModeUserSet: true, aiModel: 'vyogo-coder-25B' });
  });

  afterEach(() => {
    AiRegistry.clear();
    vi.restoreAllMocks();
  });

  it('streams text + table/kpi/status_list/chart blocks via frappe_ai realtime and navigates on row click', async () => {
    const user = userEvent.setup();
    const socket = new FakeRealtimeSocket();
    const callMock = vi.fn(async (method: string, params?: Record<string, unknown>) => {
      if (method === 'frappe_ai.api.chat.get_models') {
        return {
          default: 'vyogo-coder-25B',
          models: [
            { id: 'vyogo-coder-25B', label: 'vyogo-coder-25B', provider: 'Vyogo AI', default: true },
          ],
        };
      }
      if (method === 'frappe_ai.api.chat.start_stream') {
        const sessionId = String(params?.session_id ?? 'sess-1');
        // Verify listener was subscribed BEFORE start_stream ran
        expect(socket.listenerCount(`frappe_ai:chunk:${sessionId}`)).toBe(1);

        queueMicrotask(() => {
          act(() => {
            socket.emit(`frappe_ai:chunk:${sessionId}`, { type: 'session', id: sessionId });
            socket.emit(`frappe_ai:chunk:${sessionId}`, {
              type: 'content',
              text: 'Here is your Q3 revenue breakdown.',
            });
            socket.emit(`frappe_ai:chunk:${sessionId}`, {
              type: 'content_block',
              block: {
                type: 'kpi',
                metrics: [
                  { label: 'Total Revenue', value: 125000, format: 'currency', trend: 'up', trend_value: '+14%' },
                  { label: 'Open Invoices', value: 7, format: 'number', trend: 'flat', trend_value: '0%' },
                ],
              },
            });
            socket.emit(`frappe_ai:chunk:${sessionId}`, {
              type: 'content_block',
              block: {
                type: 'table',
                title: 'Unpaid Invoices',
                columns: [
                  { key: 'name', label: 'Invoice', format: 'text' },
                  { key: 'customer', label: 'Customer', format: 'text' },
                  { key: 'amount', label: 'Amount', format: 'currency' },
                ],
                rows: [
                  {
                    values: { name: 'SINV-0001', customer: 'Acme Corp', amount: 4200 },
                    route: { doctype: 'Sales Invoice', name: 'SINV-0001' },
                  },
                  {
                    values: { name: 'SINV-0002', customer: 'Beta LLC', amount: 1800 },
                    route: { doctype: 'Sales Invoice', name: 'SINV-0002' },
                  },
                ],
              },
            });
            socket.emit(`frappe_ai:chunk:${sessionId}`, {
              type: 'content_block',
              block: {
                type: 'status_list',
                title: 'Approval Queue',
                items: [
                  {
                    label: 'PO-2026-09',
                    status: 'Pending',
                    color: 'yellow',
                    route: { doctype: 'Purchase Order', name: 'PO-2026-09' },
                  },
                ],
              },
            });
            socket.emit(`frappe_ai:chunk:${sessionId}`, {
              type: 'content_block',
              block: {
                type: 'chart',
                chart_type: 'bar',
                title: 'Monthly Sales',
                data: {
                  labels: ['Jul', 'Aug'],
                  datasets: [{ name: 'Revenue', values: [40000, 62000] }],
                },
                options: { format: 'currency', currency: 'USD' },
              },
            });
            socket.emit(`frappe_ai:chunk:${sessionId}`, {
              type: 'done',
              tools_called: ['list_documents'],
              data_quality: 'high',
              timestamp: '2026-12-09T00:00:00Z',
            });
          });
        });

        return { session_id: sessionId };
      }
      return null;
    });

    const transport = createFrappeAiRealtimeTransport({
      client: { call: callMock as never },
      getSocket: async () => socket,
    });
    AiRegistry.setTransport(transport);

    render(
      <MemoryRouter initialEntries={['/doctype/Sales%20Invoice']}>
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

    await user.type(screen.getByLabelText('Ask AI Assistant'), 'Show Q3 unpaid invoices{Enter}');

    // Text + all 4 React/shadcn A2UI surfaces render cleanly
    expect(await screen.findByText('Here is your Q3 revenue breakdown.')).toBeInTheDocument();
    expect(await screen.findByTestId('a2ui-frappe-kpi-grid')).toBeInTheDocument();
    expect(screen.getByText('Total Revenue')).toBeInTheDocument();
    expect(screen.getByText('+14%')).toBeInTheDocument();

    expect(screen.getByTestId('a2ui-frappe-table')).toBeInTheDocument();
    expect(screen.getByText('Unpaid Invoices')).toBeInTheDocument();
    expect(screen.getByText('Acme Corp')).toBeInTheDocument();

    expect(screen.getByTestId('a2ui-frappe-status-list')).toBeInTheDocument();
    expect(screen.getByText('PO-2026-09')).toBeInTheDocument();

    expect(screen.getByTestId('a2ui-frappe-chart')).toBeInTheDocument();
    expect(screen.getByText('Monthly Sales')).toBeInTheDocument();

    // Verify model & page_context were forwarded to frappe_ai.api.chat.start_stream
    const startCall = callMock.mock.calls.find(([m]) => m === 'frappe_ai.api.chat.start_stream');
    expect(startCall?.[1]).toMatchObject({
      message: 'Show Q3 unpaid invoices',
      model: 'vyogo-coder-25B',
    });
    expect(JSON.parse(String(startCall?.[1]?.page_context))).toMatchObject({
      doctype: 'Sales Invoice',
    });

    // Clicking a table row dispatches A2UI `frappe.open_doc` and navigates cleanly
    await user.click(screen.getByRole('button', { name: 'Open Sales Invoice SINV-0001' }));
    await waitFor(() => {
      expect(screen.getByTestId('location-path')).toHaveTextContent('/doctype/Sales%20Invoice/SINV-0001');
    });
  });

  it('round-trips tool_confirm approval to start_stream with confirmation payload', async () => {
    const user = userEvent.setup();
    const socket = new FakeRealtimeSocket();
    const startStreamPayloads: Record<string, unknown>[] = [];

    const callMock = vi.fn(async (method: string, params?: Record<string, unknown>) => {
      if (method === 'frappe_ai.api.chat.get_models') return { models: [] };
      if (method === 'frappe_ai.api.chat.start_stream') {
        const payload = params ?? {};
        startStreamPayloads.push(payload);
        const sessionId = String(payload.session_id ?? 'sess-confirm');

        queueMicrotask(() => {
          act(() => {
            if (payload.confirmation) {
              socket.emit(`frappe_ai:chunk:${sessionId}`, {
                type: 'content',
                text: 'Created Customer Acme Ltd.',
              });
              socket.emit(`frappe_ai:chunk:${sessionId}`, {
                type: 'done',
                tools_called: ['create_document'],
                data_quality: 'high',
                timestamp: '2026-12-09T00:00:01Z',
              });
            } else {
              socket.emit(`frappe_ai:chunk:${sessionId}`, {
                type: 'tool_confirm',
                id: 'cfm-1',
                name: 'create_document',
                risk: 'medium',
                arguments: { doctype: 'Customer', customer_name: 'Acme Ltd' },
              });
              socket.emit(`frappe_ai:chunk:${sessionId}`, {
                type: 'done',
                tools_called: [],
                data_quality: 'high',
                timestamp: '2026-12-09T00:00:00Z',
              });
            }
          });
        });
        return { session_id: sessionId };
      }
      return null;
    });

    AiRegistry.setTransport(
      createFrappeAiRealtimeTransport({
        client: { call: callMock as never },
        getSocket: async () => socket,
      })
    );

    render(
      <MemoryRouter initialEntries={['/']}>
        <AIChatBar mode="panel" />
      </MemoryRouter>
    );

    await user.type(screen.getByLabelText('Ask AI Assistant'), 'Create customer Acme Ltd{Enter}');

    // A2UI confirmation card appears
    expect(await screen.findByText(/Confirm action: Create Document/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Approve & Run' }));

    // Second start_stream call carries confirmation payload and streams result
    expect(await screen.findByText('Created Customer Acme Ltd.')).toBeInTheDocument();
    expect(startStreamPayloads).toHaveLength(2);
    expect(JSON.parse(String(startStreamPayloads[1].confirmation))).toEqual({
      tool: 'create_document',
      arguments: { doctype: 'Customer', customer_name: 'Acme Ltd' },
    });
  });

  it('calls cancel_stream and cleans up socket listener when aborted', async () => {
    const socket = new FakeRealtimeSocket();
    const callMock = vi.fn(async (method: string, params?: Record<string, unknown>) => {
      if (method === 'frappe_ai.api.chat.start_stream') {
        return { session_id: params?.session_id };
      }
      if (method === 'frappe_ai.api.chat.cancel_stream') {
        return { ok: true };
      }
      return null;
    });

    const transport = createFrappeAiRealtimeTransport({
      client: { call: callMock as never },
      getSocket: async () => socket,
    });

    const controller = new AbortController();
    const promise = transport.sendPrompt('Long query', {
      sessionId: 'sess-abort',
      signal: controller.signal,
    });

    await waitFor(() => {
      expect(socket.listenerCount('frappe_ai:chunk:sess-abort')).toBe(1);
    });

    controller.abort();

    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
    expect(socket.listenerCount('frappe_ai:chunk:sess-abort')).toBe(0);
    expect(callMock).toHaveBeenCalledWith('frappe_ai.api.chat.cancel_stream', {
      session_id: 'sess-abort',
    });
  });

  it('lists and loads sessions restoring persisted content blocks as A2UI surfaces', async () => {
    const callMock = vi.fn(async (method: string, params?: Record<string, unknown>) => {
      if (method === 'frappe_ai.api.chat.list_sessions') {
        return {
          sessions: [{ id: 'S-100', title: 'Overdue Invoices', updated: '2026-12-09T00:00:00Z' }],
        };
      }
      if (method === 'frappe_ai.api.chat.get_recent_messages') {
        expect(params).toEqual({ session_id: 'S-100', limit: 50 });
        return {
          session_id: 'S-100',
          messages: [
            { id: 'M-1', role: 'user', content: 'Show overdue invoices' },
            {
              id: 'M-2',
              role: 'assistant',
              content: 'Found 1 overdue invoice.',
              blocks: [
                {
                  type: 'table',
                  title: 'Overdue',
                  columns: [{ key: 'name', label: 'ID' }],
                  rows: [{ values: { name: 'SINV-99' } }],
                },
              ],
            },
          ],
        };
      }
      return null;
    });

    const transport = createFrappeAiRealtimeTransport({
      client: { call: callMock as never },
      getSocket: async () => new FakeRealtimeSocket(),
    });

    const sessions = await transport.listSessions?.();
    expect(sessions).toEqual([
      { id: 'S-100', title: 'Overdue Invoices', updatedAt: '2026-12-09T00:00:00Z' },
    ]);

    const turns = await transport.loadSession?.('S-100');
    expect(turns).toHaveLength(1);
    expect(turns?.[0].prompt).toBe('Show overdue invoices');
    expect(turns?.[0].summary).toBe('Found 1 overdue invoice.');
    expect(turns?.[0].a2uiMessages?.length).toBeGreaterThan(0);
  });

  it('autoConnectFrappeAiTransport registers only when frappe_ai is enabled and no custom transport exists', async () => {
    const disabledCall = vi.fn(async () => ({ enabled: false }));
    const cleanupDisabled = await autoConnectFrappeAiTransport({
      client: { call: disabledCall as never },
    });
    expect(AiRegistry.getTransport()).toBeNull();
    cleanupDisabled();

    const enabledCall = vi.fn(async () => ({ enabled: true }));
    const cleanupEnabled = await autoConnectFrappeAiTransport({
      client: { call: enabledCall as never },
      getSocket: async () => new FakeRealtimeSocket(),
    });
    expect(AiRegistry.getTransport()).not.toBeNull();
    cleanupEnabled();
    expect(AiRegistry.getTransport()).toBeNull();

    // Never clobbers an extension-registered custom transport
    const custom = { sendPrompt: vi.fn() };
    AiRegistry.setTransport(custom);
    const cleanupCustom = await autoConnectFrappeAiTransport({
      client: { call: enabledCall as never },
    });
    expect(AiRegistry.getTransport()).toBe(custom);
    cleanupCustom();
    expect(AiRegistry.getTransport()).toBe(custom);
  });
});
