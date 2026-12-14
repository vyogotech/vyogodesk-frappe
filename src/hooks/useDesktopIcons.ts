import { useCallback, useEffect, useMemo, useState } from 'react';
import { PageRegistry } from '../core/registry/PageRegistry';
import { getFrappeClient } from '../lib/api/client';
import { usePageRegistryVersion } from './useRegistry';
import { useWorkspaces, type Workspace } from './useWorkspaces';

export interface FrappeInstalledApp {
  name: string;
  title: string;
  logo?: string;
  route?: string;
}

export interface FrappeDesktopIconRecord {
  name: string;
  label?: string;
  icon_type?: 'Link' | 'Folder' | 'App' | string;
  link_type?: 'Workspace Sidebar' | 'External' | 'DocType' | 'Report' | string;
  link_to?: string;
  link?: string;
  icon?: string;
  icon_image?: string;
  logo_url?: string;
  parent_icon?: string;
  sidebar?: string;
  app?: string;
  bg_color?: string;
  hidden?: 0 | 1 | boolean;
  idx?: number;
}

export interface DesktopTile {
  id: string;
  label: string;
  kind: 'app' | 'workspace' | 'link' | 'folder';
  icon?: string;
  logoUrl?: string;
  route?: string;
  external?: boolean;
  workspaceName?: string;
  appName?: string;
  children?: DesktopTile[];
}

const PINNED_STORAGE_KEY = 'vyogo_desktop_pinned_icons';

function readPinnedIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(PINNED_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

function writePinnedIds(ids: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PINNED_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage quota/privacy errors.
  }
}

interface ModuleDefRow {
  name: string;
  app_name?: string;
}

interface NormalizeAppRouteOptions {
  appName?: string;
  appModules?: ReadonlyMap<string, ReadonlySet<string>>;
  iconRecords?: readonly FrappeDesktopIconRecord[];
}

function normalizeAppRoute(
  route: string | undefined,
  workspaces: readonly Workspace[],
  options?: NormalizeAppRouteOptions
): {
  route: string;
  external: boolean;
  workspaceName?: string;
} {
  const resolveAppFallbackWorkspace = (): Workspace | undefined => {
    const appKey = options?.appName?.trim().toLowerCase();
    if (!appKey) return undefined;

    // 1. Check Desktop Icons explicitly tagged with this app that point to a permitted workspace
    if (options?.iconRecords?.length) {
      for (const rec of options.iconRecords) {
        if (rec.hidden || rec.icon_type === 'Folder' || rec.icon_type === 'App') continue;
        if ((rec.app || '').trim().toLowerCase() !== appKey) continue;
        const resolved = resolveDesktopIconRoute(rec, workspaces);
        if (resolved.workspaceName) {
          const ws = workspaces.find((w) => w.name === resolved.workspaceName);
          if (ws) return ws;
        }
      }
    }

    // 2. Match any Workspace whose `module` belongs to this app via Frappe `Module Def`
    const modulesForApp = options?.appModules?.get(appKey);
    if (modulesForApp && modulesForApp.size > 0) {
      const byModule = workspaces.find(
        (w) => w.module && modulesForApp.has(w.module.trim().toLowerCase())
      );
      if (byModule) return byModule;
    }

    return undefined;
  };

  if (!route || !route.trim()) {
    const targetWs =
      resolveAppFallbackWorkspace() ??
      workspaces.find((w) => w.name === 'Home') ??
      workspaces[0];
    return {
      route: targetWs ? `/workspace/${encodeURIComponent(targetWs.name)}` : '/',
      external: false,
      workspaceName: targetWs?.name,
    };
  }
  const trimmed = route.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return { route: trimmed, external: true };
  }
  // Map Frappe Desk routes (`/desk/home`, `/app/accounting`, `/desk/people`, `/desk`) into Vyogo Desk SPA routes
  const deskMatch = trimmed.match(/^\/(?:desk|app)(?:\/(.+))?$/i);
  if (deskMatch) {
    const slug = (deskMatch[1] || 'home').replace(/\/+$/, '').toLowerCase();
    const matchedWs = workspaces.find(
      (w) =>
        w.name.toLowerCase() === slug ||
        w.label.toLowerCase() === slug ||
        w.name.toLowerCase().replace(/\s+/g, '-') === slug
    );
    if (matchedWs) {
      return {
        route: `/workspace/${encodeURIComponent(matchedWs.name)}`,
        external: false,
        workspaceName: matchedWs.name,
      };
    }
    const appWs = resolveAppFallbackWorkspace();
    if (appWs) {
      return {
        route: `/workspace/${encodeURIComponent(appWs.name)}`,
        external: false,
        workspaceName: appWs.name,
      };
    }
    const home = workspaces.find((w) => w.name === 'Home') ?? workspaces[0];
    return {
      route: home ? `/workspace/${encodeURIComponent(home.name)}` : '/',
      external: false,
      workspaceName: home?.name,
    };
  }
  // Other first-party Frappe web apps mounted on the same host (e.g. `/hrms`, `/crm`, `/helpdesk`, `/insights`)
  return { route: trimmed, external: true };
}

