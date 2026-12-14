// Pure TypeScript A2UI message builders, JSONL parser, and Frappe AI Agent SSE adapters.
// Uses type-only imports from @a2ui/web_core so callers can use these utilities without
// eagerly bundling the A2UI rendering runtime.

import type { ActionPayload, ProcessableMessage } from '@a2ui/web_core';
import type {
  AIAttachment,
  AIChatPromptContext,
  AIChatResponse,
  AIChatTransport,
  AIModelOption,
  AIPageContext,
} from '../../core/registry/AiRegistry';

/** Canonical A2UI v1.0 basic catalog URI (standard Google A2UI spec). */
export const BASIC_A2UI_V1_CATALOG_ID =
  'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json';

/** Canonical A2UI v0.9 basic catalog URI. */
export const BASIC_A2UI_V09_CATALOG_ID =
  'https://a2ui.org/specification/v0_9/catalogs/basic/catalog.json';

/** Frappe-extended A2UI v1.0 catalog URI (all basic components + Frappe domain components). */
export const FRAPPE_A2UI_CATALOG_ID =
  'https://vyogo.dev/a2ui/frappe/v1/catalog.json';

export interface KeyValueDisplayItem {
  label: string;
  value: string;
}

/** Matches `frappe-ai-agent/contract/sse-event.schema.json`. */
export type FrappeSseEvent =
  | { type: 'session'; id: string }
  | { type: 'content'; text: string }
  | { type: 'content_block'; block: Record<string, unknown> }
  | { type: 'tool_call'; name: string; arguments: Record<string, unknown> }
  | {
      type: 'tool_confirm';
      id: string;
      name: string;
      risk?: string;
      arguments: Record<string, unknown>;
    }
  | { type: 'sources'; items: Record<string, unknown>[] }
  | { type: 'error'; message: string }
  | {
      type: 'done';
      tools_called: string[];
      data_quality: 'high' | 'low';
      timestamp: string;
      usage?: Record<string, number>;
    };

function formatFieldLabel(key: string): string {
  return key
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function formatFieldValue(value: unknown): string {
  if (value === null || value === undefined) return '-';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/** Converts a plain object into displayable `{ label, value }` rows for A2UI components. */
export function recordToKeyValueItems(record: Record<string, unknown>): KeyValueDisplayItem[] {
  return Object.entries(record)
    .filter(([, val]) => val !== undefined && val !== null && val !== '')
    .map(([key, val]) => ({
      label: formatFieldLabel(key),
      value: formatFieldValue(val),
    }));
}

/**
 * Runtime type guard checking whether an unknown object looks like a supported A2UI message
 * across protocol versions v1.0, v0.9, and v0.8.
 */
export function isA2uiMessage(value: unknown): value is ProcessableMessage {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const obj = value as Record<string, unknown>;
  return (
    'createSurface' in obj ||
    'updateComponents' in obj ||
    'updateDataModel' in obj ||
    'deleteSurface' in obj ||
    'callRendererFunction' in obj ||
    'agentFunctionResponse' in obj ||
    // Legacy v0.8 envelopes
    'surfaceUpdate' in obj ||
    'beginRendering' in obj ||
    'dataModelUpdate' in obj
  );
}

/**
 * Extracts valid A2UI messages from a single JSON object, JSON array, `{ messages: [...] }`
 * envelope, or newline-delimited JSONL string (silently skipping plain-text lines).
 */
export function parseA2uiJsonl(raw: string): ProcessableMessage[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  const extractFromParsed = (parsed: unknown): ProcessableMessage[] => {
    if (Array.isArray(parsed)) {
      return parsed.filter(isA2uiMessage);
    }
    if (isA2uiMessage(parsed)) {
      return [parsed];
    }
    if (parsed && typeof parsed === 'object') {
      const rec = parsed as Record<string, unknown>;
      if (Array.isArray(rec.messages)) {
        return rec.messages.filter(isA2uiMessage);
      }
      if (Array.isArray(rec.a2ui)) {
        return rec.a2ui.filter(isA2uiMessage);
      }
    }
    return [];
  };

  try {
    const parsed: unknown = JSON.parse(trimmed);
    const direct = extractFromParsed(parsed);
    if (direct.length > 0) return direct;
  } catch {
    // Fall through to JSONL line-by-line parsing
  }

  const messages: ProcessableMessage[] = [];
  for (const line of trimmed.split(/\r?\n/)) {
    const candidate = line.trim().replace(/^data:\s*/i, '');
    if (!candidate || candidate === '[DONE]') continue;
    try {
      const parsed: unknown = JSON.parse(candidate);
      messages.push(...extractFromParsed(parsed));
    } catch {
      // Ignore non-JSON lines in mixed streams
    }
  }
  return messages;
}

/**
 * Builds a spec-compliant A2UI v1.0 message sequence rendering a `FrappeDraftPreview`
 * card with extracted prefill fields and an interactive "Open Draft Form" action.
 */
export function buildDocDraftA2uiMessages(
  surfaceId: string,
  targetDocType: string,
  prefill: Record<string, unknown>,
  prompt?: string
): ProcessableMessage[] {
  const fields = recordToKeyValueItems(prefill);
  const summary = prompt
    ? `Prepared a new ${targetDocType} draft from your request.`
    : `Ready to create a new ${targetDocType}.`;

  return [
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
          doctype: targetDocType,
          summary,
          fields,
          prefill,
        },
      },
    },
  ];
}

