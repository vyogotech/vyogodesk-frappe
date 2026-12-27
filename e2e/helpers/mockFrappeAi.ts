import type { Page, Route } from '@playwright/test';

export interface MockStartStreamRequest {
  session_id: string;
  message?: string;
  confirmation?: string;
  page_context?: string;
  model?: string;
  attachments?: string;
}

export interface MockFrappeAiController {
  /** All `frappe_ai.api.chat.start_stream` requests intercepted during the test. */
  recordedRequests: MockStartStreamRequest[];
  /** Emit mock `frappe-ai-agent` SSE events or raw A2UI v1.0 messages to the browser. */
  emitEvents: (
    sessionId: string,
    events: ReadonlyArray<Record<string, unknown>>,
    stepMs?: number
  ) => Promise<void>;
}

export interface InstallMockFrappeAiOptions {
  /** Invoked after `start_stream` responds so the test can stream mock chunks over Socket.IO. */
  onTurn: (
    req: MockStartStreamRequest,
    controller: MockFrappeAiController
  ) => Promise<void> | void;
  /** Optional custom session list returned by `frappe_ai.api.chat.list_sessions`. */
  sessions?: ReadonlyArray<{ id: string; title: string; updated: string }>;
  /** Optional custom history payload returned by `frappe_ai.api.chat.get_recent_messages`. */
  historyMessages?: ReadonlyArray<Record<string, unknown>>;
}

const DEFAULT_ORIGIN = 'http://app.localtest.me:5173';

const DEFAULT_MODELS = {
  default: 'vyogo-coder-24b',
  models: [
    {
      id: 'vyogo-coder-24b',
      label: 'Vyogo-Coder 24B',
      provider: 'Vyogo SLM',
      default: true,
    },
    {
      id: 'gemini-2.5-pro',
      label: 'Gemini 2.5 Pro',
      provider: 'Google',
    },
  ],
};

const DEFAULT_SESSIONS = [
  {
    id: 'sess-hist-1',
    title: 'Q4 Revenue & Receivables',
    updated: '2026-12-27T08:00:00Z',
  },
  {
    id: 'sess-hist-2',
    title: 'Pending Purchase Approvals',
    updated: '2026-12-26T16:30:00Z',
  },
];

const DEFAULT_HISTORY_MESSAGES = [
  { id: 'm1', role: 'user', content: 'Check pending approvals' },
  {
    id: 'm2',
    role: 'assistant',
    content: 'Here are the items awaiting review:',
    blocks: [
      {
        type: 'status_list',
        title: 'Approval Queue',
        items: [
          {
            label: 'PO-2026-0018 — Acme Hardware',
            status: 'Pending Approval',
            color: 'orange',
          },
          {
            label: 'SINV-2026-0042 — Globex Pty Ltd',
            status: 'Draft',
            color: 'blue',
          },
        ],
      },
    ],
  },
];

function corsHeaders(route: Route): Record<string, string> {
  const origin = route.request().headers()['origin'] || DEFAULT_ORIGIN;
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-credentials': 'true',
    'access-control-allow-headers':
      route.request().headers()['access-control-request-headers'] ||
      'content-type, x-frappe-csrf-token, x-requested-with',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
  };
}

function parsePostBody(raw: string | null): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Fall back to form-encoded parsing
  }
  const params = new URLSearchParams(raw);
  const out: Record<string, unknown> = {};
  for (const [key, value] of params.entries()) {
    out[key] = value;
  }
  return out;
}

async function safeFulfill(
  route: Route,
  options: Parameters<Route['fulfill']>[0]
): Promise<void> {
  try {
    await route.fulfill(options);
  } catch {
    // Ignore if page closed or route was already settled.
  }
}

/**
 * Intercepts ONLY `frappe_ai.*` RPCs and Engine.IO v4 `/socket.io/` polling so
 * Playwright E2E tests exercise the real `autoConnectFrappeAiTransport()`,
 * `FrappeAiRealtimeTransport`, `AIChatBar`, and `A2uiSurfaceRenderer` with
 * deterministic mocked LLM responses.
 */
