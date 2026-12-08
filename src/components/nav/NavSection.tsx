import React, { useEffect, useState } from 'react';
import { ChevronRight, Folder } from 'lucide-react';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible';
import {
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
} from '../ui/sidebar';
import { resolveLucideIcon } from '../../lib/icons';
import type { SidebarSectionNode } from '../../lib/frappe/sidebarItems';
import { NavLinkRow } from './NavLinkRow';

interface NavSectionProps {
  section: SidebarSectionNode;
  /** Expanded regardless of keep_closed when it contains the active route. */
  containsActiveRoute: boolean;
  currentPath: string;
}

/**
 * Standard shadcn sidebar-07 collapsible navigation group using Collapsible +
 * SidebarMenuButton + SidebarMenuSub.
 */
export function NavSection({ section, containsActiveRoute, currentPath }: NavSectionProps) {
  const [open, setOpen] = useState(() => containsActiveRoute || !section.keepClosed);

  useEffect(() => {
    if (containsActiveRoute) {
      setOpen(true);
    }
  }, [containsActiveRoute]);

  const SectionIcon = resolveLucideIcon(section.icon, Folder);

  if (!section.collapsible) {
    return (
      <SidebarMenuItem>
        <div className="px-2 pt-3 pb-1 text-xs font-medium text-sidebar-foreground/70 group-data-[collapsible=icon]:hidden">
          {section.label}
        </div>
        {section.items.length > 0 && (
          <SidebarMenuSub>
            {section.items.map((item, i) => (
              <NavLinkRow key={`${item.label}-${i}`} item={item} currentPath={currentPath} subItem />
            ))}
          </SidebarMenuSub>
        )}
      </SidebarMenuItem>
    );
  }

  return (
    <Collapsible
      asChild
      open={open}
      onOpenChange={setOpen}
      className="group/collapsible"
    >
      <SidebarMenuItem>
        <CollapsibleTrigger asChild>
          <SidebarMenuButton tooltip={section.label}>
            <SectionIcon />
            <span>{section.label}</span>
            <ChevronRight className="ml-auto transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90" />
          </SidebarMenuButton>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <SidebarMenuSub>
            {section.items.map((item, i) => (
              <NavLinkRow key={`${item.label}-${i}`} item={item} currentPath={currentPath} subItem />
            ))}
          </SidebarMenuSub>
        </CollapsibleContent>
      </SidebarMenuItem>
    </Collapsible>
  );
}

export default NavSection;
