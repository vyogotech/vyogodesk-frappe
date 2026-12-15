import * as React from "react"
import { Link, useLocation, useNavigate } from "react-router-dom"
import {
  Check,
  ChevronsUpDown,
  FileText,
  GalleryVerticalEnd,
  Home,
  LayoutGrid,
  Search,
} from "lucide-react"

import { useCurrentWorkspace } from "../hooks/useCurrentWorkspace"
import { useCommand } from "../contexts/CommandContext"
import { useAuth } from "../contexts/AuthContext"
import { useShellConfig } from "../hooks/useShellConfig"
import { DEFAULT_BRAND_NAME } from "../core/registry/ShellRegistry"
import { resolveLucideIcon } from "../lib/icons"
import { resolveEffectiveAiMode, useUIStore } from "../store/uiStore"

import { AIChatBar } from "./AIChatBar"
import { NavPanel } from "./nav/NavPanel"
import { NavSecondary } from "./nav-secondary"
import { NavUser } from "./nav-user"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "./ui/sidebar"

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const { workspace: currentWorkspace, workspaces, isLoading } = useCurrentWorkspace()
  const { user } = useAuth()
  const shell = useShellConfig()
  const {
    aiMode = "hidden",
    aiModeUserSet = false,
    setCurrentWorkspace,
  } = useUIStore()
  const { toggle: toggleCommandPalette } = useCommand()
  const { isMobile } = useSidebar()
  const navigate = useNavigate()
  const { pathname } = useLocation()

  const effectiveAiMode = resolveEffectiveAiMode(shell.aiChatBar, aiMode, aiModeUserSet)

  const navSecondary = React.useMemo(
    () => [
      { title: "Search", icon: Search, onClick: toggleCommandPalette },
    ],
    [toggleCommandPalette]
  )

  const displayName = user?.full_name || user?.name || "Administrator"
  const secondaryLine =
    shell.userSubtitle !== undefined
      ? (shell.userSubtitle?.trim() || "")
      : shell.showUserEmail === false
        ? ""
        : user?.email && user.email !== displayName
          ? user.email
          : ""

  const userData = {
    id: user?.name || "Administrator",
    name: displayName,
    email: secondaryLine,
    avatar: user?.user_image || "",
  }

  const showWorkspaceSwitcher = shell.rail !== "hidden" && workspaces.length > 0
  const ActiveWorkspaceIcon = resolveLucideIcon(
    currentWorkspace?.icon,
    GalleryVerticalEnd
  )

  const primaryTitle = shell.brand?.name ?? currentWorkspace?.label ?? DEFAULT_BRAND_NAME
  const secondarySubtitle =
    shell.brand?.subtitle ??
    (shell.brand?.name ? currentWorkspace?.label : DEFAULT_BRAND_NAME)

  return (
    <Sidebar collapsible="icon" variant="inset" {...props}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            {showWorkspaceSwitcher ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <SidebarMenuButton
                    size="lg"
                    className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
                  >
                    {shell.brand?.logo ?? (
                      <div className="flex aspect-square size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
                        <ActiveWorkspaceIcon className="size-4" />
                      </div>
                    )}
                    <div className="grid flex-1 text-left text-sm leading-tight">
                      <span className="truncate font-semibold">{primaryTitle}</span>
                      {secondarySubtitle && (
                        <span className="truncate text-xs text-muted-foreground">
                          {secondarySubtitle}
                        </span>
                      )}
                    </div>
                    <ChevronsUpDown className="ml-auto size-4" />
                  </SidebarMenuButton>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  className="max-h-[70vh] w-[--radix-dropdown-menu-trigger-width] min-w-56 overflow-y-auto rounded-lg"
                  align="start"
                  side={isMobile ? "bottom" : "right"}
                  sideOffset={4}
                >
                  {shell.personalDashboard !== false && (
                    <DropdownMenuItem
                      onClick={() => navigate("/my-day")}
                      className="gap-2 p-2 font-medium"
                    >
                      <div className="flex size-6 items-center justify-center rounded-sm border bg-background">
                        <Home className="size-4 shrink-0" />
                      </div>
                      <span className="flex-1 truncate">My Day</span>
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem
                    onClick={() => navigate("/desktop")}
                    className="gap-2 p-2 font-medium"
                  >
                    <div className="flex size-6 items-center justify-center rounded-sm border bg-background">
                      <LayoutGrid className="size-4 shrink-0" />
                    </div>
                    <span className="flex-1 truncate">Desktop (All Apps)</span>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel className="text-xs text-muted-foreground">
                    Workspaces
                  </DropdownMenuLabel>
                  <DropdownMenuGroup>
                    {workspaces.map((ws) => {
                      const WsIcon = resolveLucideIcon(ws.icon, FileText)
                      const isActive = currentWorkspace?.name === ws.name
                      return (
                        <DropdownMenuItem
                          key={ws.name}
                          onClick={() => {
                            setCurrentWorkspace?.(ws.name)
                            navigate(`/workspace/${encodeURIComponent(ws.name)}`)
                          }}
                          className="gap-2 p-2"
                        >
                          <div className="flex size-6 items-center justify-center rounded-sm border bg-background">
                            <WsIcon className="size-4 shrink-0" />
                          </div>
                          <span className="flex-1 truncate">{ws.label}</span>
                          {isActive && <Check className="size-4 shrink-0 text-primary" />}
                        </DropdownMenuItem>
                      )
                    })}
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <SidebarMenuButton size="lg" asChild>
                <Link to="/">
                  {shell.brand?.logo ?? (
                    <div className="flex aspect-square size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
                      <GalleryVerticalEnd className="size-4" />
                    </div>
                  )}
                  <div className="grid flex-1 text-left text-sm leading-tight">
                    <span className="truncate font-semibold">
                      {shell.brand?.name ?? DEFAULT_BRAND_NAME}
                    </span>
                    {shell.brand?.subtitle && (
                      <span className="truncate text-xs text-muted-foreground">
                        {shell.brand.subtitle}
                      </span>
                    )}
                  </div>
                </Link>
              </SidebarMenuButton>
            )}
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        {shell.personalDashboard !== false && (
          <SidebarGroup className="pb-0">
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  asChild
                  isActive={pathname === "/my-day"}
                  tooltip="My Day"
                >
                  <Link to="/my-day">
                    <Home className="size-4" />
                    <span>My Day</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroup>
        )}
        <NavPanel />
        {!isLoading && shell.showWorkspaceExtras !== false && (
          <NavSecondary items={navSecondary} className="mt-auto" />
        )}
        {effectiveAiMode === "sidebar" && <AIChatBar mode="sidebar" />}
      </SidebarContent>

      <SidebarFooter>
        <NavUser user={userData} />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}
