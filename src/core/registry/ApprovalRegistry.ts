import { getFrappeClient } from '../../lib/api/client';
import type { Document, FrappeFilter } from '../types';
import { createSubscribable } from './createSubscribable';

export interface ApprovalAction {
  id: string;
  label: string;
  /** Marks action as requiring user confirmation (e.g. Reject / Cancel). */
  destructive?: boolean;
  /** Execute this approval action against the target item. */
  execute: (item: PendingApprovalItem) => Promise<void>;
}

export interface PendingApprovalItem {
  name: string;
  reference_doctype: string;
  reference_name: string;
  /** Optional friendly title (e.g. employee name / subject) shown alongside the document ID. */
  title?: string;
  /** Optional secondary metadata snippet (e.g. leave type or claimed amount). */
  subtitle?: string;
  workflow_state?: string;
  status: 'Open' | 'Completed' | string;
  creation?: string;
  modified?: string;
  /** Registry source or rule ID that produced this item. */
  sourceId?: string;
  /**
   * Declarative quick actions attached by a DocType approval rule or custom source.
   * When omitted, the UI queries Frappe Workflow transitions dynamically via `get_transitions`.
   */
  actions?: ApprovalAction[];
}

export interface ApprovalSource {
  id: string;
  /**
   * Optional Frappe app name required for this source (e.g. `'hrms'`).
   * If omitted, the source runs on every bench. If specified, it is skipped silently with zero
   * API calls whenever that app is absent from `frappe.utils.change_log.get_versions`.
   */
  app?: string;
  /** Lower priority wins when deduplicating the same document (`0` default for Workflow). */
  priority?: number;
  fetch: (args: { user: string; limit: number }) => Promise<PendingApprovalItem[]>;
}

export interface DocTypeApprovalActionRule {
  id: string;
  label: string;
  destructive?: boolean;
  /** Field values applied onto the document before saving/submitting. */
  setFields: Record<string, unknown>;
  /** Submit the document after updating fields (`Submit` vs `Save`). Defaults to `false`. */
  submit?: boolean;
}

export interface DocTypeApprovalRule {
  id: string;
  doctype: string;
  /**
   * Optional Frappe app name required for this DocType (e.g. `'hrms'`).
   * Skipped cleanly with zero network requests if that app is not installed on the bench.
   */
  app?: string;
  /** Priority used during deduplication across sources/rules (defaults to `10`). */
  priority?: number;
  /** Link -> User field storing the assigned approver (e.g. `'leave_approver'`, `'approver'`). */
  approverField: string;
  /** Extra filters selecting pending records (e.g. `[['docstatus', '=', 0], ['status', '=', 'Open']]`). */
  pendingFilters?: FrappeFilter[];
  /** Optional field used as the display title (e.g. `'employee_name'`). */
  titleField?: string;
  /** Optional field rendered as a concise subtitle (e.g. `'leave_type'`). */
  subtitleField?: string;
  /** Additional fields to fetch when `formatSubtitle` needs multiple columns. */
  extraFields?: string[];
  /** Custom formatter for the item's subtitle given the fetched row. */
  formatSubtitle?: (row: Record<string, unknown>) => string | undefined;
  /** Field holding the current status label shown in the badge (defaults to `'status'`). */
  statusField?: string;
  /** Quick actions available directly from the Personal Dashboard row. */
  actions?: DocTypeApprovalActionRule[];
}

interface RegisteredEntry {
  kind: 'source' | 'rule';
  id: string;
  app?: string;
  priority: number;
  source?: ApprovalSource;
  rule?: DocTypeApprovalRule;
}

const DEFAULT_WORKFLOW_LIMIT = 25;

let cachedInstalledApps: Set<string> | null = null;
let inFlightInstalledApps: Promise<Set<string>> | null = null;

/**
 * Reset the cached set of installed Frappe apps (intended for tests and session changes).
 */
export function resetInstalledAppsCache(): void {
  cachedInstalledApps = null;
  inFlightInstalledApps = null;
}

/**
 * Resolve installed Frappe apps via `frappe.utils.change_log.get_versions`.
 * Cached once a non-empty app dict is obtained so optional app-scoped approval rules can be
 * gated with zero extra requests across dashboard refreshes.
 */
