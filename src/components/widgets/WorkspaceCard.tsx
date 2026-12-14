import React from 'react';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { ArrowUpRight } from 'lucide-react';
import { PageRegistry } from '../../core/registry/PageRegistry';
import { usePageRegistryVersion } from '../../hooks/useRegistry';
import type { Workspace, WorkspaceWidget, WorkspaceLink } from '../../hooks/useWorkspaces';

interface WorkspaceCardProps {
  workspace: Workspace;
  widget: WorkspaceWidget;
}

/**
 * Resolves a link row to this app's route, mirroring frappe.utils.generate_route's branches for
 * the link types that actually occur in workspaces (verified across this bench: DocType, Report —
 * both query and standard — and Page).
 *
 * Page links route to `/page/<name>` when registered in `PageRegistry`. Unregistered Desk JS
 * pages return null and stay non-clickable rather than navigating to a missing page.
 */
function routeForLink(link: WorkspaceLink): string | null {
  const target = link.link_to;
  if (!target) return null;

  switch (link.link_type) {
    case 'DocType':
      return `/doctype/${target}`;
    case 'Report':
      return `/reports/${target}`;
    case 'Dashboard':
      return `/dashboard/${target}`;
    case 'Workspace':
      return `/workspace/${target}`;
    case 'Page':
      return PageRegistry.has(target) ? `/page/${target}` : null;
    default:
      return null;
  }
}

/**
 * A workspace `card` content block: a "Card Break" heading plus the Link rows it owns.
 *
 * The block stores only a `card_name`, which matches the LABEL of a Card Break row in the
 * workspace's flat `links` child table — the links themselves are the rows that follow it, up to
 * the next Card Break (see useWorkspaces, where the grouping happens). They are NOT selected by
 * matching a link's `dependencies` field: `dependencies` names the doctypes a link needs in order
 * to be usable, and is empty on most rows, so filtering on it produced cards with no links at all.
 */
export function WorkspaceCard({ workspace, widget }: WorkspaceCardProps) {
  // Subscribe so Page links activate reactively when runtime extensions register overrides.
  usePageRegistryVersion();
  const cardName = widget.data.card_name || '';
  const group = workspace.cards?.find((c) => c.label === cardName);
  const links = group?.links ?? [];

  return (
    <Card className="h-full">
      <CardHeader className="pb-3">
        <CardTitle className="text-base font-semibold">{cardName}</CardTitle>
      </CardHeader>
      <CardContent className="pt-0">
        {links.length === 0 ? (
          <div className="text-sm text-muted-foreground">No links</div>
        ) : (
          <div className="flex flex-col gap-2.5">
            {links.map((link, idx) => {
              const route = routeForLink(link);
              const key = `${link.link_to || link.label}-${idx}`;

              if (!route) {
                return (
                  <span key={key} className="text-sm text-muted-foreground/70 truncate" title={link.label}>
                    {link.label}
                  </span>
                );
              }

              return (
                <Link
                  key={key}
                  to={route}
                  title={link.label}
                  className="group inline-flex items-center text-sm text-foreground/80 hover:text-primary transition-colors"
                >
                  <span className="truncate">{link.label}</span>
                  <ArrowUpRight className="ml-1.5 h-3.5 w-3.5 shrink-0 opacity-60 group-hover:opacity-100 transition-opacity" />
                </Link>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default WorkspaceCard;
