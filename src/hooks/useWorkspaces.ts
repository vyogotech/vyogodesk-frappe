import { useQuery } from '@tanstack/react-query';
import { getFrappeClient } from '../lib/api/client';
import {
  buildSidebarTree,
  type SidebarItemRow,
  type SidebarNode,
} from '../lib/frappe/sidebarItems';

export interface WorkspaceShortcut {
  name: string;
  label: string;
  type?: string;
  link_to?: string;
  icon?: string;
}

export interface WorkspaceWidget {
  id: string;
  type: 'shortcut' | 'chart' | 'number_card' | 'quick_list' | 'card' | 'header' | 'spacer' | 'onboarding';
  data: {
    shortcut_name?: string;
    chart_name?: string;
    number_card_name?: string;
    quick_list_name?: string;
    card_name?: string;
    text?: string;
    onboarding_name?: string;
    label?: string;
    col: number;
    links?: { label?: string; link_type?: string; link_to?: string }[];
  };
}

export interface WorkspaceLink {
  label: string;
  link_type: string;
  link_to: string;
  type: string;
  dependencies?: string;
  icon?: string;
  hidden?: 0 | 1;
  /** Query Reports route differently from standard (doctype-bound) Reports. */
  is_query_report?: 0 | 1;
}

export interface Workspace {
  name: string;
  label: string;
  icon?: string;
  module?: string;
  shortcuts: WorkspaceShortcut[];
  widgets: WorkspaceWidget[];
  links: WorkspaceLink[];
  cards: WorkspaceCardGroup[];
  quickLists: WorkspaceQuickList[];
  /** Sidebar navigation tree for this workspace: top-level links plus collapsible sections,
   *  resolved from Frappe v17 `Workspace.sidebar_items`, Frappe v16 `Sidebar` DocType, or
   *  synthesized from Frappe v15 `Workspace.shortcuts` + `Workspace.links` Card Breaks. */
  sidebarTree: SidebarNode[];
}

/** A "Card Break" and the Link rows it owns — the workspace `card` content block renders one. */
export interface WorkspaceCardGroup {
  label: string;
  icon?: string;
  links: WorkspaceLink[];
}

export interface WorkspaceQuickList {
  label: string;
  document_type: string;
  quick_list_filter?: string;
}

interface WorkspaceListRow {
  name: string;
  title?: string;
  icon?: string;
  module?: string;
  parent_page?: string | null;
  public?: 0 | 1;
  is_hidden?: 0 | 1;
  sequence_id?: number;
}

interface WorkspaceShortcutRow {
  idx?: number;
  label?: string;
  type?: string;
  link_to?: string;
  icon?: string;
  url?: string;
}

/** Row of Workspace's `quick_lists` child table (doctype: "Workspace Quick List", istable=1). */
interface WorkspaceQuickListRow {
  label?: string;
  document_type?: string;
  /** Stored as a JS array literal, not strict JSON — Frappe evaluates it (process_filter_expression). */
  quick_list_filter?: string;
}

interface WorkspaceLinkRow {
  label?: string;
  link_type?: string;
  link_to?: string;
  type?: string;
  dependencies?: string;
  icon?: string;
  hidden?: 0 | 1;
  is_query_report?: 0 | 1;
  link_count?: number;
}

interface SidebarListRow {
  name: string;
  title?: string;
  module?: string;
  header_icon?: string;
}

interface ResolvedSidebarDoc {
  name: string;
  title?: string;
  module?: string;
  items: SidebarItemRow[];
}

/**
 * Fetches Frappe v16 `Sidebar` documents (where Desk stores module navigation trees).
 * Gracefully returns empty lookup maps on Frappe v15 / v17 or benches without `Sidebar` read access.
 */