/**
 * Converts a single `frappe-ai-agent` `content_block` payload (`table`, `kpi`, `status_list`,
 * `chart`, document card, or native A2UI envelope) into A2UI v1.0 messages.
 */
export function adaptContentBlockToA2ui(
  block: Record<string, unknown>,
  surfaceId: string
): ProcessableMessage[] {
  if (isA2uiMessage(block)) {
    return [block];
  }
  if (Array.isArray(block.a2ui)) {
    return block.a2ui.filter(isA2uiMessage);
  }
  if (Array.isArray(block.messages)) {
    return block.messages.filter(isA2uiMessage);
  }

  // TableBlock: { type: 'table', title, columns, rows }
  if (block.type === 'table' && Array.isArray(block.columns) && Array.isArray(block.rows)) {
    return [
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
              component: 'FrappeDataTable',
              ...(typeof block.title === 'string' && block.title.trim()
                ? { title: { '@path': '/title' } }
                : {}),
              columns: { '@path': '/columns' },
              rows: { '@path': '/rows' },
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
            ...(typeof block.title === 'string' && block.title.trim() ? { title: block.title } : {}),
            columns: block.columns,
            rows: block.rows,
          },
        },
      },
    ];
  }

  // KPIBlock: { type: 'kpi', metrics: [...] }
  if (block.type === 'kpi' && Array.isArray(block.metrics)) {
    return [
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
              component: 'FrappeKpiGrid',
              metrics: { '@path': '/metrics' },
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
            metrics: block.metrics,
          },
        },
      },
    ];
  }

  // StatusListBlock: { type: 'status_list', title, items: [...] }
  if (block.type === 'status_list' && Array.isArray(block.items)) {
    return [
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
              component: 'FrappeStatusList',
              ...(typeof block.title === 'string' && block.title.trim()
                ? { title: { '@path': '/title' } }
                : {}),
              items: { '@path': '/items' },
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
            ...(typeof block.title === 'string' && block.title.trim() ? { title: block.title } : {}),
            items: block.items,
          },
        },
      },
    ];
  }

  // ChartBlock: { type: 'chart', chart_type, title, data: { labels, datasets }, options? }
  if (block.type === 'chart' && block.data && typeof block.data === 'object') {
    const chartData = block.data as Record<string, unknown>;
    const chartOptions =
      block.options && typeof block.options === 'object'
        ? (block.options as Record<string, unknown>)
        : {};
    return [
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
              component: 'FrappeChartCard',
              ...(typeof block.title === 'string' && block.title.trim()
                ? { title: { '@path': '/title' } }
                : {}),
              ...(typeof block.chart_type === 'string'
                ? { chartType: { '@path': '/chartType' } }
                : {}),
              labels: { '@path': '/labels' },
              datasets: { '@path': '/datasets' },
              ...(typeof chartOptions.format === 'string'
                ? { format: { '@path': '/format' } }
                : {}),
              ...(typeof chartOptions.currency === 'string'
                ? { currency: { '@path': '/currency' } }
                : {}),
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
            ...(typeof block.title === 'string' && block.title.trim() ? { title: block.title } : {}),
            ...(typeof block.chart_type === 'string' ? { chartType: block.chart_type } : {}),
            labels: Array.isArray(chartData.labels) ? chartData.labels : [],
            datasets: Array.isArray(chartData.datasets) ? chartData.datasets : [],
            ...(typeof chartOptions.format === 'string' ? { format: chartOptions.format } : {}),
            ...(typeof chartOptions.currency === 'string'
              ? { currency: chartOptions.currency }
              : {}),
          },
        },
      },
    ];
  }

  // Structured document card block: { doctype, name, title?, status?, indicator? }
  if (typeof block.doctype === 'string' && typeof block.name === 'string') {
    const title =
      typeof block.title === 'string' && block.title.trim() ? block.title : block.name;
    const status = typeof block.status === 'string' ? block.status : undefined;
    const indicator = typeof block.indicator === 'string' ? block.indicator : undefined;
    const subtitle = typeof block.subtitle === 'string' ? block.subtitle : undefined;
    return [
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
              component: 'FrappeDocCard',
              doctype: { '@path': '/doctype' },
              docname: { '@path': '/docname' },
              title: { '@path': '/title' },
              ...(status ? { status: { '@path': '/status' } } : {}),
              ...(indicator ? { indicator: { '@path': '/indicator' } } : {}),
              ...(subtitle ? { subtitle: { '@path': '/subtitle' } } : {}),
              onOpen: {
                event: {
                  name: 'frappe.open_doc',
                  context: {
                    doctype: { '@path': '/doctype' },
                    name: { '@path': '/docname' },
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
            doctype: block.doctype,
            docname: block.name,
            title,
            ...(status ? { status } : {}),
            ...(indicator ? { indicator } : {}),
            ...(subtitle ? { subtitle } : {}),
          },
        },
      },
    ];
  }
  return [];
}

