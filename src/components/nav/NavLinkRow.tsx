import React from 'react';
import { Link } from 'react-router-dom';
import {
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from '../ui/sidebar';
import { resolveLucideIcon } from '../../lib/icons';
import { FileText } from 'lucide-react';
import { matchesNavRoute, type SidebarLinkNode } from '../../lib/frappe/sidebarItems';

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
  const isExternal = Boolean(item.route && /^https?:\/\//i.test(item.route));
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
          {isExternal ? (
            <a href={item.route} target="_blank" rel="noreferrer">
              <span>{item.label}</span>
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
        {isExternal ? (
          <a href={item.route} target="_blank" rel="noreferrer">
            {Icon && <Icon />}
            <span>{item.label}</span>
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