async function fetchModuleSidebars(): Promise<{
  byName: Map<string, ResolvedSidebarDoc>;
  byModule: Map<string, ResolvedSidebarDoc>;
}> {
  const byName = new Map<string, ResolvedSidebarDoc>();
  const byModule = new Map<string, ResolvedSidebarDoc>();
  const client = getFrappeClient();

  try {
    const rows = await client.call<SidebarListRow[]>('frappe.client.get_list', {
      doctype: 'Sidebar',
      fields: ['name', 'title', 'module', 'header_icon'],
      limit_page_length: 0,
    });

    if (!Array.isArray(rows) || rows.length === 0) {
      return { byName, byModule };
    }

    await Promise.all(
      rows.map(async (row) => {
        try {
          const { doc } = await client.getDoc('Sidebar', row.name);
          const raw = doc as unknown as {
            title?: string;
            module?: string;
            items?: SidebarItemRow[];
          };
          const items = Array.isArray(raw.items) ? raw.items : [];
          if (items.length === 0) return;

          const entry: ResolvedSidebarDoc = {
            name: row.name,
            title: raw.title || row.title || row.name,
            module: raw.module || row.module,
            items,
          };
          byName.set(entry.name.toLowerCase(), entry);
          if (entry.title) byName.set(entry.title.toLowerCase(), entry);
          if (entry.module) byModule.set(entry.module.toLowerCase(), entry);
        } catch {
          // One unreadable Sidebar doc should not block other modules.
        }
      })
    );
  } catch {
    // Frappe v15 / v17 or benches without the `Sidebar` DocType fall through cleanly.
  }

  return { byName, byModule };
}

/**
 * Synthesizes Desk-compatible `SidebarItemRow[]` from a Workspace's `shortcuts` and `links`
 * Card Break groups when neither `Workspace.sidebar_items` (v17) nor `Sidebar.items` (v16) exist.
 */
function buildFallbackSidebarRows(
  workspaceShortcuts: readonly WorkspaceShortcutRow[],
  cards: readonly WorkspaceCardGroup[]
): SidebarItemRow[] {
  const rows: SidebarItemRow[] = [];
  let idx = 1;

  for (const sc of workspaceShortcuts) {
    if (!sc.link_to && !sc.url) continue;
    rows.push({
      idx: idx++,
      type: 'Link',
      label: sc.label || sc.link_to || '',
      link_type: sc.type || 'DocType',
      link_to: sc.link_to,
      url: sc.url,
      icon: sc.icon,
      child: 0,
    });
  }

  for (const card of cards) {
    const visibleLinks = card.links.filter((l) => !l.hidden && l.link_to);
    if (visibleLinks.length === 0) continue;
    rows.push({
      idx: idx++,
      type: 'Section Break',
      label: card.label,
      icon: card.icon,
      collapsible: 1,
      indent: 1,
      keep_closed: cards.length > 3 ? 1 : 0,
    });
    for (const link of visibleLinks) {
      rows.push({
        idx: idx++,
        type: 'Link',
        label: link.label || link.link_to,
        link_type: link.link_type || 'DocType',
        link_to: link.link_to,
        icon: link.icon,
        child: 1,
      });
    }
  }

  return rows;
}

/**
 * Real Workspace navigation + dashboard content across Frappe v15, v16, and v17:
 *
 * - Fetches public, visible top-level `Workspace` records via `frappe.client.get_list` and
 *   loads each workspace's full doc via `getDoc` (giving `content`, `links`, `shortcuts`,
 *   `quick_lists`, and on v17 `sidebar_items`).
 * - In parallel, fetches Frappe v16 `Sidebar` records (which hold the real module navigation
 *   trees on v16, where `Workspace.sidebar_items` does not exist) and matches each workspace
 *   by name or `module` (e.g., `Home` -> `Setup`, `Invoicing`/`Accounting` -> `Accounts`).
 * - Falls back to synthesizing a tree from `Workspace.shortcuts` + `Workspace.links` Card Break
 *   groups on Frappe v15 benches.
 */
