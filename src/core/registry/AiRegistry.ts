// AiRegistry — subscribable registry for pluggable A2UI transports, model catalog,
// custom A2UI catalog components, and surface action handlers. Imports only TypeScript
// types from @a2ui/* so apps with AI disabled never pull the A2UI runtime into the initial bundle.

import type { ReactCatalogComponent } from '@a2ui/react';
import type {
  ActionPayload,
  ProcessableMessage,
  RendererCapabilities,
} from '@a2ui/web_core';
import type { GridAiSnapshot } from '../../components/ui/editable-grid/types';
import type { GanttAiSnapshot } from '../../components/ui/gantt/types';
import { createSubscribable } from './createSubscribable';

export interface AIModelOption {
  /** Model identifier sent to the backend (e.g. 'qwen3.5:9b', 'gemini-2.5-pro', 'claude-sonnet-4-6'). */
  id: string;
  /** Human-readable display name shown in the model selector. */
  label: string;
  /** Provider group name (e.g. 'Local / Ollama', 'Google', 'Anthropic', 'OpenAI'). */
  provider?: string;
  /** Short hint shown beneath the model label in the picker. */
  description?: string;
  /** Whether the model accepts uploaded documents/images (defaults to true). */
  supportsAttachments?: boolean;
}

export interface AIAttachment {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  /** Upload lifecycle state for the composer attachment chip. */
  status: 'uploading' | 'ready' | 'error';
  /** Uploaded Frappe File URL (populated when Frappe `upload_file` succeeds). */
  fileUrl?: string;
  /** Uploaded Frappe File document name (populated when available). */
  fileName?: string;
  /** Error message when status === 'error'. */
  error?: string;
  /** Client-only object URL preview for images; never serialized to backend. */
  previewUrl?: string;
}

export interface AIPageContext {
  route: string;
  doctype?: string;
  docname?: string;
  workspace?: string;
  report?: string;
  page?: string;
  /** Compact live snapshot of an active `EditableGrid` / `SheetView` when mounted. */
  grid?: GridAiSnapshot;
  /** Compact live snapshot of an active `GanttChart` / `GanttView` when mounted. */
  gantt?: GanttAiSnapshot;
}

export interface AISessionSummary {
  id: string;
  title: string;
  updatedAt?: string;
}

export interface AIChatHistoryTurn {
  id: string;
  prompt: string;
  summary?: string;
  surfaceId?: string;
  a2uiMessages?: ProcessableMessage[];
  attachments?: AIAttachment[];
  model?: string;
}

export interface AIChatPromptContext {
  sessionId?: string;
  route?: string;
  /** Selected model identifier from the AI model picker. */
  model?: string;
  /** Ready attachments uploaded/included with this turn. */
  attachments?: readonly AIAttachment[];
  /** Current Desk page context (DocType / record / workspace) when context chip is active. */
  pageContext?: AIPageContext;
  /** AbortSignal wired to the Stop button to cancel in-flight streaming requests. */
  signal?: AbortSignal;
  capabilities?: RendererCapabilities;
}

export interface AIChatResponse {
  /** Optional concise text caption accompanying or replacing an A2UI surface. */
  summary?: string;
  /** Surface identifier associated with `a2uiMessages`. */
  surfaceId?: string;
  /** Declarative A2UI messages (v0.8 / v0.9 / v1.0) to render in the assistant thread. */
  a2uiMessages?: ProcessableMessage[];
  /** Optional DocType drafted by the assistant. */
  targetDocType?: string;
  /** Optional field prefill values for a drafted DocType. */
  prefill?: Record<string, unknown>;
  /** Optional route to navigate to immediately after receiving the response. */
  navigateTo?: string;
  /** Optional backend conversation/session identifier for follow-up turns. */
  sessionId?: string;
}

/**
 * Callback invoked when a user triggers an action inside an A2UI surface.
 * Returning A2UI messages feeds them directly back into the surface's MessageProcessor.
 */
export type A2uiActionHandler = (
  action: ActionPayload
) => void | ProcessableMessage[] | Promise<void | ProcessableMessage[]>;

/** Pluggable backend transport for AIChatBar (e.g., Frappe AI Agent SSE, Gemini ADK, A2A). */
export interface AIChatTransport {
  sendPrompt(
    prompt: string,
    context?: AIChatPromptContext,
    onChunk?: (chunk: Partial<AIChatResponse>) => void
  ): Promise<AIChatResponse>;
  sendAction?(
    action: ActionPayload,
    context?: AIChatPromptContext
  ): Promise<AIChatResponse | void>;
  /** Optional dynamic model catalog loader (overrides static defaults when returning non-empty). */
  listModels?(): Promise<AIModelOption[]>;
  /** Optional custom attachment uploader (defaults to Frappe `upload_file` when omitted). */
  uploadAttachment?(file: File): Promise<Pick<AIAttachment, 'fileUrl' | 'fileName'>>;
  /** Optional recent sessions listing for the History popover. */
  listSessions?(): Promise<AISessionSummary[]>;
  /** Optional loader to restore turns for a selected past session. */
  loadSession?(sessionId: string): Promise<AIChatHistoryTurn[]>;
}