export async function getInstalledApps(): Promise<Set<string>> {
  if (cachedInstalledApps) {
    return cachedInstalledApps;
  }
  if (inFlightInstalledApps) {
    return inFlightInstalledApps;
  }

  inFlightInstalledApps = getFrappeClient()
    .call<Record<string, unknown>>('frappe.utils.change_log.get_versions')
    .then((versions) => {
      const apps =
        versions && typeof versions === 'object'
          ? new Set(Object.keys(versions).filter(Boolean))
          : new Set<string>();
      if (apps.size > 0) {
        cachedInstalledApps = apps;
      }
      return apps;
    })
    .catch((error) => {
      console.debug('[ApprovalRegistry] Could not inspect installed apps via get_versions:', error);
      return new Set<string>();
    })
    .finally(() => {
      inFlightInstalledApps = null;
    });

  return inFlightInstalledApps;
}

/**
 * Core Frappe `Workflow Action` query — always available on every Frappe bench regardless of
 * installed apps.
 */
export async function fetchWorkflowActionApprovals(
  limit = DEFAULT_WORKFLOW_LIMIT
): Promise<PendingApprovalItem[]> {
  const { rows } = await getFrappeClient().getList<Record<string, unknown>>({
    doctype: 'Workflow Action',
    fields: [
      'name',
      'reference_doctype',
      'reference_name',
      'workflow_state',
      'status',
      'creation',
      'modified',
    ],
    filters: [['status', '=', 'Open']],
    orderBy: 'modified desc',
    pageLength: limit,
  });

  return rows
    .filter((row) => typeof row.reference_doctype === 'string' && typeof row.reference_name === 'string')
    .map((row) => ({
      name: String(row.name ?? ''),
      reference_doctype: String(row.reference_doctype),
      reference_name: String(row.reference_name),
      workflow_state:
        typeof row.workflow_state === 'string' && row.workflow_state
          ? row.workflow_state
          : undefined,
      status: typeof row.status === 'string' ? row.status : 'Open',
      creation: typeof row.creation === 'string' ? row.creation : undefined,
      modified: typeof row.modified === 'string' ? row.modified : undefined,
      sourceId: 'workflow-action',
    }));
}

async function executeDocTypeApprovalAction(
  doctype: string,
  name: string,
  actionRule: DocTypeApprovalActionRule
): Promise<void> {
  const client = getFrappeClient();
  const { doc } = await client.getDoc(doctype, name);
  const updated: Document = {
    ...doc,
    ...actionRule.setFields,
  };
  await client.saveDoc(updated, actionRule.submit ? 'Submit' : 'Save');
}

function buildRuleFields(rule: DocTypeApprovalRule): string[] {
  const fields = new Set<string>([
    'name',
    'creation',
    'modified',
    rule.statusField ?? 'status',
  ]);
  if (rule.titleField) fields.add(rule.titleField);
  if (rule.subtitleField) fields.add(rule.subtitleField);
  if (rule.extraFields) {
    for (const f of rule.extraFields) {
      if (f) fields.add(f);
    }
  }
  return Array.from(fields);
}

function readStringOrNumber(value: unknown): string | undefined {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed || undefined;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  return undefined;
}

async function fetchDocTypeApprovalRule(
  rule: DocTypeApprovalRule,
  user: string,
  limit: number
): Promise<PendingApprovalItem[]> {
  if (!user) return [];

  const statusField = rule.statusField ?? 'status';
  const filters: FrappeFilter[] = [
    [rule.approverField, '=', user],
    ...(rule.pendingFilters ?? []),
  ];

  const { rows } = await getFrappeClient().getList<Record<string, unknown>>({
    doctype: rule.doctype,
    fields: buildRuleFields(rule),
    filters,
    orderBy: 'modified desc',
    pageLength: limit,
  });

  return rows
    .filter((row) => typeof row.name === 'string' && row.name.length > 0)
    .map((row) => {
      const docName = String(row.name);
      const statusLabel = readStringOrNumber(row[statusField]);
      const title = rule.titleField ? readStringOrNumber(row[rule.titleField]) : undefined;
      const subtitle = rule.formatSubtitle
        ? rule.formatSubtitle(row)
        : rule.subtitleField
          ? readStringOrNumber(row[rule.subtitleField])
          : undefined;

      return {
        name: `${rule.doctype}::${docName}`,
        reference_doctype: rule.doctype,
        reference_name: docName,
        title,
        subtitle,
        workflow_state: statusLabel,
        status: 'Open',
        creation: typeof row.creation === 'string' ? row.creation : undefined,
        modified: typeof row.modified === 'string' ? row.modified : undefined,
        sourceId: rule.id,
        actions: rule.actions?.map((actionRule) => ({
          id: actionRule.id,
          label: actionRule.label,
          destructive: actionRule.destructive,
          execute: async (item) => {
            await executeDocTypeApprovalAction(
              item.reference_doctype,
              item.reference_name,
              actionRule
            );
          },
        })),
      };
    });
}