export function resolveDesktopIconRoute(
  record: FrappeDesktopIconRecord,
  workspaces: readonly Workspace[]
): { route?: string; external: boolean; workspaceName?: string } {
  const linkType = (record.link_type || '').trim();
  const linkTo = (record.link_to || '').trim();
  const rawLink = (record.link || '').trim();

  if (linkType === 'External' || /^https?:\/\//i.test(rawLink)) {
    return { route: rawLink || linkTo || undefined, external: true };
  }
  if (linkType === 'DocType' && linkTo) {
    return { route: `/doctype/${encodeURIComponent(linkTo)}`, external: false };
  }
  if (linkType === 'Report' && linkTo) {
    return { route: `/reports/${encodeURIComponent(linkTo)}`, external: false };
  }
  if (linkType === 'Page') {
    return linkTo && PageRegistry.has(linkTo)
      ? { route: `/page/${encodeURIComponent(linkTo)}`, external: false }
      : { route: undefined, external: false };
  }

  // Workspace Sidebar or label match
  const candidates = [linkTo, record.sidebar, record.label, record.name]
    .filter((v): v is string => Boolean(v && v.trim()))
    .map((v) => v.trim().toLowerCase());

  for (const candidate of candidates) {
    const matched = workspaces.find(
      (w) =>
        w.name.toLowerCase() === candidate ||
        w.label.toLowerCase() === candidate
    );
    if (matched) {
      return {
        route: `/workspace/${encodeURIComponent(matched.name)}`,
        external: false,
        workspaceName: matched.name,
      };
    }
  }

  if (rawLink) {
    return normalizeAppRoute(rawLink, workspaces);
  }

  return { route: undefined, external: false };
}

export function buildDesktopTiles(
  apps: readonly FrappeInstalledApp[],
  iconRecords: readonly FrappeDesktopIconRecord[],
  workspaces: readonly Workspace[],
  appModules?: ReadonlyMap<string, ReadonlySet<string>>
): { appTiles: DesktopTile[]; iconTiles: DesktopTile[] } {
  const appTiles: DesktopTile[] = apps.map((app) => {
    const target = normalizeAppRoute(app.route, workspaces, {
      appName: app.name,
      appModules,
      iconRecords,
    });
    return {
      id: `app:${app.name}`,
      label: app.title || app.name,
      kind: 'app',
      logoUrl: app.logo || undefined,
      route: target.route,
      external: target.external,
      workspaceName: target.workspaceName,
      appName: app.name,
    };
  });

  const visibleRecords = [...iconRecords]
    .filter((r) => !r.hidden)
    .sort((a, b) => (a.idx ?? 0) - (b.idx ?? 0));

  // If the Frappe site has populated `Desktop Icon` records, build Desk's hierarchical
  // Folder + Icon grid directly from them.
  if (visibleRecords.length > 0) {
    const childrenByParent = new Map<string, FrappeDesktopIconRecord[]>();
    const topLevel: FrappeDesktopIconRecord[] = [];

    for (const rec of visibleRecords) {
      if (rec.parent_icon) {
        const list = childrenByParent.get(rec.parent_icon) ?? [];
        list.push(rec);
        childrenByParent.set(rec.parent_icon, list);
      } else {
        topLevel.push(rec);
      }
    }

    const toTile = (rec: FrappeDesktopIconRecord): DesktopTile => {
      const label = rec.label || rec.name;
      const logoUrl = rec.logo_url || rec.icon_image || undefined;
      if (rec.icon_type === 'Folder') {
        const kids = (childrenByParent.get(rec.name) ?? childrenByParent.get(label) ?? []).map(toTile);
        return {
          id: `icon:${rec.name}`,
          label,
          kind: 'folder',
          icon: rec.icon || 'folder',
          logoUrl,
          children: kids,
        };
      }
      const target = resolveDesktopIconRoute(rec, workspaces);
      return {
        id: `icon:${rec.name}`,
        label,
        kind: rec.icon_type === 'App' ? 'app' : 'link',
        icon: rec.icon,
        logoUrl,
        route: target.route,
        external: target.external,
        workspaceName: target.workspaceName,
        appName: rec.app,
      };
    };

    const customTiles = topLevel.map(toTile);
    const customAppTiles = customTiles.filter((t) => t.kind === 'app');
    const nonAppCustomTiles = customTiles.filter((t) => t.kind !== 'app');

    // Merge installed apps (deduped by label/appName) with any App-type Desktop Icons
    const seenAppKeys = new Set(appTiles.map((t) => (t.appName || t.label).toLowerCase()));
    const mergedApps = [
      ...appTiles,
      ...customAppTiles.filter((t) => !seenAppKeys.has((t.appName || t.label).toLowerCase())),
    ];

    return {
      appTiles: mergedApps,
      iconTiles: nonAppCustomTiles,
    };
  }

  // Default Frappe v16 mode (`Desktop Settings.desktop_page === "Apps"` where `Desktop Icon` table
  // is empty): surface every permitted Workspace as a sleek Desktop App Icon tile.
  const workspaceTiles: DesktopTile[] = workspaces.map((ws) => ({
    id: `ws:${ws.name}`,
    label: ws.label,
    kind: 'workspace',
    icon: ws.icon,
    route: `/workspace/${encodeURIComponent(ws.name)}`,
    external: false,
    workspaceName: ws.name,
  }));

  return { appTiles, iconTiles: workspaceTiles };
}