/**
 * Adapts a `frappe-ai-agent` SSE event (`content_block` or `tool_confirm`) into A2UI v1.0
 * messages so existing Frappe agent backends render natively through `@a2ui/react`.
 */
export function adaptFrappeSseEventToA2ui(
  event: FrappeSseEvent,
  surfaceId: string
): ProcessableMessage[] {
  if (event.type === 'content_block') {
    return adaptContentBlockToA2ui(event.block, surfaceId);
  }

  if (event.type === 'tool_confirm') {
    const argItems = recordToKeyValueItems(event.arguments);
    const riskLabel = event.risk ? `Risk: ${event.risk}` : 'Confirmation Required';
    const tone =
      event.risk?.toLowerCase() === 'high' || event.risk?.toLowerCase() === 'destructive'
        ? 'danger'
        : 'warning';

    return [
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
            { id: 'root', component: 'Card', child: 'confirm_col' },
            {
              id: 'confirm_col',
              component: 'Column',
              children: ['confirm_header', 'confirm_args', 'confirm_actions'],
            },
            {
              id: 'confirm_header',
              component: 'Row',
              justify: 'spaceBetween',
              align: 'center',
              children: ['confirm_title', 'confirm_risk'],
            },
            {
              id: 'confirm_title',
              component: 'Text',
              text: { '@path': '/title' },
            },
            {
              id: 'confirm_risk',
              component: 'FrappeStatusBadge',
              label: { '@path': '/riskLabel' },
              tone,
            },
            {
              id: 'confirm_args',
              component: 'FrappeKeyValueList',
              items: { '@path': '/argItems' },
            },
            {
              id: 'confirm_actions',
              component: 'Row',
              justify: 'end',
              children: ['reject_btn', 'approve_btn'],
            },
            {
              id: 'reject_btn',
              component: 'Button',
              variant: 'default',
              child: 'reject_label',
              action: {
                event: {
                  name: 'frappe.tool_confirm',
                  context: {
                    id: { '@path': '/confirmId' },
                    name: { '@path': '/toolName' },
                    tool: { '@path': '/toolName' },
                    approved: false,
                  },
                },
              },
            },
            {
              id: 'reject_label',
              component: 'Text',
              text: 'Cancel',
              variant: 'caption',
            },
            {
              id: 'approve_btn',
              component: 'Button',
              variant: 'primary',
              child: 'approve_label',
              action: {
                event: {
                  name: 'frappe.tool_confirm',
                  context: {
                    id: { '@path': '/confirmId' },
                    name: { '@path': '/toolName' },
                    tool: { '@path': '/toolName' },
                    approved: true,
                    arguments: { '@path': '/rawArguments' },
                  },
                },
              },
            },
            {
              id: 'approve_label',
              component: 'Text',
              text: 'Approve & Run',
              variant: 'caption',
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
            confirmId: event.id,
            toolName: event.name,
            title: `Confirm action: ${formatFieldLabel(event.name)}`,
            riskLabel,
            argItems,
            rawArguments: event.arguments,
          },
        },
      },
    ];
  }

  return [];
}

