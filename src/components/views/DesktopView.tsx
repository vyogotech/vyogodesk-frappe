import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AppWindow,
  ExternalLink,
  Folder,
  LayoutGrid,
  Pin,
  PinOff,
  Search,
  Settings2,
  X,
} from 'lucide-react';
import { useDesktopIcons, type DesktopTile } from '../../hooks/useDesktopIcons';
import { useShellConfig } from '../../hooks/useShellConfig';
import { DEFAULT_BRAND_NAME } from '../../core/registry/ShellRegistry';
import { useUIStore } from '../../store/uiStore';
import { resolveLucideIcon } from '../../lib/icons';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Badge } from '../ui/badge';
import { Skeleton } from '../ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { cn } from '../../lib/utils';

interface DesktopTileCardProps {
  tile: DesktopTile;
  pinned: boolean;
  onTogglePin: (id: string) => void;
  onActivate: (tile: DesktopTile) => void;
}

const TILE_ACCENT_STYLES: readonly string[] = [
  'bg-primary/10 text-primary border-primary/20',
  'bg-indicator-purple/10 text-indicator-purple border-indicator-purple/20',
  'bg-indicator-cyan/10 text-indicator-cyan border-indicator-cyan/20',
  'bg-success/10 text-success border-success/20',
  'bg-warning/10 text-warning border-warning/20',
  'bg-indicator-pink/10 text-indicator-pink border-indicator-pink/20',
];

function tileAccentClass(key: string): string {
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return TILE_ACCENT_STYLES[hash % TILE_ACCENT_STYLES.length];
}

