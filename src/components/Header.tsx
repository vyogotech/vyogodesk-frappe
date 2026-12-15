import React, { useContext, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { QueryClientContext } from '@tanstack/react-query';
import {
  Bell,
  CheckCheck,
  Search,
  LogOut,
  Sun,
  Moon,
  Sparkles,
  LayoutGrid,
  User as UserIcon,
} from 'lucide-react';
import { Button } from './ui/button';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { Separator } from './ui/separator';
import { SidebarTrigger } from './ui/sidebar';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from './ui/breadcrumb';
import { useCommand } from '../contexts/CommandContext';
import { useAuth } from '../contexts/AuthContext';
import { useShellConfig } from '../hooks/useShellConfig';
import { DEFAULT_BRAND_NAME } from '../core/registry/ShellRegistry';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';
import { resolveEffectiveAiMode, useUIStore } from '../store/uiStore';
import {
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useNotifications,
} from '../lib/query/personalDashboardHooks';
import { prettyDate } from '../lib/format/prettyDate';

function getUserInitials(name?: string): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getBreadcrumbTrail(pathname: string): { label: string; to?: string }[] {
  if (pathname === '/my-day') {
    return [{ label: 'My Day' }];
  }

  if (pathname === '/desktop') {
    return [{ label: 'Desktop' }];
  }

  if (pathname === '/banking' || pathname.startsWith('/banking/')) {
    return [{ label: 'Banking' }];
  }

  if (pathname === '/dashboard') {
    return [{ label: 'Dashboards' }];
  }

  const dashboardMatch = pathname.match(/^\/dashboard\/([^/]+)/);
  if (dashboardMatch) {
    return [
      { label: 'Dashboards', to: '/doctype/Dashboard' },
      { label: decodeURIComponent(dashboardMatch[1]) },
    ];
  }

  const workspaceMatch = pathname.match(/^\/workspace\/([^/]+)/);
  if (workspaceMatch) {
    return [{ label: decodeURIComponent(workspaceMatch[1]) }];
  }

  const doctypeMatch = pathname.match(/^\/doctype\/([^/]+)(?:\/([^/]+))?/);
  if (doctypeMatch) {
    const doctype = decodeURIComponent(doctypeMatch[1]);
    const segment = doctypeMatch[2] ? decodeURIComponent(doctypeMatch[2]) : null;
    if (!segment) return [{ label: doctype }];
    const suffix =
      segment === 'new'
        ? `New ${doctype}`
        : segment === 'kanban'
          ? 'Kanban'
          : segment === 'calendar'
            ? 'Calendar'
            : segment;
    return [
      { label: doctype, to: `/doctype/${encodeURIComponent(doctype)}` },
      { label: suffix },
    ];
  }

  const reportMatch = pathname.match(/^\/reports\/([^/]+)/);
  if (reportMatch) {
    return [{ label: 'Reports' }, { label: decodeURIComponent(reportMatch[1]) }];
  }

  const pageMatch = pathname.match(/^\/page\/([^/]+)/);
  if (pageMatch) {
    return [{ label: 'Pages' }, { label: decodeURIComponent(pageMatch[1]) }];
  }

  if (pathname === '/files' || pathname.startsWith('/files/')) {
    return [{ label: 'Files' }];
  }

  return [];
}

const NotificationBellInner: React.FC = () => {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const { data: notifications = [] } = useNotifications(10);
  const markRead = useMarkNotificationRead();
  const markAllRead = useMarkAllNotificationsRead();

  const unreadCount = notifications.filter((n) => Number(n.read) === 0).length;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Notifications"
          title="Notifications"
          className="relative size-8 text-muted-foreground hover:text-foreground"
        >
          <Bell className="size-4" />
          {unreadCount > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="flex items-center justify-between border-b px-3 py-2.5">
          <span className="text-xs font-semibold text-foreground">Notifications</span>
          {unreadCount > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-6 px-2 text-[11px] gap-1"
              onClick={() => void markAllRead.mutateAsync()}
            >
              <CheckCheck className="size-3" />
              <span>Mark all read</span>
            </Button>
          )}
        </div>
        <div className="max-h-72 overflow-y-auto divide-y divide-border/60">
          {notifications.length === 0 ? (
            <p className="p-4 text-center text-xs text-muted-foreground">No notifications yet.</p>
          ) : (
            notifications.map((notif) => {
              const isUnread = Number(notif.read) === 0;
              return (
                <button
                  key={notif.name}
                  type="button"
                  onClick={() => {
                    if (isUnread) void markRead.mutateAsync(notif.name).catch(() => {});
                    setOpen(false);
                    if (notif.document_type && notif.document_name) {
                      navigate(
                        `/doctype/${encodeURIComponent(notif.document_type)}/${encodeURIComponent(notif.document_name)}`
                      );
                    } else if (notif.link && notif.link.startsWith('/')) {
                      navigate(notif.link);
                    } else {
                      navigate('/my-day');
                    }
                  }}
                  className="w-full text-left flex items-start gap-2.5 px-3 py-2.5 hover:bg-muted/50 transition-colors"
                >
                  <span
                    className={`mt-1.5 size-1.5 shrink-0 rounded-full ${
                      isUnread ? 'bg-primary' : 'bg-transparent'
                    }`}
                  />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="text-xs text-foreground line-clamp-2">{notif.plainSubject}</p>
                    {notif.creation && (
                      <p className="text-[11px] text-muted-foreground">
                        {prettyDate(notif.creation, true)}
                      </p>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
        <div className="border-t px-3 py-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="w-full h-7 text-xs"
            onClick={() => {
              setOpen(false);
              navigate('/my-day');
            }}
          >
            Open My Day
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
};

const NotificationBell: React.FC = () => {
  const queryClient = useContext(QueryClientContext);
  if (!queryClient) return null;
  return <NotificationBellInner />;
};

export function Header() {
  const { toggle } = useCommand();
  const { user, logout } = useAuth();
  const {
    theme,
    setTheme,
    aiMode = 'hidden',
    aiModeUserSet = false,
    toggleAiAssistant,
  } = useUIStore();
  const shell = useShellConfig();
  const { pathname } = useLocation();
  const navigate = useNavigate();

  const aiEnabled = shell.aiChatBar !== false;
  const effectiveAiMode = resolveEffectiveAiMode(shell.aiChatBar, aiMode, aiModeUserSet);
  const aiActive = effectiveAiMode !== 'hidden';
  const defaultActiveAiMode =
    typeof shell.aiChatBar === 'string' && shell.aiChatBar !== 'hidden'
      ? shell.aiChatBar
      : undefined;

  const brandName = shell.brand?.name ?? DEFAULT_BRAND_NAME;
  const trail = getBreadcrumbTrail(pathname);
  const displayName = user?.full_name || user?.name || '';
  const displayEmail =
    shell.userSubtitle !== undefined
      ? (shell.userSubtitle?.trim() || '')
      : shell.showUserEmail === false
        ? ''
        : user?.email && user.email !== displayName
          ? user.email
          : '';
  const initials = getUserInitials(displayName);

  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-2 border-b bg-background/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/80 transition-[width,height] ease-linear group-has-[[data-collapsible=icon]]/sidebar-wrapper:h-12">
      <div className="flex min-w-0 items-center gap-2">
        <SidebarTrigger className="-ml-1" />
        <Separator orientation="vertical" className="mr-2 h-4" />
        <Breadcrumb>
          <BreadcrumbList>
            <BreadcrumbItem className={trail.length > 0 ? 'hidden md:block' : undefined}>
              {trail.length > 0 ? (
                <BreadcrumbLink asChild>
                  <Link to="/">{brandName}</Link>
                </BreadcrumbLink>
              ) : (
                <BreadcrumbPage>{brandName}</BreadcrumbPage>
              )}
            </BreadcrumbItem>
            {trail.map((crumb, index) => {
              const isLast = index === trail.length - 1;
              return (
                <React.Fragment key={`${crumb.label}-${index}`}>
                  <BreadcrumbSeparator className="hidden md:block" />
                  <BreadcrumbItem>
                    {!isLast && crumb.to ? (
                      <BreadcrumbLink asChild>
                        <Link to={crumb.to}>{crumb.label}</Link>
                      </BreadcrumbLink>
                    ) : (
                      <BreadcrumbPage className="truncate">{crumb.label}</BreadcrumbPage>
                    )}
                  </BreadcrumbItem>
                </React.Fragment>
              );
            })}
          </BreadcrumbList>
        </Breadcrumb>
      </div>

      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="hidden h-8 w-56 justify-start gap-2 font-normal text-muted-foreground md:inline-flex lg:w-64"
          onClick={toggle}
        >
          <Search className="size-4 shrink-0" />
          <span className="flex-1 truncate text-left">Search documents...</span>
          <kbd className="pointer-events-none inline-flex h-5 select-none items-center gap-1 rounded border bg-muted px-1.5 font-mono text-[10px] font-medium text-muted-foreground">
            <span>⌘</span>K
          </kbd>
        </Button>

        <Button
          type="button"
          variant={pathname === '/desktop' ? 'secondary' : 'ghost'}
          size="icon"
          aria-label="Desktop Apps"
          title="Desktop Apps"
          className={
            pathname === '/desktop'
              ? 'size-8 bg-primary/10 text-primary hover:bg-primary/15'
              : 'size-8 text-muted-foreground hover:text-foreground'
          }
          onClick={() => navigate('/desktop')}
        >
          <LayoutGrid className="size-4" />
        </Button>

        {shell.personalDashboard !== false && <NotificationBell />}

        {aiEnabled && (
          <Button
            type="button"
            variant={aiActive ? 'secondary' : 'ghost'}
            size="icon"
            aria-label="Toggle AI Assistant"
            aria-pressed={aiActive}
            title={aiActive ? 'Hide AI Assistant (⌘J)' : 'Show AI Assistant (⌘J)'}
            className={
              aiActive
                ? 'size-8 border border-primary/20 bg-primary/10 text-primary hover:bg-primary/15'
                : 'size-8 text-muted-foreground hover:text-primary'
            }
            onClick={() => toggleAiAssistant?.(defaultActiveAiMode)}
          >
            <Sparkles className="size-4" />
          </Button>
        )}

        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          className="size-8 text-muted-foreground"
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
        >
          {theme === 'dark' ? <Moon className="size-4" /> : <Sun className="size-4" />}
        </Button>

        {shell.headerActions?.map((action, idx) => (
          <React.Fragment key={idx}>{action}</React.Fragment>
        ))}

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              aria-label="User menu"
              className="relative size-8 rounded-full p-0"
            >
              <Avatar className="size-8 ring-1 ring-primary/20">
                <AvatarImage src={user?.user_image || undefined} alt={displayName} className="object-cover" />
                <AvatarFallback className="bg-primary/15 text-xs font-semibold text-primary">
                  {initials}
                </AvatarFallback>
              </Avatar>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel className="font-normal">
              <div className="flex flex-col gap-1">
                <p className="text-sm font-medium leading-none">{displayName}</p>
                {displayEmail && (
                  <p className="truncate text-xs leading-none text-muted-foreground">
                    {displayEmail}
                  </p>
                )}
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              {shell.userMenuItems?.length ? (
                shell.userMenuItems.map((item, idx) => (
                  <DropdownMenuItem
                    key={`${item.label}-${idx}`}
                    onClick={item.onClick}
                    className={
                      item.destructive
                        ? 'text-destructive focus:text-destructive'
                        : undefined
                    }
                  >
                    {item.icon && <span className="mr-2 flex items-center">{item.icon}</span>}
                    <span>{item.label}</span>
                  </DropdownMenuItem>
                ))
              ) : (
                <DropdownMenuItem
                  disabled={!(user?.name || displayName)}
                  onClick={() => {
                    const target = user?.name || displayName;
                    if (target) {
                      navigate(`/doctype/User/${encodeURIComponent(target)}`);
                    }
                  }}
                >
                  <UserIcon className="mr-2 size-4" />
                  <span>My Profile</span>
                </DropdownMenuItem>
              )}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={logout}
              className="text-destructive focus:text-destructive"
            >
              <LogOut className="mr-2 size-4" />
              <span>Logout</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