/** Extracts Frappe Desk page context (`doctype`, `docname`, `workspace`, `report`) from a route path. */
export function parsePageContextFromRoute(pathname: string): AIPageContext {
  const cleanPath = pathname.split('?')[0].split('#')[0];
  const segments = cleanPath.split('/').filter(Boolean).map((seg) => {
    try {
      return decodeURIComponent(seg);
    } catch {
      return seg;
    }
  });

  if (segments[0] === 'doctype' && segments[1]) {
    const doctype = segments[1];
    const third = segments[2];
    if (
      third &&
      third !== 'new' &&
      third !== 'print' &&
      third !== 'kanban' &&
      third !== 'calendar' &&
      third !== 'sheet' &&
      third !== 'gantt'
    ) {
      return { route: pathname, doctype, docname: third };
    }
    if (third === 'print' && segments[3]) {
      return { route: pathname, doctype, docname: segments[3] };
    }
    return { route: pathname, doctype };
  }

  if (segments[0] === 'workspace' && segments[1]) {
    return { route: pathname, workspace: segments[1] };
  }

  if (segments[0] === 'reports' && segments[1]) {
    return { route: pathname, report: segments[1] };
  }

  if (segments[0] === 'page' && segments[1]) {
    return { route: pathname, page: segments[1] };
  }

  return { route: pathname };
}

export function serializeAttachmentsForTransport(
  attachments?: readonly AIAttachment[]
): Array<{ name: string; mime_type: string; size: number; file_url?: string; file_name?: string }> | undefined {
  if (!attachments?.length) return undefined;
  const ready = attachments.filter((att) => att.status === 'ready');
  if (ready.length === 0) return undefined;
  return ready.map((att) => ({
    name: att.name,
    mime_type: att.mimeType,
    size: att.size,
    ...(att.fileUrl ? { file_url: att.fileUrl } : {}),
    ...(att.fileName ? { file_name: att.fileName } : {}),
  }));
}

export interface FrappeAiSseTransportOptions {
  /** POST endpoint accepting `{ prompt, session_id, model, attachments, page_context, a2ui_capabilities }` and streaming SSE or JSONL. */
  endpoint: string;
  /** Optional dedicated endpoint for forwarding A2UI actions; defaults to `endpoint`. */
  actionEndpoint?: string;
  /** Optional GET endpoint returning `{ models: AIModelOption[] }` or `AIModelOption[]`. */
  modelsEndpoint?: string;
  /** Optional static or async headers (e.g. Authorization / X-Frappe-CSRF-Token). */
  headers?: Record<string, string> | (() => Record<string, string> | Promise<Record<string, string>>);
  /** Fetch credentials policy (defaults to `'include'` for Frappe session cookies). */
  credentials?: RequestCredentials;
}

export function isFrappeSseEvent(value: unknown): value is FrappeSseEvent {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const type = (value as { type?: unknown }).type;
  return (
    type === 'session' ||
    type === 'content' ||
    type === 'content_block' ||
    type === 'tool_call' ||
    type === 'tool_confirm' ||
    type === 'sources' ||
    type === 'error' ||
    type === 'done'
  );
}