export async function installMockFrappeAi(
  page: Page,
  options: InstallMockFrappeAiOptions
): Promise<MockFrappeAiController> {
  const packetQueue: string[] = [];
  let waitingPoll: { route: Route; timer: ReturnType<typeof setTimeout> } | null = null;
  let closed = false;
  const recordedRequests: MockStartStreamRequest[] = [];

  const flushWaitingPoll = () => {
    if (!waitingPoll || packetQueue.length === 0) return;
    const { route, timer } = waitingPoll;
    waitingPoll = null;
    clearTimeout(timer);
    const payload = packetQueue.splice(0).join('\x1e');
    void safeFulfill(route, {
      status: 200,
      contentType: 'text/plain; charset=UTF-8',
      headers: corsHeaders(route),
      body: payload,
    });
  };

  const pushPacket = (packet: string) => {
    if (closed) return;
    packetQueue.push(packet);
    flushWaitingPoll();
  };

  page.on('close', () => {
    closed = true;
    if (waitingPoll) {
      const { route, timer } = waitingPoll;
      waitingPoll = null;
      clearTimeout(timer);
      void safeFulfill(route, {
        status: 200,
        contentType: 'text/plain; charset=UTF-8',
        headers: corsHeaders(route),
        body: '6',
      });
    }
  });

  const controller: MockFrappeAiController = {
    recordedRequests,
    async emitEvents(sessionId, events, stepMs = 40) {
      const eventName = `frappe_ai:chunk:${sessionId}`;
      for (const evt of events) {
        if (closed) return;
        pushPacket(`42${JSON.stringify([eventName, evt])}`);
        if (stepMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, stepMs));
        }
      }
    },
  };

  await page.route('**/socket.io/**', async (route) => {
    const req = route.request();
    const method = req.method().toUpperCase();
    const headers = corsHeaders(route);

    if (method === 'OPTIONS') {
      await safeFulfill(route, { status: 204, headers });
      return;
    }

    const url = new URL(req.url());
    const sid = url.searchParams.get('sid');

    if (method === 'GET' && !sid) {
      await safeFulfill(route, {
        status: 200,
        contentType: 'text/plain; charset=UTF-8',
        headers,
        body: '0{"sid":"mock-eio-sid","upgrades":[],"pingInterval":25000,"pingTimeout":20000,"maxPayload":1000000}',
      });
      return;
    }

    if (method === 'POST' && sid) {
      const body = req.postData() || '';
      if (body.includes('40')) {
        pushPacket('40{"sid":"mock-ns-sid"}');
      }
      await safeFulfill(route, {
        status: 200,
        contentType: 'text/plain; charset=UTF-8',
        headers,
        body: 'ok',
      });
      return;
    }

    if (method === 'GET' && sid) {
      if (packetQueue.length > 0) {
        await safeFulfill(route, {
          status: 200,
          contentType: 'text/plain; charset=UTF-8',
          headers,
          body: packetQueue.splice(0).join('\x1e'),
        });
        return;
      }

      if (waitingPoll) {
        const prev = waitingPoll;
        waitingPoll = null;
        clearTimeout(prev.timer);
        void safeFulfill(prev.route, {
          status: 200,
          contentType: 'text/plain; charset=UTF-8',
          headers: corsHeaders(prev.route),
          body: '6',
        });
      }

      const timer = setTimeout(() => {
        if (waitingPoll?.route === route) {
          waitingPoll = null;
          void safeFulfill(route, {
            status: 200,
            contentType: 'text/plain; charset=UTF-8',
            headers,
            body: '2',
          });
        }
      }, 15_000);

      waitingPoll = { route, timer };
      return;
    }

    await safeFulfill(route, { status: 204, headers });
  });

  await page.route('**/api/method/frappe_ai.*', async (route) => {
    const req = route.request();
    const method = req.method().toUpperCase();
    const headers = corsHeaders(route);

    if (method === 'OPTIONS') {
      await safeFulfill(route, { status: 204, headers });
      return;
    }

    const url = new URL(req.url());
    const rpcName = url.pathname.split('/api/method/')[1] || '';

    const json = (message: unknown) =>
      safeFulfill(route, {
        status: 200,
        contentType: 'application/json',
        headers,
        body: JSON.stringify({ message }),
      });

    if (rpcName === 'frappe_ai.api.get_settings') {
      await json({ enabled: true });
      return;
    }

    if (rpcName === 'frappe_ai.api.chat.get_models') {
      await json(DEFAULT_MODELS);
      return;
    }

    if (rpcName === 'frappe_ai.api.chat.list_sessions') {
      await json({ sessions: options.sessions ?? DEFAULT_SESSIONS });
      return;
    }

    if (rpcName === 'frappe_ai.api.chat.get_recent_messages') {
      const body = parsePostBody(req.postData());
      const sessionId =
        typeof body.session_id === 'string' && body.session_id
          ? body.session_id
          : url.searchParams.get('session_id') || 'sess-hist-2';
      await json({
        session_id: sessionId,
        messages: options.historyMessages ?? DEFAULT_HISTORY_MESSAGES,
      });
      return;
    }

    if (rpcName === 'frappe_ai.api.chat.cancel_stream') {
      await json({ ok: true });
      return;
    }

    if (rpcName === 'frappe_ai.api.chat.start_stream') {
      const body = parsePostBody(req.postData());
      const sessionId =
        typeof body.session_id === 'string' && body.session_id
          ? body.session_id
          : `mock-sess-${Date.now()}`;
      const streamReq: MockStartStreamRequest = {
        session_id: sessionId,
        message: typeof body.message === 'string' ? body.message : undefined,
        confirmation:
          typeof body.confirmation === 'string' ? body.confirmation : undefined,
        page_context:
          typeof body.page_context === 'string' ? body.page_context : undefined,
        model: typeof body.model === 'string' ? body.model : undefined,
        attachments:
          typeof body.attachments === 'string' ? body.attachments : undefined,
      };
      recordedRequests.push(streamReq);
      await json({ session_id: sessionId });
      // Emit asynchronously after responding so the client receives the HTTP 200 first.
      void Promise.resolve().then(() => options.onTurn(streamReq, controller));
      return;
    }

    await json({});
  });

  return controller;
}
