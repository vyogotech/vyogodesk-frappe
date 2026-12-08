// Which workspace is on screen, for the nav panes and active-item highlighting.
//
// Resolution order:
//   1. Explicit `/workspace/:workspaceName` route (also remembered in uiStore + sessionStorage)
//   2. Last selected workspace remembered in uiStore — so clicking any DocType, Report, or
//      Dashboard item in a workspace's sidebar retains that workspace instead of jumping back
//      to Home.
//   3. Direct deep-link inference: if no workspace is remembered yet, pick the workspace whose
//      sidebarTree contains the current route.
//   4. Default fallback: Home, else the first workspace (mirroring HomeRedirect).

import { useEffect, useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { useWorkspaces, type Workspace } from './useWorkspaces';
import { useUIStore } from '../store/uiStore';
import { matchesNavRoute, type SidebarNode } from '../lib/frappe/sidebarItems';

export { matchesNavRoute };

function treeContainsPath(nodes: readonly SidebarNode[], pathname: string): boolean {
  for (const node of nodes) {
    if (node.kind === 'link') {
      if (matchesNavRoute(pathname, node.route)) return true;
    } else if (node.items.some((item) => matchesNavRoute(pathname, item.route))) {
      return true;
    }
  }
  return false;
}

/**
 * Parsed from the pathname rather than useParams(), deliberately: the nav panes render in the
 * app SHELL (App.tsx), outside the route tree, where useParams() always returns {} — which made
 * every workspace show Home's items.
 */
function workspaceNameFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/workspace\/([^/]+)/);
  // Workspace names contain spaces ("Financial Reports"), so they arrive percent-encoded.
  return match ? decodeURIComponent(match[1]) : null;
}

export interface CurrentWorkspace {
  workspace: Workspace | null;
  workspaces: Workspace[];
  isLoading: boolean;
}

export function useCurrentWorkspace(): CurrentWorkspace {
  const { pathname } = useLocation();
  const { workspaces, isLoading } = useWorkspaces();
  const rememberedWorkspace = useUIStore((s) => s.currentWorkspace);
  const setCurrentWorkspace = useUIStore((s) => s.setCurrentWorkspace);

  const explicitName = workspaceNameFromPath(pathname);

  const workspace = useMemo(() => {
    if (!workspaces.length) return null;

    // 1. Explicit `/workspace/:name` route always wins.
    if (explicitName) {
      return workspaces.find((w) => w.name === explicitName) ?? null;
    }

    // 2. Retain the last selected workspace while navigating to lists, forms, or reports.
    if (rememberedWorkspace) {
      const remembered = workspaces.find((w) => w.name === rememberedWorkspace);
      if (remembered) return remembered;
    }

    // 3. Direct deep-link (e.g. opening `/doctype/Sales Invoice` in a new tab): match the
    //    workspace whose sidebar owns this route before falling back to Home.
    const inferred = workspaces.find((w) => treeContainsPath(w.sidebarTree, pathname));
    if (inferred) return inferred;

    // 4. Default fallback matching HomeRedirect.
    return workspaces.find((w) => w.name === 'Home') ?? workspaces[0] ?? null;
  }, [workspaces, explicitName, rememberedWorkspace, pathname]);

  // Remember the active workspace whenever the user visits a `/workspace/:name` route
  // (or when a direct deep-link inferred one with no stored selection yet).
  useEffect(() => {
    if (!workspace) return;
    if (explicitName && rememberedWorkspace !== workspace.name) {
      setCurrentWorkspace(workspace.name);
    } else if (!rememberedWorkspace) {
      setCurrentWorkspace(workspace.name);
    }
  }, [explicitName, workspace, rememberedWorkspace, setCurrentWorkspace]);

  return { workspace, workspaces, isLoading };
}