/**
 * Creates a turnkey `AIChatTransport` for endpoints streaming either native A2UI JSON/JSONL
 * messages or `frappe-ai-agent` SSE events (`content`, `content_block`, `tool_confirm`, etc.).
 */
export function createFrappeAiSseTransport(options: FrappeAiSseTransportOptions): AIChatTransport {
  const resolveHeaders = async (): Promise<Record<string, string>> => {
    const extra =
      typeof options.headers === 'function' ? await options.headers() : (options.headers ?? {});
    return {
      Accept: 'text/event-stream, application/json',
      'Content-Type': 'application/json',
      ...extra,
    };
  };

  const consumeStream = async (
    response: Response,
    fallbackSurfaceId: string,
    onChunk?: (chunk: Partial<AIChatResponse>) => void
  ): Promise<AIChatResponse> => {
    const contentType = response.headers.get('content-type') ?? '';
    let summary = '';
    let sessionId: string | undefined;
    const a2uiMessages: ProcessableMessage[] = [];
    const surfaceIds = new Set<string>();
    let blockIndex = 0;

    const resolveSurfaceIdForResponse = (): string | undefined =>
      surfaceIds.size === 1 ? Array.from(surfaceIds)[0] : undefined;

    const handleParsedPayload = (payload: unknown) => {
      if (isA2uiMessage(payload)) {
        a2uiMessages.push(payload);
        if ('createSurface' in payload && payload.createSurface) {
          surfaceIds.add(payload.createSurface.surfaceId);
        }
        onChunk?.({
          summary,
          a2uiMessages: [...a2uiMessages],
          surfaceId: resolveSurfaceIdForResponse(),
        });
        return;
      }

      if (Array.isArray(payload)) {
        const valid = payload.filter(isA2uiMessage);
        if (valid.length > 0) {
          for (const msg of valid) {
            if ('createSurface' in msg && msg.createSurface) {
              surfaceIds.add(msg.createSurface.surfaceId);
            }
          }
          a2uiMessages.push(...valid);
          onChunk?.({
            summary,
            a2uiMessages: [...a2uiMessages],
            surfaceId: resolveSurfaceIdForResponse(),
          });
        }
        return;
      }

      if (isFrappeSseEvent(payload)) {
        if (payload.type === 'session') {
          sessionId = payload.id;
        } else if (payload.type === 'content') {
          summary += payload.text;
          onChunk?.({ summary, sessionId });
        } else if (payload.type === 'content_block' || payload.type === 'tool_confirm') {
          const nextSurfaceId =
            blockIndex === 0 ? fallbackSurfaceId : `${fallbackSurfaceId}-b${blockIndex}`;
          blockIndex += 1;
          const adapted = adaptFrappeSseEventToA2ui(payload, nextSurfaceId);
          if (adapted.length > 0) {
            for (const msg of adapted) {
              if ('createSurface' in msg && msg.createSurface) {
                surfaceIds.add(msg.createSurface.surfaceId);
              }
            }
            a2uiMessages.push(...adapted);
            onChunk?.({
              summary,
              a2uiMessages: [...a2uiMessages],
              surfaceId: resolveSurfaceIdForResponse(),
              sessionId,
            });
          }
        } else if (payload.type === 'error') {
          throw new Error(payload.message);
        }
        return;
      }

      if (payload && typeof payload === 'object') {
        const obj = payload as Record<string, unknown>;
        if (typeof obj.summary === 'string') summary = obj.summary;
        if (typeof obj.sessionId === 'string') sessionId = obj.sessionId;
        if (typeof obj.surfaceId === 'string') surfaceIds.add(obj.surfaceId);
        if (Array.isArray(obj.a2uiMessages)) {
          a2uiMessages.push(...obj.a2uiMessages.filter(isA2uiMessage));
        } else if (Array.isArray(obj.messages)) {
          a2uiMessages.push(...obj.messages.filter(isA2uiMessage));
        }
      }
    };

    if (contentType.includes('application/json') || !response.body) {
      const text = await response.text();
      try {
        const parsed: unknown = JSON.parse(text);
        handleParsedPayload(parsed);
      } catch {
        const parsedLines = parseA2uiJsonl(text);
        if (parsedLines.length > 0) {
          a2uiMessages.push(...parsedLines);
        } else {
          summary = text;
        }
      }
      return {
        summary: summary || undefined,
        surfaceId: a2uiMessages.length > 0 ? resolveSurfaceIdForResponse() : undefined,
        a2uiMessages: a2uiMessages.length > 0 ? a2uiMessages : undefined,
        sessionId,
      };
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith(':')) continue;
        const jsonPart = line.startsWith('data:') ? line.slice(5).trim() : line;
        if (!jsonPart || jsonPart === '[DONE]') continue;
        try {
          const parsed: unknown = JSON.parse(jsonPart);
          handleParsedPayload(parsed);
        } catch {
          // Skip non-JSON SSE metadata lines (e.g. `event: ...`)
        }
      }
    }

    if (buffer.trim()) {
      const remaining = parseA2uiJsonl(buffer);
      if (remaining.length > 0) a2uiMessages.push(...remaining);
    }

    return {
      summary: summary || undefined,
      surfaceId: a2uiMessages.length > 0 ? resolveSurfaceIdForResponse() : undefined,
      a2uiMessages: a2uiMessages.length > 0 ? a2uiMessages : undefined,
      sessionId,
    };
  };

  return {
    async sendPrompt(
      prompt: string,
      context?: AIChatPromptContext,
      onChunk?: (chunk: Partial<AIChatResponse>) => void
    ): Promise<AIChatResponse> {
      const pageContextPayload = context?.pageContext
        ? {
            ...(context.pageContext.route ? { route: context.pageContext.route } : {}),
            ...(context.pageContext.doctype ? { doctype: context.pageContext.doctype } : {}),
            ...(context.pageContext.docname ? { docname: context.pageContext.docname } : {}),
          }
        : context?.route
          ? { route: context.route }
          : undefined;
      const res = await fetch(options.endpoint, {
        method: 'POST',
        credentials: options.credentials ?? 'include',
        headers: await resolveHeaders(),
        signal: context?.signal,
        body: JSON.stringify({
          message: prompt,
          prompt,
          session_id: context?.sessionId,
          route: context?.route,
          context: pageContextPayload,
          model: context?.model,
          attachments: serializeAttachmentsForTransport(context?.attachments),
          page_context: context?.pageContext,
          a2ui_capabilities: context?.capabilities,
        }),
      });
      if (!res.ok) {
        throw new Error(`AI endpoint error (${res.status})`);
      }
      const fallbackSurfaceId = `ai-surface-${Date.now()}`;
      return consumeStream(res, fallbackSurfaceId, onChunk);
    },

    async sendAction(
      action: ActionPayload,
      context?: AIChatPromptContext
    ): Promise<AIChatResponse | void> {
      const res = await fetch(options.actionEndpoint ?? options.endpoint, {
        method: 'POST',
        credentials: options.credentials ?? 'include',
        headers: await resolveHeaders(),
        signal: context?.signal,
        body: JSON.stringify({
          action,
          session_id: context?.sessionId,
          route: context?.route,
          model: context?.model,
          page_context: context?.pageContext,
        }),
      });
      if (!res.ok) {
        throw new Error(`AI action endpoint error (${res.status})`);
      }
      return consumeStream(res, action.surfaceId);
    },

    ...(options.modelsEndpoint
      ? {
          async listModels(): Promise<AIModelOption[]> {
            const res = await fetch(options.modelsEndpoint!, {
              method: 'GET',
              credentials: options.credentials ?? 'include',
              headers: await resolveHeaders(),
            });
            if (!res.ok) return [];
            const data: unknown = await res.json();
            const list = Array.isArray(data)
              ? data
              : data && typeof data === 'object' && Array.isArray((data as { models?: unknown }).models)
                ? (data as { models: unknown[] }).models
                : [];
            return list.filter(
              (item): item is AIModelOption =>
                Boolean(item) &&
                typeof item === 'object' &&
                typeof (item as { id?: unknown }).id === 'string' &&
                typeof (item as { label?: unknown }).label === 'string'
            );
          },
        }
      : {}),
  };
}
