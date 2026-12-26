import {
  AiRegistry,
  type AIChatPromptContext,
  type AIChatResponse,
} from '../../core/registry/AiRegistry';
import type { DocTypeMeta } from '../../core/types';
import { docTypeMetaToZod, zodIssuesToFieldErrors } from '../frappe/metaToZod';
import { buildDocDraftA2uiMessages } from './a2uiAdapters';

export interface AIPrefillData {
  targetDocType: string;
  prefill: Record<string, unknown>;
}

/**
 * Service handling AI chat prompt parsing, DocType draft extraction, and A2UI surface
 * orchestration. Delegates to any registered `AiRegistry` transport when configured, and
 * falls back to local natural-language DocType drafting with A2UI v1.0 preview surfaces.
 */
export class AIChatService {
  /**
   * Local fallback parser converting a natural language query into a target DocType and
   * extracted field prefill values.
   */
  static async parseQueryToDoc(query: string): Promise<AIPrefillData> {
    await new Promise((resolve) => setTimeout(resolve, 150));

    const q = query.toLowerCase();
    let targetDocType = 'Task';
    let prefill: Record<string, unknown> = { description: query };

    if (q.includes('customer')) {
      targetDocType = 'Customer';
      const nameMatch = query.match(/named\s+([a-zA-Z\s]+)/i);
      prefill = {
        customer_name: nameMatch ? nameMatch[1].trim() : 'New Customer',
        customer_group: 'Commercial',
        territory: 'All Territories',
      };
    } else if (q.includes('invoice')) {
      targetDocType = 'Sales Invoice';
      prefill = {
        customer: 'Walk In',
        due_date: new Date(Date.now() + 86_400_000 * 7).toISOString().split('T')[0],
      };
    } else if (q.includes('todo')) {
      targetDocType = 'ToDo';
      prefill = {
        description: query,
        status: 'Open',
      };
    } else if (q.includes('lead')) {
      targetDocType = 'Lead';
      const nameMatch = query.match(/for\s+([a-zA-Z\s]+)/i);
      prefill = {
        lead_name: nameMatch ? nameMatch[1].trim() : 'New Lead',
        status: 'Lead',
      };
    }

    return { targetDocType, prefill };
  }

  /**
   * Sends a prompt to the active `AiRegistry` transport (streaming A2UI messages if supported),
   * or falls back to `parseQueryToDoc` with a generated A2UI v1.0 `FrappeDraftPreview` surface.
   */
  static async sendPrompt(
    prompt: string,
    context?: AIChatPromptContext,
    onChunk?: (chunk: Partial<AIChatResponse>) => void
  ): Promise<AIChatResponse> {
    const transport = AiRegistry.getTransport();
    if (transport) {
      return transport.sendPrompt(prompt, context, onChunk);
    }

    const { targetDocType, prefill } = await this.parseQueryToDoc(prompt);
    const surfaceId = `draft-${Date.now()}`;
    return {
      summary: `Opened new ${targetDocType} form with extracted fields.`,
      surfaceId,
      a2uiMessages: buildDocDraftA2uiMessages(surfaceId, targetDocType, prefill, prompt),
      targetDocType,
      prefill,
      navigateTo: `/doctype/${encodeURIComponent(targetDocType)}/new`,
    };
  }

  /** Validate an AI-extracted partial prefill payload against `DocTypeMeta` in `prefill` mode. */
  static validatePrefillWithMeta(
    meta: DocTypeMeta,
    prefill: Record<string, unknown>,
    childMetas?: Record<string, DocTypeMeta>
  ): { ok: true; data: Record<string, unknown> } | { ok: false; errors: Record<string, string> } {
    const schema = docTypeMetaToZod(meta, { mode: 'prefill', childMetas });
    const parsed = schema.safeParse(prefill);
    if (parsed.success) {
      return { ok: true, data: parsed.data };
    }
    return { ok: false, errors: zodIssuesToFieldErrors(parsed.error) };
  }
}