/** Default model options displayed when neither host nor transport provides a custom list. */
export const DEFAULT_AI_MODELS: readonly AIModelOption[] = Object.freeze([
  {
    id: 'vyogo-coder-25B',
    label: 'vyogo-coder-25B',
    provider: 'Vyogo AI',
    description: 'Default on-prem Frappe & ERPNext model',
    supportsAttachments: true,
  },
  {
    id: 'gemini-2.5-pro',
    label: 'Gemini 2.5 Pro',
    provider: 'Google',
    description: 'Multi-step reasoning & A2UI layouts',
    supportsAttachments: true,
  },
  {
    id: 'gemini-2.5-flash',
    label: 'Gemini 2.5 Flash',
    provider: 'Google',
    description: 'Fast everyday workspace assistance',
    supportsAttachments: true,
  },
  {
    id: 'claude-sonnet-4-6',
    label: 'Claude Sonnet 4.6',
    provider: 'Anthropic',
    description: 'Strong tool calling & document analysis',
    supportsAttachments: true,
  },
]);

const EMPTY_COMPONENTS: readonly ReactCatalogComponent[] = Object.freeze([]);
const EMPTY_HANDLERS: readonly A2uiActionHandler[] = Object.freeze([]);

class AiRegistryImpl {
  private components: readonly ReactCatalogComponent[] = EMPTY_COMPONENTS;
  private transport: AIChatTransport | null = null;
  private actionHandlers: readonly A2uiActionHandler[] = EMPTY_HANDLERS;
  private models: readonly AIModelOption[] | null = null;
  private activePageContextPatch: Partial<AIPageContext> | null = null;
  private subscribable = createSubscribable();

  subscribe = this.subscribable.subscribe;
  getSnapshot = this.subscribable.getSnapshot;

  /** Register a custom React/WebComponent A2UI catalog entry (deduped by component name). */
  registerComponent(component: ReactCatalogComponent): () => void {
    const existingIdx = this.components.findIndex((c) => c.name === component.name);
    this.components =
      existingIdx >= 0
        ? [
            ...this.components.slice(0, existingIdx),
            component,
            ...this.components.slice(existingIdx + 1),
          ]
        : [...this.components, component];
    this.subscribable.notify();

    return () => {
      const next = this.components.filter((c) => c !== component);
      if (next.length !== this.components.length) {
        this.components = next.length === 0 ? EMPTY_COMPONENTS : next;
        this.subscribable.notify();
      }
    };
  }

  getComponents(): readonly ReactCatalogComponent[] {
    return this.components;
  }

  /** Set (or clear with `null`) the active AI chat transport used by AIChatBar. */
  setTransport(transport: AIChatTransport | null): () => void {
    this.transport = transport;
    this.subscribable.notify();

    return () => {
      if (this.transport === transport) {
        this.transport = null;
        this.subscribable.notify();
      }
    };
  }

  getTransport(): AIChatTransport | null {
    return this.transport;
  }

  /** Configure the available models displayed in the AI Model Selector (`null` resets to defaults). */
  setModels(models: readonly AIModelOption[] | null): () => void {
    this.models = models ? [...models] : null;
    this.subscribable.notify();

    return () => {
      this.models = null;
      this.subscribable.notify();
    };
  }

  /** Returns host-configured models, or `DEFAULT_AI_MODELS` when none are explicitly set. */
  getModels(): readonly AIModelOption[] {
    return this.models && this.models.length > 0 ? this.models : DEFAULT_AI_MODELS;
  }

  /** Returns `true` when host/extension explicitly configured a custom model list. */
  hasCustomModels(): boolean {
    return Boolean(this.models && this.models.length > 0);
  }

  /** Subscribe a global handler for A2UI surface actions (e.g., extension-defined commands). */
  onAction(handler: A2uiActionHandler): () => void {
    this.actionHandlers = [...this.actionHandlers, handler];
    this.subscribable.notify();

    return () => {
      const next = this.actionHandlers.filter((h) => h !== handler);
      if (next.length !== this.actionHandlers.length) {
        this.actionHandlers = next.length === 0 ? EMPTY_HANDLERS : next;
        this.subscribable.notify();
      }
    };
  }

  getActionHandlers(): readonly A2uiActionHandler[] {
    return this.actionHandlers;
  }

  /** Dispatch an action payload directly to all subscribed `AiRegistry.onAction` handlers. */
  async dispatchAction(action: ActionPayload): Promise<void> {
    for (const handler of this.actionHandlers) {
      await handler(action);
    }
  }

  /**
   * Publish live view metadata (such as `grid` snapshot) into `AIPageContext`
   * so `AIChatBar` has real-time context without DOM scraping. Returns a cleanup disposer.
   */
  setActivePageContextPatch(patch: Partial<AIPageContext> | null): () => void {
    if (patch === null) {
      if (this.activePageContextPatch !== null) {
        this.activePageContextPatch = null;
        this.subscribable.notify();
      }
      return () => {};
    }

    const nextPatch: Partial<AIPageContext> = {
      ...(this.activePageContextPatch ?? {}),
      ...patch,
    };
    this.activePageContextPatch = nextPatch;
    this.subscribable.notify();

    return () => {
      if (!this.activePageContextPatch) return;
      const copy: Partial<AIPageContext> = { ...this.activePageContextPatch };
      let changed = false;
      for (const key of Object.keys(patch) as Array<keyof AIPageContext>) {
        if (copy[key] === patch[key]) {
          delete copy[key];
          changed = true;
        }
      }
      if (changed) {
        this.activePageContextPatch = Object.keys(copy).length > 0 ? copy : null;
        this.subscribable.notify();
      }
    };
  }

  getActivePageContextPatch(): Partial<AIPageContext> | null {
    return this.activePageContextPatch;
  }

  /** Reset all AI registrations (primarily for tests). */
  clear(): void {
    this.components = EMPTY_COMPONENTS;
    this.transport = null;
    this.actionHandlers = EMPTY_HANDLERS;
    this.models = null;
    this.activePageContextPatch = null;
    this.subscribable.notify();
  }
}

export const AiRegistry = new AiRegistryImpl();