const DesktopTileCard: React.FC<DesktopTileCardProps> = ({
  tile,
  pinned,
  onTogglePin,
  onActivate,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const FallbackIcon = tile.kind === 'folder' ? Folder : tile.kind === 'app' ? AppWindow : LayoutGrid;
  const IconComponent = resolveLucideIcon(tile.icon, FallbackIcon);
  const showLogo = Boolean(tile.logoUrl && !imgFailed);
  const childCount = tile.kind === 'folder' ? tile.children?.length ?? 0 : 0;

  return (
    <div className="group relative flex flex-col items-center">
      <button
        type="button"
        onClick={() => onActivate(tile)}
        className="flex w-full flex-col items-center gap-2 rounded-xl p-2 text-center transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div
          className={cn(
            'relative flex size-14 items-center justify-center rounded-2xl border shadow-sm transition-all duration-150',
            'group-hover:-translate-y-0.5 group-hover:border-primary/40 group-hover:shadow-md',
            showLogo
              ? 'bg-card text-foreground'
              : tileAccentClass(tile.id || tile.label)
          )}
        >
          {showLogo ? (
            <img
              src={tile.logoUrl}
              alt={tile.label}
              onError={() => setImgFailed(true)}
              className="size-9 object-contain"
            />
          ) : (
            <IconComponent className="size-6" />
          )}

          {tile.kind === 'folder' && childCount > 0 && (
            <span className="absolute -bottom-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-medium text-primary-foreground shadow-sm">
              {childCount}
            </span>
          )}
          {tile.external && (
            <span
              className="absolute -bottom-1 -right-1 flex size-4 items-center justify-center rounded-full border bg-background text-muted-foreground shadow-sm"
              aria-hidden="true"
            >
              <ExternalLink className="size-2.5" />
            </span>
          )}
        </div>

        <span className="line-clamp-2 w-full text-xs font-medium leading-tight text-foreground/90">
          {tile.label}
        </span>
      </button>

      <button
        type="button"
        aria-label={pinned ? `Unpin ${tile.label}` : `Pin ${tile.label}`}
        title={pinned ? 'Unpin from top' : 'Pin to top'}
        onClick={(e) => {
          e.stopPropagation();
          onTogglePin(tile.id);
        }}
        className={cn(
          'absolute right-1.5 top-1.5 flex size-6 items-center justify-center rounded-md border bg-background/90 text-muted-foreground shadow-sm transition-opacity hover:text-foreground',
          pinned ? 'opacity-100 text-primary' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
        )}
      >
        {pinned ? <PinOff className="size-3" /> : <Pin className="size-3" />}
      </button>
    </div>
  );
};

export const DesktopView: React.FC = () => {
  const navigate = useNavigate();
  const shell = useShellConfig();
  const setCurrentWorkspace = useUIStore((s) => s.setCurrentWorkspace);
  const { appTiles, iconTiles, hasCustomDesktopIcons, pinnedIds, togglePin, isLoading } =
    useDesktopIcons();

  const [query, setQuery] = useState('');
  const [openFolder, setOpenFolder] = useState<DesktopTile | null>(null);

  const normalizedQuery = query.trim().toLowerCase();
  const pinnedSet = useMemo(() => new Set(pinnedIds), [pinnedIds]);

  const filterTile = (tile: DesktopTile): boolean => {
    if (!normalizedQuery) return true;
    if (tile.label.toLowerCase().includes(normalizedQuery)) return true;
    if (tile.kind === 'folder' && tile.children) {
      return tile.children.some((child) => child.label.toLowerCase().includes(normalizedQuery));
    }
    return false;
  };

  const filteredApps = useMemo(() => appTiles.filter(filterTile), [appTiles, normalizedQuery]);
  const filteredIcons = useMemo(() => iconTiles.filter(filterTile), [iconTiles, normalizedQuery]);

  const pinnedTiles = useMemo(() => {
    const allById = new Map<string, DesktopTile>();
    for (const t of [...appTiles, ...iconTiles]) {
      allById.set(t.id, t);
      if (t.children) {
        for (const child of t.children) allById.set(child.id, child);
      }
    }
    return pinnedIds
      .map((id) => allById.get(id))
      .filter((t): t is DesktopTile => Boolean(t && filterTile(t)));
  }, [appTiles, iconTiles, pinnedIds, normalizedQuery]);

  const handleActivate = (tile: DesktopTile) => {
    if (tile.kind === 'folder') {
      setOpenFolder(tile);
      return;
    }
    if (tile.workspaceName) {
      setCurrentWorkspace(tile.workspaceName);
    }
    if (!tile.route) return;
    if (tile.external) {
      window.open(tile.route, '_blank', 'noopener,noreferrer');
    } else {
      setOpenFolder(null);
      navigate(tile.route);
    }
  };

  const brandName = shell.brand?.name ?? DEFAULT_BRAND_NAME;

  return (
    <div className="flex w-full flex-1 flex-col gap-6 p-4 md:p-6">
      {/* Header + Search */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-4">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">Desktop</h1>
            <Badge variant="secondary" className="font-normal text-muted-foreground">
              {brandName}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            Launch installed apps and workspaces, or pin favorites for quick access.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-60 sm:w-72">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search apps & workspaces..."
              aria-label="Search apps and workspaces"
              className="h-9 pl-8 pr-7 text-sm"
            />
            {query && (
              <button
                type="button"
                aria-label="Clear desktop search"
                onClick={() => setQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 gap-1.5"
            onClick={() => navigate('/doctype/Desktop%20Icon')}
          >
            <Settings2 className="size-4" />
            <span>Manage Icons</span>
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-3 gap-4 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8">
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="flex flex-col items-center gap-2 p-2">
              <Skeleton className="size-14 rounded-2xl" />
              <Skeleton className="h-3 w-16" />
            </div>
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-8">
          {/* Pinned Favorites */}
          {pinnedTiles.length > 0 && (
            <section aria-label="Pinned apps and workspaces" className="space-y-3">
              <div className="flex items-center gap-2">
                <Pin className="size-3.5 text-muted-foreground" />
                <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Pinned
                </h2>
              </div>
              <div className="grid grid-cols-3 gap-3 sm:grid-cols-5 md:grid-cols-7 lg:grid-cols-9">
                {pinnedTiles.map((tile) => (
                  <DesktopTileCard
                    key={`pinned-${tile.id}`}
                    tile={tile}
                    pinned
                    onTogglePin={togglePin}
                    onActivate={handleActivate}
                  />
                ))}
              </div>
            </section>
          )}

          {/* Installed Apps (from frappe.apps.get_apps + App-type Desktop Icons) */}
          {filteredApps.length > 0 && (
            <section aria-label="Installed Apps" className="space-y-3">
              <div className="flex items-center gap-2">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Apps
                </h2>
                <Badge variant="outline" className="h-5 px-1.5 text-[11px] font-normal">
                  {filteredApps.length}
                </Badge>
              </div>
              <div className="grid grid-cols-3 gap-3 sm:grid-cols-5 md:grid-cols-7 lg:grid-cols-9">
                {filteredApps.map((tile) => (
                  <DesktopTileCard
                    key={tile.id}
                    tile={tile}
                    pinned={pinnedSet.has(tile.id)}
                    onTogglePin={togglePin}
                    onActivate={handleActivate}
                  />
                ))}
              </div>
            </section>
          )}

          {/* Desktop Icons / Workspaces Grid */}
          {filteredIcons.length > 0 && (
            <section
              aria-label={hasCustomDesktopIcons ? 'Desktop Icons' : 'Workspaces'}
              className="space-y-3"
            >
              <div className="flex items-center gap-2">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {hasCustomDesktopIcons ? 'Desktop Icons' : 'Workspaces'}
                </h2>
                <Badge variant="outline" className="h-5 px-1.5 text-[11px] font-normal">
                  {filteredIcons.length}
                </Badge>
              </div>
              <div className="grid grid-cols-3 gap-3 sm:grid-cols-5 md:grid-cols-7 lg:grid-cols-9">
                {filteredIcons.map((tile) => (
                  <DesktopTileCard
                    key={tile.id}
                    tile={tile}
                    pinned={pinnedSet.has(tile.id)}
                    onTogglePin={togglePin}
                    onActivate={handleActivate}
                  />
                ))}
              </div>
            </section>
          )}

          {filteredApps.length === 0 && filteredIcons.length === 0 && (
            <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed py-16 text-center">
              <LayoutGrid className="size-8 text-muted-foreground/40" />
              <p className="text-sm font-medium text-foreground">No matching apps or workspaces</p>
              <p className="text-xs text-muted-foreground">
                Try a different search term or clear the filter.
              </p>
              {query && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-1 h-8 text-xs"
                  onClick={() => setQuery('')}
                >
                  Clear search
                </Button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Folder Modal for Frappe Desktop Icon Folders */}
      <Dialog open={openFolder !== null} onOpenChange={(open) => !open && setOpenFolder(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Folder className="size-4 text-muted-foreground" />
              <span>{openFolder?.label}</span>
            </DialogTitle>
            <DialogDescription>
              Choose an item from this folder to open.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-3 gap-3 py-2 sm:grid-cols-4">
            {(openFolder?.children ?? []).map((child) => (
              <DesktopTileCard
                key={child.id}
                tile={child}
                pinned={pinnedSet.has(child.id)}
                onTogglePin={togglePin}
                onActivate={handleActivate}
              />
            ))}
            {(!openFolder?.children || openFolder.children.length === 0) && (
              <p className="col-span-full py-6 text-center text-xs text-muted-foreground">
                This folder is empty.
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default DesktopView;