export function useDesktopIcons() {
  const { workspaces, isLoading: workspacesLoading } = useWorkspaces();
  const pageRegistryVersion = usePageRegistryVersion();
  const [apps, setApps] = useState<FrappeInstalledApp[]>([]);
  const [iconRecords, setIconRecords] = useState<FrappeDesktopIconRecord[]>([]);
  const [moduleDefs, setModuleDefs] = useState<ModuleDefRow[]>([]);
  const [isLoadingMeta, setIsLoadingMeta] = useState(true);
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => readPinnedIds());

  useEffect(() => {
    let cancelled = false;
    setIsLoadingMeta(true);

    const client = getFrappeClient();
    Promise.all([
      client.call<FrappeInstalledApp[]>('frappe.apps.get_apps').catch(() => []),
      client
        .call<FrappeDesktopIconRecord[]>('frappe.client.get_list', {
          doctype: 'Desktop Icon',
          fields: [
            'name',
            'label',
            'icon_type',
            'link_type',
            'link_to',
            'link',
            'icon',
            'icon_image',
            'logo_url',
            'parent_icon',
            'sidebar',
            'app',
            'bg_color',
            'hidden',
            'idx',
          ],
          order_by: 'idx asc',
          limit_page_length: 200,
        })
        .catch(() => []),
      client
        .call<ModuleDefRow[]>('frappe.client.get_list', {
          doctype: 'Module Def',
          fields: ['name', 'app_name'],
          limit_page_length: 0,
        })
        .catch(() => []),
    ])
      .then(([fetchedApps, fetchedIcons, fetchedModules]) => {
        if (cancelled) return;
        setApps(Array.isArray(fetchedApps) ? fetchedApps : []);
        setIconRecords(Array.isArray(fetchedIcons) ? fetchedIcons : []);
        setModuleDefs(Array.isArray(fetchedModules) ? fetchedModules : []);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingMeta(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const appModules = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const row of moduleDefs) {
      const appKey = row.app_name?.trim().toLowerCase();
      const modName = row.name?.trim().toLowerCase();
      if (!appKey || !modName) continue;
      const set = map.get(appKey) ?? new Set<string>();
      set.add(modName);
      map.set(appKey, set);
    }
    return map;
  }, [moduleDefs]);

  const { appTiles, iconTiles } = useMemo(() => {
    void pageRegistryVersion;
    return buildDesktopTiles(apps, iconRecords, workspaces, appModules);
  }, [apps, iconRecords, workspaces, appModules, pageRegistryVersion]);

  const togglePin = useCallback((tileId: string) => {
    setPinnedIds((prev) => {
      const next = prev.includes(tileId)
        ? prev.filter((id) => id !== tileId)
        : [...prev, tileId];
      writePinnedIds(next);
      return next;
    });
  }, []);

  return {
    appTiles,
    iconTiles,
    hasCustomDesktopIcons: iconRecords.some((r) => !r.hidden),
    pinnedIds,
    togglePin,
    isLoading: workspacesLoading || isLoadingMeta,
  };
}