export async function fetchWorkspaces(): Promise<Workspace[]> {
  const client = getFrappeClient();

  const [pages, moduleSidebars] = await Promise.all([
    client.call<WorkspaceListRow[]>('frappe.client.get_list', {
      doctype: 'Workspace',
      fields: ['name', 'title', 'icon', 'module', 'parent_page', 'public', 'is_hidden', 'sequence_id'],
      filters: { public: 1 },
      order_by: 'sequence_id asc',
      limit_page_length: 0,
    }),
    fetchModuleSidebars(),
  ]);

  const topLevel = (pages ?? []).filter((p) => !p.parent_page && !p.is_hidden);

  const resolved = await Promise.all(
    topLevel.map(async (page) => {
      try {
        const { doc } = await client.getDoc('Workspace', page.name);
        const raw = doc as unknown as {
          sidebar_items?: SidebarItemRow[];
          shortcuts?: WorkspaceShortcutRow[];
          links?: WorkspaceLinkRow[];
          quick_lists?: WorkspaceQuickListRow[];
          number_cards?: Array<{ number_card_name?: string; label?: string }>;
          charts?: Array<{ chart_name?: string; label?: string }>;
          content?: string;
          module?: string;
        };

        const workspaceModule = raw.module || page.module;

        const links: WorkspaceLink[] = (raw.links ?? []).map((link) => ({
          label: link.label || link.link_to || '',
          link_type: link.link_type || '',
          link_to: link.link_to || '',
          type: link.type || '',
          dependencies: link.dependencies || '',
          icon: link.icon,
          hidden: link.hidden,
          is_query_report: link.is_query_report,
        }));

        // `links` is FLAT: a "Card Break" row followed by the "Link" rows it owns, up to the
        // next Card Break.
        const cards: WorkspaceCardGroup[] = [];
        for (const row of raw.links ?? []) {
          if (row.type === 'Card Break') {
            cards.push({ label: row.label || '', icon: row.icon, links: [] });
          } else if (row.type === 'Link' && cards.length > 0 && !row.hidden) {
            cards[cards.length - 1].links.push({
              label: row.label || row.link_to || '',
              link_type: row.link_type || '',
              link_to: row.link_to || '',
              type: row.type || '',
              dependencies: row.dependencies || '',
              icon: row.icon,
              hidden: row.hidden,
              is_query_report: row.is_query_report,
            });
          }
        }

        // Resolve sidebar items across Frappe versions:
        // 1. Frappe v17: `Workspace.sidebar_items`
        // 2. Frappe v16: `Sidebar` DocType matched by workspace name, title, or module
        // 3. Frappe v15 fallback: synthesize from `Workspace.shortcuts` + `cards`
        const matchedModuleSidebar =
          moduleSidebars.byName.get(page.name.toLowerCase()) ??
          (page.title ? moduleSidebars.byName.get(page.title.toLowerCase()) : undefined) ??
          (workspaceModule ? moduleSidebars.byModule.get(workspaceModule.toLowerCase()) : undefined);

        const resolvedSidebarRows: SidebarItemRow[] =
          raw.sidebar_items && raw.sidebar_items.length > 0
            ? raw.sidebar_items
            : matchedModuleSidebar?.items.length
              ? matchedModuleSidebar.items
              : buildFallbackSidebarRows(raw.shortcuts ?? [], cards);

        const sidebarTree = buildSidebarTree(resolvedSidebarRows);

        const rawShortcutLinks = (raw.shortcuts ?? []).filter(
          (sc) => (!sc.type || sc.type === 'DocType' || sc.type === 'Report' || sc.type === 'Dashboard') && sc.link_to
        );
        const shortcuts: WorkspaceShortcut[] =
          rawShortcutLinks.length > 0
            ? rawShortcutLinks.map((sc, i) => ({
                name: `${page.name}-${i}`,
                label: sc.label || sc.link_to || '',
                type: sc.type || 'DocType',
                link_to: sc.link_to,
                icon: sc.icon,
              }))
            : resolvedSidebarRows
                .filter((item) => item.type === 'Link' && item.link_type === 'DocType' && item.link_to)
                .sort((a, b) => (a.idx ?? 0) - (b.idx ?? 0))
                .map((item, i) => ({
                  name: `${page.name}-${i}`,
                  label: item.label || item.link_to || '',
                  link_to: item.link_to,
                  icon: item.icon,
                }));

        // Frappe Workspace `content` JSON references `number_card` and `chart` blocks by their
        // child-table display `label` (e.g. "Employees on leave today"), whereas the real DocType
        // name lives in `raw.number_cards[].number_card_name` / `raw.charts[].chart_name`
        // (e.g. "Number of Employees on Leave (Today)"). Resolve labels to real names here.
        const numberCardByKey = new Map<string, { number_card_name: string; label?: string }>();
        for (const row of raw.number_cards ?? []) {
          if (!row.number_card_name) continue;
          const entry = { number_card_name: row.number_card_name, label: row.label };
          if (row.label) numberCardByKey.set(row.label.trim().toLowerCase(), entry);
          numberCardByKey.set(row.number_card_name.trim().toLowerCase(), entry);
        }

        const chartByKey = new Map<string, { chart_name: string; label?: string }>();
        for (const row of raw.charts ?? []) {
          if (!row.chart_name) continue;
          const entry = { chart_name: row.chart_name, label: row.label };
          if (row.label) chartByKey.set(row.label.trim().toLowerCase(), entry);
          chartByKey.set(row.chart_name.trim().toLowerCase(), entry);
        }

        let widgets: WorkspaceWidget[] = [];
        let widgetCounter = 0;
        try {
          const contentData = JSON.parse(raw.content || '[]') as Record<string, unknown>[];
          widgets = contentData.map((item) => {
            const type = item.type as WorkspaceWidget['type'];
            const data = { ...((item.data as WorkspaceWidget['data']) ?? { col: 12 }) };
            if (type === 'number_card' && data.number_card_name) {
              const matched = numberCardByKey.get(data.number_card_name.trim().toLowerCase());
              if (matched) {
                data.label = data.label || matched.label || data.number_card_name;
                data.number_card_name = matched.number_card_name;
              }
            } else if (type === 'chart' && data.chart_name) {
              const matched = chartByKey.get(data.chart_name.trim().toLowerCase());
              if (matched) {
                data.label = data.label || matched.label || data.chart_name;
                data.chart_name = matched.chart_name;
              }
            }
            return {
              id: String(item.id || `widget-${++widgetCounter}`),
              type,
              data,
            };
          });
        } catch (err) {
          console.error(`[useWorkspaces] Failed to parse content for "${page.name}":`, err);
        }

        const quickLists: WorkspaceQuickList[] = (raw.quick_lists ?? [])
          .filter((q) => q.document_type)
          .map((q) => ({
            label: q.label || q.document_type || '',
            document_type: q.document_type!,
            quick_list_filter: q.quick_list_filter,
          }));

        return {
          page: { ...page, module: workspaceModule },
          shortcuts,
          widgets,
          links,
          cards,
          quickLists,
          sidebarTree,
        };
      } catch (err) {
        // One workspace failing to load must not blank out every other one.
        console.error(`[useWorkspaces] Failed to load "${page.name}":`, err);
        return {
          page,
          shortcuts: [] as WorkspaceShortcut[],
          widgets: [] as WorkspaceWidget[],
          links: [] as WorkspaceLink[],
          cards: [] as WorkspaceCardGroup[],
          quickLists: [] as WorkspaceQuickList[],
          sidebarTree: [] as SidebarNode[],
        };
      }
    })
  );

  return resolved.map(({ page, shortcuts, widgets, links, cards, quickLists, sidebarTree }) => ({
    name: page.name,
    label: page.title || page.name,
    icon: page.icon,
    module: page.module,
    shortcuts,
    widgets,
    links,
    cards,
    quickLists,
    sidebarTree,
  }));
}

/** Shared across every caller — see the N+1 note above. */
export const WORKSPACES_QUERY_KEY = ['workspaces'] as const;

export const useWorkspaces = () => {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: WORKSPACES_QUERY_KEY,
    queryFn: fetchWorkspaces,
    // Workspace definitions are configuration, not transactional data; they barely change within
    // a session, and every nav pane asks for them on mount.
    staleTime: 5 * 60 * 1000,
  });

  return {
    workspaces: data ?? [],
    isLoading,
    error: error ? (error instanceof Error ? error.message : 'Failed to load workspaces') : null,
    refresh: refetch,
  };
};
