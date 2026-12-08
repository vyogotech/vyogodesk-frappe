import React, { useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuSkeleton,
} from '../ui/sidebar';
import { ExtensionErrorBoundary } from '../../core/registry/ExtensionErrorBoundary';
import { useCurrentWorkspace } from '../../hooks/useCurrentWorkspace';
import { useNavItems, useNavSlot, usePanelOverride } from '../../hooks/useNavRegistry';
import { matchesNavRoute, type SidebarNode, type SidebarSectionNode } from '../../lib/frappe/sidebarItems';
import { NavLinkRow } from './NavLinkRow';
import { NavSection } from './NavSection';

function sectionContainsPath(section: SidebarSectionNode, path: string): boolean {
  return section.items.some((item) => matchesNavRoute(path, item.route));
}

/**
 * Current workspace navigation tree rendered in standard shadcn sidebar-07 style:
 * SidebarGroup -> SidebarGroupLabel -> single SidebarMenu with top-level links and
 * collapsible SidebarMenuSub sections.
 *
 * Extension points, resolved most-specific-first:
 *   registerPanelFor(workspace) -> registerPanel() -> this component
 * Plus `panel-header` / `panel-footer` slots and NavRegistry items scoped to this workspace.
 */
export function NavPanel() {
  const { pathname } = useLocation();
  const { workspace, isLoading } = useCurrentWorkspace();

  const override = usePanelOverride(workspace?.name);
  const headerSlots = useNavSlot('panel-header');
  const footerSlots = useNavSlot('panel-footer');
  const extensionItems = useNavItems(workspace?.name);

  const tree: SidebarNode[] = useMemo(() => workspace?.sidebarTree ?? [], [workspace]);

  if (override) {
    const Override = override.component;
    return (
      <ExtensionErrorBoundary extensionName={override.extensionName}>
        <Override workspace={workspace?.name} />
      </ExtensionErrorBoundary>
    );
  }

  if (isLoading) {
    return (
      <SidebarGroup>
        <SidebarGroupLabel>Navigation</SidebarGroupLabel>
        <SidebarMenu>
          {[...Array(6)].map((_, i) => (
            <SidebarMenuItem key={i}>
              <SidebarMenuSkeleton showIcon />
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarGroup>
    );
  }

  if (!workspace) {
    return (
      <SidebarGroup>
        <div className="px-2 py-1.5 text-xs text-sidebar-foreground/60 group-data-[collapsible=icon]:hidden">
          No workspace selected
        </div>
      </SidebarGroup>
    );
  }

  return (
    <SidebarGroup>
      {headerSlots.map((slot, i) => (
        <ExtensionErrorBoundary key={`header-${i}`} extensionName={slot.extensionName}>
          {slot.node}
        </ExtensionErrorBoundary>
      ))}

      <SidebarGroupLabel>{workspace.label}</SidebarGroupLabel>

      {tree.length === 0 && extensionItems.length === 0 ? (
        <div className="px-2 py-1.5 text-xs text-sidebar-foreground/60 group-data-[collapsible=icon]:hidden">
          No items in this workspace
        </div>
      ) : (
        <SidebarMenu>
          {tree.map((node, i) =>
            node.kind === 'section' ? (
              <NavSection
                key={`section-${workspace.name}-${node.label}-${i}`}
                section={node}
                containsActiveRoute={sectionContainsPath(node, pathname)}
                currentPath={pathname}
              />
            ) : (
              <NavLinkRow
                key={`link-${workspace.name}-${node.label}-${i}`}
                item={node}
                currentPath={pathname}
              />
            )
          )}

          {extensionItems.map((item, i) => (
            <NavLinkRow
              key={`ext-${item.label}-${i}`}
              item={{
                kind: 'link',
                label: item.label,
                route: item.route,
                icon: item.icon ?? 'list',
                linkType: 'DocType',
                indented: false,
              }}
              currentPath={pathname}
            />
          ))}
        </SidebarMenu>
      )}

      {footerSlots.map((slot, i) => (
        <ExtensionErrorBoundary key={`footer-${i}`} extensionName={slot.extensionName}>
          {slot.node}
        </ExtensionErrorBoundary>
      ))}
    </SidebarGroup>
  );
}

export default NavPanel;
