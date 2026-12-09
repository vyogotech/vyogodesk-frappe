// Live Frappe AI Realtime transport connecting `AIChatBar` to `frappe_ai`'s Python API
// (`frappe_ai.api.chat.*`) and Frappe `socket.io` chunk relay, translating `frappe-ai-agent`
// blocks (`table`, `kpi`, `status_list`, `chart`, `tool_confirm`) into Google A2UI v1.0 surfaces.

import type { ActionPayload, ProcessableMessage } from '@a2ui/web_core';
import {
  AiRegistry,
  type AIChatHistoryTurn,
  type AIChatPromptContext,
  type AIChatResponse,
  type AIChatTransport,
  type AIModelOption,
  type AIPageContext,
  type AISessionSummary,
} from '../../core/registry/AiRegistry';
import { getFrappeClient, type FrappeClient } from '../api/client';
import { getSocket } from '../realtime/socket';
import {
  adaptContentBlockToA2ui,
  adaptFrappeSseEventToA2ui,
  isA2uiMessage,
  isFrappeSseEvent,
  serializeAttachmentsForTransport,
} from './a2uiAdapters';

export interface RealtimeSocketLike {
  readonly connected?: boolean;
  on: (event: string, listener: (payload: unknown) => void) => unknown;
  off: (event: string, listener: (payload: unknown) => void) => unknown;
  once?: (event: string, listener: () => void) => unknown;
}

export interface FrappeAiRealtimeTransportOptions {
  /** Frappe API client override (defaults to `getFrappeClient()`). */
  client?: Pick<FrappeClient, 'call'>;
  /** Socket provider override (defaults to `getSocket` from `lib/realtime/socket`). */
  getSocket?: () => Promise<RealtimeSocketLike>;
  /** Maximum ms to wait for the first chunk before aborting the turn (default 30s). */
  firstChunkTimeoutMs?: number;
  /** Overall wall-clock bound for a single streaming turn (default 120s). */
  streamTimeoutMs?: number;
  /** Grace window to wait for an initially connecting realtime socket (default 3s). */
  realtimeGraceMs?: number;
}

const DEFAULT_FIRST_CHUNK_TIMEOUT_MS = 30_000;
const DEFAULT_STREAM_TIMEOUT_MS = 120_000;
const DEFAULT_REALTIME_GRACE_MS = 3_000;

function generateSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `sess-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function createAbortError(): Error {
  const err = new Error('AI request cancelled');
  err.name = 'AbortError';
  return err;
}

function normalizeFrappeError(err: unknown): Error {
  if (err instanceof Error) return err;
  if (err && typeof err === 'object') {
    const rec = err as Record<string, unknown>;
    if (typeof rec._server_messages === 'string') {
      try {
        const parsed: unknown = JSON.parse(rec._server_messages);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const first = typeof parsed[0] === 'string' ? JSON.parse(parsed[0]) : parsed[0];
          if (first && typeof first === 'object' && typeof (first as { message?: unknown }).message === 'string') {
            return new Error((first as { message: string }).message);
          }
        }
      } catch {
        // Fall through to generic extraction
      }
    }
    if (typeof rec.message === 'string' && rec.message.trim()) {
      return new Error(rec.message);
    }
    if (typeof rec.exception === 'string' && rec.exception.trim()) {
      return new Error(rec.exception);
    }
  }
  return new Error(typeof err === 'string' ? err : 'AI assistant request failed.');
}

function formatPageContextPayload(
  pageContext?: AIPageContext,
  fallbackRoute?: string
): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  const route = pageContext?.route || fallbackRoute;
  if (route) out.route = route;
  if (pageContext?.doctype) out.doctype = pageContext.doctype;
  if (pageContext?.docname) out.docname = pageContext.docname;
  return Object.keys(out).length > 0 ? out : undefined;
}

async function waitForRealtimeConnection(
  socket: RealtimeSocketLike,
  graceMs: number
): Promise<boolean> {
  if (socket.connected !== false) return true;
  if (typeof socket.once !== 'function') return false;

  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.off('connect', onConnect);
      resolve(ok);
    };
    const onConnect = () => finish(true);
    const timer = setTimeout(() => finish(Boolean(socket.connected)), graceMs);
    socket.once?.('connect', onConnect);
  });
}

interface RawSessionMessage {
  id?: string;
  role?: string;
  content?: string;
  timestamp?: string;
  blocks?: unknown[];
}

function pairHistoryTurns(messages: readonly RawSessionMessage[]): AIChatHistoryTurn[] {
  const turns: AIChatHistoryTurn[] = [];
  let pendingUser: RawSessionMessage | null = null;
  let turnIndex = 0;

  const flushTurn = (userMsg: RawSessionMessage, assistantMsg?: RawSessionMessage) => {
    const turnId = assistantMsg?.id || userMsg.id || `hist-${turnIndex}`;
    const a2uiMessages: ProcessableMessage[] = [];
    const surfaceIds = new Set<string>();
    if (assistantMsg && Array.isArray(assistantMsg.blocks)) {
      assistantMsg.blocks.forEach((rawBlock, idx) => {
        if (!rawBlock || typeof rawBlock !== 'object' || Array.isArray(rawBlock)) return;
        const surfaceId = `hist-${turnIndex}-b${idx}`;
        const adapted = adaptContentBlockToA2ui(rawBlock as Record<string, unknown>, surfaceId);
        if (adapted.length > 0) {
          for (const msg of adapted) {
            if ('createSurface' in msg && msg.createSurface) {
              surfaceIds.add(msg.createSurface.surfaceId);
            }
          }
          a2uiMessages.push(...adapted);
        }
      });
    }
    turns.push({
      id: turnId,
      prompt: userMsg.content ?? '',
      summary: assistantMsg?.content || undefined,
      ...(a2uiMessages.length > 0 ? { a2uiMessages } : {}),
      ...(surfaceIds.size === 1 ? { surfaceId: Array.from(surfaceIds)[0] } : {}),
    });
    turnIndex += 1;
  };

  for (const msg of messages) {
    if (msg.role === 'user') {
      if (pendingUser) {
        flushTurn(pendingUser);
      }
      pendingUser = msg;
    } else if (msg.role === 'assistant') {
      if (pendingUser) {
        flushTurn(pendingUser, msg);
        pendingUser = null;
      } else {
        flushTurn({ id: msg.id, role: 'user', content: '' }, msg);
      }
    }
  }
  if (pendingUser) {
    flushTurn(pendingUser);
  }
  return turns;
}

/**
 * Creates a live `AIChatTransport` wired to `frappe_ai`'s Frappe Python API + Realtime
 * `socket.io` relay (`frappe_ai:chunk:<session_id>`), streaming text and translating
 * `frappe-ai-agent` blocks (`table`, `kpi`, `status_list`, `chart`, `tool_confirm`) into
 * native React/shadcn Google A2UI v1.0 surfaces.
 */
export function createFrappeAiRealtimeTransport(
  options: FrappeAiRealtimeTransportOptions = {}
): AIChatTransport {
  const resolveClient = (): Pick<FrappeClient, 'call'> => options.client ?? getFrappeClient();
  const resolveSocket = (): Promise<RealtimeSocketLike> =>
    options.getSocket ? options.getSocket() : getSocket();
  const firstChunkTimeoutMs = options.firstChunkTimeoutMs ?? DEFAULT_FIRST_CHUNK_TIMEOUT_MS;
  const streamTimeoutMs = options.streamTimeoutMs ?? DEFAULT_STREAM_TIMEOUT_MS;
  const realtimeGraceMs = options.realtimeGraceMs ?? DEFAULT_REALTIME_GRACE_MS;

  const runRealtimeTurn = async (
    startArgs: Record<string, unknown>,
    initialSessionId: string,
    signal?: AbortSignal,
    onChunk?: (chunk: Partial<AIChatResponse>) => void
  ): Promise<AIChatResponse> => {
    if (signal?.aborted) {
      throw createAbortError();
    }

    const client = resolveClient();
    const socket = await resolveSocket();
    const isConnected = await waitForRealtimeConnection(socket, realtimeGraceMs);
    if (!isConnected) {
      throw new Error(
        'The live realtime connection to Frappe is down, so the AI reply cannot stream.'
      );
    }

    const turnPrefix = `rt-${Date.now()}`;
    let activeSessionId = initialSessionId;
    let activeEvent = `frappe_ai:chunk:${activeSessionId}`;
    let summary = '';
    const a2uiMessages: ProcessableMessage[] = [];
    const surfaceIds = new Set<string>();
    let blockIdx = 0;
    let settled = false;
    let receivedAnyChunk = false;

    const resolveSurfaceId = (): string | undefined =>
      surfaceIds.size === 1 ? Array.from(surfaceIds)[0] : undefined;

    const sendCancelBestEffort = () => {
      void client
        .call('frappe_ai.api.chat.cancel_stream', { session_id: activeSessionId })
        .catch(() => undefined);
    };

    return new Promise<AIChatResponse>((resolve, reject) => {
      let firstChunkTimer: ReturnType<typeof setTimeout> | null = null;
      let streamTimer: ReturnType<typeof setTimeout> | null = null;

      const cleanup = () => {
        if (firstChunkTimer) {
          clearTimeout(firstChunkTimer);
          firstChunkTimer = null;
        }
        if (streamTimer) {
          clearTimeout(streamTimer);
          streamTimer = null;
        }
        socket.off(activeEvent, handleChunk);
        signal?.removeEventListener('abort', handleAbort);
      };

      const finishResolve = (result: AIChatResponse) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(result);
      };

      const finishReject = (err: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      };

      const resubscribe = (nextSessionId: string) => {
        if (!nextSessionId || nextSessionId === activeSessionId) return;
        socket.off(activeEvent, handleChunk);
        activeSessionId = nextSessionId;
        activeEvent = `frappe_ai:chunk:${activeSessionId}`;
        socket.on(activeEvent, handleChunk);
      };

      const handleAbort = () => {
        sendCancelBestEffort();
        finishReject(createAbortError());
      };

      const handleChunk = (rawChunk: unknown) => {
        if (settled) return;
        if (!receivedAnyChunk) {
          receivedAnyChunk = true;
          if (firstChunkTimer) {
            clearTimeout(firstChunkTimer);
            firstChunkTimer = null;
          }
        }

        if (isA2uiMessage(rawChunk)) {
          a2uiMessages.push(rawChunk);
          if ('createSurface' in rawChunk && rawChunk.createSurface) {
            surfaceIds.add(rawChunk.createSurface.surfaceId);
          }
          onChunk?.({
            summary: summary || undefined,
            a2uiMessages: [...a2uiMessages],
            surfaceId: resolveSurfaceId(),
            sessionId: activeSessionId,
          });
          return;
        }

        if (!isFrappeSseEvent(rawChunk)) return;

        if (rawChunk.type === 'session') {
          resubscribe(rawChunk.id);
          onChunk?.({ sessionId: activeSessionId });
          return;
        }

        if (rawChunk.type === 'content') {
          summary += rawChunk.text;
          onChunk?.({ summary, sessionId: activeSessionId });
          return;
        }

        if (rawChunk.type === 'content_block' || rawChunk.type === 'tool_confirm') {
          const nextSurfaceId = `${turnPrefix}-b${blockIdx++}`;
          const adapted = adaptFrappeSseEventToA2ui(rawChunk, nextSurfaceId);
          if (adapted.length > 0) {
            for (const msg of adapted) {
              if ('createSurface' in msg && msg.createSurface) {
                surfaceIds.add(msg.createSurface.surfaceId);
              }
            }
            a2uiMessages.push(...adapted);
            onChunk?.({
              summary: summary || undefined,
              a2uiMessages: [...a2uiMessages],
              surfaceId: resolveSurfaceId(),
              sessionId: activeSessionId,
            });
          }
          return;
        }

        if (rawChunk.type === 'error') {
          finishReject(new Error(rawChunk.message || 'The AI assistant encountered an error.'));
          return;
        }

        if (rawChunk.type === 'done') {
          finishResolve({
            summary: summary || undefined,
            a2uiMessages: a2uiMessages.length > 0 ? a2uiMessages : undefined,
            surfaceId: a2uiMessages.length > 0 ? resolveSurfaceId() : undefined,
            sessionId: activeSessionId,
          });
        }
      };

      // Subscribe BEFORE calling start_stream so fast worker chunks are never missed.
      socket.on(activeEvent, handleChunk);
      signal?.addEventListener('abort', handleAbort, { once: true });

      firstChunkTimer = setTimeout(() => {
        if (settled || receivedAnyChunk) return;
        sendCancelBestEffort();
        finishReject(
          new Error('The AI assistant did not start replying in time. Please try again.')
        );
      }, firstChunkTimeoutMs);

      streamTimer = setTimeout(() => {
        if (settled) return;
        sendCancelBestEffort();
        finishReject(new Error('The AI assistant response timed out. Please try again.'));
      }, streamTimeoutMs);

      void client
        .call<{ session_id?: string }>('frappe_ai.api.chat.start_stream', {
          ...startArgs,
          session_id: activeSessionId,
        })
        .then((res) => {
          if (settled) return;
          if (res && typeof res.session_id === 'string' && res.session_id) {
            resubscribe(res.session_id);
          }
        })
        .catch((err) => {
          finishReject(normalizeFrappeError(err));
        });
    });
  };

  return {
    async sendPrompt(
      prompt: string,
      context?: AIChatPromptContext,
      onChunk?: (chunk: Partial<AIChatResponse>) => void
    ): Promise<AIChatResponse> {
      const sessionId = context?.sessionId || generateSessionId();
      const pageContext = formatPageContextPayload(context?.pageContext, context?.route);
      const attachments = serializeAttachmentsForTransport(context?.attachments);

      const args: Record<string, unknown> = {
        message: prompt,
        ...(pageContext ? { page_context: JSON.stringify(pageContext) } : {}),
        ...(context?.model ? { model: context.model } : {}),
        ...(attachments?.length ? { attachments: JSON.stringify(attachments) } : {}),
      };

      return runRealtimeTurn(args, sessionId, context?.signal, onChunk);
    },

    async sendAction(
      action: ActionPayload,
      context?: AIChatPromptContext
    ): Promise<AIChatResponse | void> {
      if (action.name !== 'frappe.tool_confirm') {
        return undefined;
      }

      const ctx = action.context ?? {};
      const approved = Boolean(ctx.approved);
      if (!approved) {
        return { summary: 'Action cancelled.' };
      }

      const tool =
        typeof ctx.tool === 'string' && ctx.tool
          ? ctx.tool
          : typeof ctx.name === 'string' && ctx.name
            ? ctx.name
            : '';
      if (!tool) {
        throw new Error('Missing tool name in confirmation action.');
      }

      const rawArgs =
        ctx.arguments && typeof ctx.arguments === 'object' && !Array.isArray(ctx.arguments)
          ? (ctx.arguments as Record<string, unknown>)
          : {};
      const sessionId = context?.sessionId || generateSessionId();
      const pageContext = formatPageContextPayload(context?.pageContext, context?.route);

      return runRealtimeTurn(
        {
          confirmation: JSON.stringify({ tool, arguments: rawArgs }),
          ...(pageContext ? { page_context: JSON.stringify(pageContext) } : {}),
          ...(context?.model ? { model: context.model } : {}),
        },
        sessionId,
        context?.signal
      );
    },

    async listModels(): Promise<AIModelOption[]> {
      try {
        const client = resolveClient();
        const data = await client.call<
          { models?: unknown[]; default?: string; current?: string } | unknown[]
        >('frappe_ai.api.chat.get_models');
        const defaultId =
          data && typeof data === 'object' && !Array.isArray(data) && typeof data.default === 'string'
            ? data.default
            : undefined;
        const list = Array.isArray(data)
          ? data
          : data && typeof data === 'object' && Array.isArray(data.models)
            ? data.models
            : [];
        return list
          .filter(
            (item): item is Record<string, unknown> =>
              Boolean(item) &&
              typeof item === 'object' &&
              typeof (item as { id?: unknown }).id === 'string'
          )
          .map((item) => {
            const id = String(item.id);
            const isDefault = item.default === true || (defaultId !== undefined && id === defaultId);
            return {
              id,
              label: typeof item.label === 'string' && item.label ? item.label : id,
              provider: typeof item.provider === 'string' ? item.provider : 'Vyogo AI',
              description: typeof item.description === 'string' ? item.description : undefined,
              badge:
                typeof item.badge === 'string'
                  ? item.badge
                  : isDefault
                    ? 'Default'
                    : undefined,
            };
          });
      } catch {
        return [];
      }
    },

    async listSessions(): Promise<AISessionSummary[]> {
      const client = resolveClient();
      try {
        const res = await client.call<{ sessions?: unknown[] } | unknown[]>(
          'frappe_ai.api.chat.list_sessions',
          { limit: 30 }
        );
        const rows = Array.isArray(res)
          ? res
          : res && typeof res === 'object' && Array.isArray(res.sessions)
            ? res.sessions
            : null;
        if (rows) {
          return rows
            .filter(
              (row): row is Record<string, unknown> =>
                Boolean(row) &&
                typeof row === 'object' &&
                typeof (row as { id?: unknown }).id === 'string'
            )
            .map((row) => ({
              id: String(row.id),
              title: typeof row.title === 'string' && row.title ? row.title : String(row.id),
              updatedAt:
                typeof row.updated === 'string'
                  ? row.updated
                  : typeof row.updated_at === 'string'
                    ? row.updated_at
                    : undefined,
            }));
        }
      } catch {
        // Older frappe_ai versions only expose get_recent_messages
      }

      try {
        const recent = await client.call<{ session_id?: string | null; messages?: RawSessionMessage[] }>(
          'frappe_ai.api.chat.get_recent_messages',
          { limit: 1 }
        );
        if (recent?.session_id) {
          const firstPrompt = recent.messages?.[0]?.content?.trim();
          return [
            {
              id: recent.session_id,
              title: firstPrompt ? firstPrompt.slice(0, 60) : recent.session_id,
            },
          ];
        }
      } catch {
        // Ignore
      }
      return [];
    },

    async loadSession(sessionId: string): Promise<AIChatHistoryTurn[]> {
      const client = resolveClient();
      const data = await client.call<{
        session_id?: string | null;
        messages?: RawSessionMessage[];
      }>('frappe_ai.api.chat.get_recent_messages', {
        session_id: sessionId,
        limit: 50,
      });
      if (data && Array.isArray(data.messages)) {
        return pairHistoryTurns(data.messages);
      }
      return [];
    },
  };
}

/**
 * Probes `frappe_ai.api.get_settings` on the connected Frappe site and, if `frappe_ai` is
 * installed and enabled (and no custom transport has already been registered via
 * `AiRegistry.setTransport`), automatically registers `createFrappeAiRealtimeTransport()`.
 *
 * Returns a cleanup callback that unregisters the auto-connected transport if still active.
 */
export async function autoConnectFrappeAiTransport(
  options: FrappeAiRealtimeTransportOptions = {}
): Promise<() => void> {
  if (AiRegistry.getTransport()) {
    return () => {};
  }

  const client = options.client ?? getFrappeClient();
  try {
    const settings = await client.call<{ enabled?: boolean }>('frappe_ai.api.get_settings');
    if (!settings?.enabled) {
      return () => {};
    }
    // Re-check after async probe so we never clobber an extension's custom transport
    if (AiRegistry.getTransport()) {
      return () => {};
    }
    const transport = createFrappeAiRealtimeTransport(options);
    AiRegistry.setTransport(transport);
    return () => {
      if (AiRegistry.getTransport() === transport) {
        AiRegistry.setTransport(null);
      }
    };
  } catch {
    // frappe_ai is not installed or unavailable on this bench — keep local fallback quietly.
    return () => {};
  }
}