function compareTimestampDesc(a: PendingApprovalItem, b: PendingApprovalItem): number {
  const tsA = a.modified || a.creation || '';
  const tsB = b.modified || b.creation || '';
  if (tsA === tsB) return 0;
  return tsB.localeCompare(tsA);
}

const entries = new Map<string, RegisteredEntry>();
const subscribable = createSubscribable();

/**
 * Registry for Personal Dashboard "Needs My Approval" sources and declarative DocType approval
 * rules. Core Workflow Actions and optional app-gated rules (such as HRMS documents) register
 * here, and extensions may add or override entries via `host.approvals`.
 */
export const ApprovalRegistry = {
  /**
   * Register (or replace by `source.id`) a custom async approval fetcher.
   * Returns an unregister function.
   */
  registerSource(source: ApprovalSource): () => void {
    entries.set(source.id, {
      kind: 'source',
      id: source.id,
      app: source.app,
      priority: source.priority ?? 5,
      source,
    });
    subscribable.notify();
    return () => {
      if (entries.get(source.id)?.source === source) {
        entries.delete(source.id);
        subscribable.notify();
      }
    };
  },

  /**
   * Register (or replace by `rule.id`) a declarative approver-field rule for a DocType.
   * Returns an unregister function.
   */
  registerDocType(rule: DocTypeApprovalRule): () => void {
    entries.set(rule.id, {
      kind: 'rule',
      id: rule.id,
      app: rule.app,
      priority: rule.priority ?? 10,
      rule,
    });
    subscribable.notify();
    return () => {
      if (entries.get(rule.id)?.rule === rule) {
        entries.delete(rule.id);
        subscribable.notify();
      }
    };
  },

  remove(id: string): void {
    if (entries.delete(id)) {
      subscribable.notify();
    }
  },

  clear(): void {
    entries.clear();
    resetInstalledAppsCache();
    subscribable.notify();
  },

  getSources(): ApprovalSource[] {
    return Array.from(entries.values())
      .filter((e): e is RegisteredEntry & { source: ApprovalSource } => e.kind === 'source' && Boolean(e.source))
      .map((e) => e.source);
  },

  getDocTypeRules(): DocTypeApprovalRule[] {
    return Array.from(entries.values())
      .filter((e): e is RegisteredEntry & { rule: DocTypeApprovalRule } => e.kind === 'rule' && Boolean(e.rule))
      .map((e) => e.rule);
  },

  subscribe: subscribable.subscribe,
  getSnapshot: subscribable.getSnapshot,

  /**
   * Fetch pending approvals across all registered sources and declarative rules.
   *
   * - If no entries are registered yet (e.g. isolated unit tests before `initializeFramework()`),
   *   falls back directly to core Frappe `Workflow Action`.
   * - Entries declaring `.app` only run when that app appears in `getInstalledApps()`, ensuring
   *   missing optional apps (e.g. when `hrms` is not installed) produce zero 404 requests.
   * - Individual source failures (`403` DocPerm, offline doc, etc.) are isolated so other sources
   *   still render.
   * - Results are deduplicated by `${reference_doctype}::${reference_name}` (lowest `priority` wins,
   *   so an active Frappe Workflow overrides a fallback DocType rule).
   */
  async fetchAll(user = '', limit = DEFAULT_WORKFLOW_LIMIT): Promise<PendingApprovalItem[]> {
    const activeEntries = Array.from(entries.values()).sort((a, b) => a.priority - b.priority);

    if (activeEntries.length === 0) {
      return fetchWorkflowActionApprovals(limit);
    }

    const needsAppCheck = activeEntries.some((entry) => Boolean(entry.app));
    const installedApps = needsAppCheck ? await getInstalledApps() : null;

    const applicableEntries = activeEntries.filter(
      (entry) => !entry.app || Boolean(installedApps?.has(entry.app))
    );

    const settled = await Promise.all(
      applicableEntries.map(async (entry) => {
        try {
          if (entry.kind === 'source' && entry.source) {
            return await entry.source.fetch({ user, limit });
          }
          if (entry.kind === 'rule' && entry.rule) {
            return await fetchDocTypeApprovalRule(entry.rule, user, limit);
          }
          return [];
        } catch (error) {
          console.debug(`[ApprovalRegistry] Source "${entry.id}" skipped after error:`, error);
          return [];
        }
      })
    );

    const deduped = new Map<string, PendingApprovalItem>();
    for (const group of settled) {
      for (const item of group) {
        const key = `${item.reference_doctype}::${item.reference_name}`;
        if (!deduped.has(key)) {
          deduped.set(key, item);
        }
      }
    }

    return Array.from(deduped.values())
      .sort(compareTimestampDesc)
      .slice(0, limit);
  },
};
