import React from 'react';
import { Link } from 'react-router-dom';
import {
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from '../ui/sidebar';
import { resolveLucideIcon } from '../../lib/icons';
import { ExternalLink, FileText } from 'lucide-react';
import {
  isExternalOrServerUrl,
  matchesNavRoute,
  resolveExternalHref,
  type SidebarLinkNode,
} from '../../lib/frappe/sidebarItems';
import { getRuntimeConfig } from '../../lib/api/config';
import { useExtensionRoutes } from '../../hooks/useRegistry';

interface NavLinkRowProps {
  item: SidebarLinkNode;
  currentPath: string;
  /** True when rendered inside a collapsible section's SidebarMenuSub. */
  subItem?: boolean;
}

/**
 * A single nav link using standard shadcn SidebarMenuButton / SidebarMenuSubButton.
 *
 * Items with no route (`link_type: "Page"` — Desk-only JS pages) render disabled rather
 * than linking to a 404.
 */
export function NavLinkRow({ item, currentPath, subItem = false }: NavLinkRowProps) {
  const Icon = !subItem && item.icon ? resolveLucideIcon(item.icon, FileText) : null;
  const extensionRoutes = useExtensionRoutes();
  const isExternal = isExternalOrServerUrl(item, extensionRoutes);
  const externalHref = item.route && isExternal
    ? resolveExternalHref(item.route, getRuntimeConfig().backendUrl)
    : undefined;
  const isActive = !isExternal && matchesNavRoute(currentPath, item.route);

  if (subItem) {
    if (!item.route) {
      return (
        <SidebarMenuSubItem>
          <SidebarMenuSubButton
            aria-disabled="true"
            title={`${item.label} — not available in this app`}
            className="cursor-default opacity-50"
          >
            <span>{item.label}</span>
          </SidebarMenuSubButton>
        </SidebarMenuSubItem>
      );
    }

    return (
      <SidebarMenuSubItem>
        <SidebarMenuSubButton asChild isActive={isActive}>
          {isExternal && externalHref ? (
            <a href={externalHref} target="_blank" rel="noreferrer" className="justify-between">
              <span className="truncate">{item.label}</span>
              <ExternalLink className="size-3 shrink-0 opacity-50" />
            </a>
          ) : (
            <Link to={item.route}>
              <span>{item.label}</span>
            </Link>
          )}
        </SidebarMenuSubButton>
      </SidebarMenuSubItem>
    );
  }

  if (!item.route) {
    return (
      <SidebarMenuItem>
        <SidebarMenuButton
          disabled
          aria-disabled="true"
          tooltip={`${item.label} (unavailable)`}
          title={`${item.label} — not available in this app`}
          className="cursor-default opacity-50"
        >
          {Icon && <Icon />}
          <span>{item.label}</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    );
  }

  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild isActive={isActive} tooltip={item.label}>
        {isExternal && externalHref ? (
          <a href={externalHref} target="_blank" rel="noreferrer">
            {Icon && <Icon />}
            <span className="flex-1 truncate">{item.label}</span>
            <ExternalLink className="size-3 shrink-0 opacity-50" />
          </a>
        ) : (
          <Link to={item.route}>
            {Icon && <Icon />}
            <span>{item.label}</span>
          </Link>
        )}
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

export default NavLinkRow;
