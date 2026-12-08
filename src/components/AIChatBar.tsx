import React, { Suspense, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { ActionPayload, ProcessableMessage } from '@a2ui/web_core';
import {
  ArrowUp,
  Check,
  EyeOff,
  Loader2,
  MoreHorizontal,
  PanelBottom,
  PanelLeft,
  PanelRight,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { AIChatService } from '../lib/ai/AIChatService';
import { buildDocDraftA2uiMessages } from '../lib/ai/a2uiAdapters';
import { AiRegistry, type AIChatResponse } from '../core/registry/AiRegistry';
import { useShellConfig } from '../hooks/useShellConfig';
import { useIsMobile } from '../hooks/use-mobile';
import {
  useUIStore,
  type ActiveAiAssistantMode,
} from '../store/uiStore';
import type { AiAssistantMode } from '../core/registry/ShellRegistry';
import { Button } from './ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from './ui/sheet';
import { cn } from '../lib/utils';

// Lazy-loaded so apps with `shell.aiChatBar: false` or hidden assistant pay zero A2UI bundle cost.
const A2uiSurfaceRenderer = React.lazy(() => import('./ai/A2uiSurfaceRenderer'));

export interface AIChatBarProps {
  /** Explicit placement mode; falls back to the persisted UI store mode when omitted. */
  mode?: ActiveAiAssistantMode;
}

interface AssistantEntry {
  id: string;
  prompt: string;
  summary?: string;
  surfaceId?: string;
  a2uiMessages?: ProcessableMessage[];
  targetDocType?: string;
}

const QUICK_PROMPTS = [
  'Create a new Sales Invoice',
  'Create a new ToDo task',
  'Create a new Customer',
] as const;

const DOCK_OPTIONS: ReadonlyArray<{
  mode: ActiveAiAssistantMode;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { mode: 'panel', label: 'Dock right panel', icon: PanelRight },
  { mode: 'sidebar', label: 'Dock in sidebar', icon: PanelLeft },
  { mode: 'floating', label: 'Floating bar', icon: PanelBottom },
];

interface DockMenuProps {
  currentMode: ActiveAiAssistantMode;
  onSelectMode: (mode: AiAssistantMode) => void;
  align?: 'start' | 'end';
  side?: 'top' | 'bottom' | 'left' | 'right';
}

const AiDockMenu: React.FC<DockMenuProps> = ({
  currentMode,
  onSelectMode,
  align = 'end',
  side = 'bottom',
}) => (
  <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="AI Assistant layout"
        title="Change AI layout"
        className="size-7 text-muted-foreground hover:text-foreground"
      >
        <MoreHorizontal className="size-4" />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align={align} side={side} className="w-44">
      <DropdownMenuLabel className="text-xs text-muted-foreground">
        AI layout
      </DropdownMenuLabel>
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        {DOCK_OPTIONS.map(({ mode, label, icon: Icon }) => (
          <DropdownMenuItem
            key={mode}
            onClick={() => onSelectMode(mode)}
            className="gap-2"
          >
            <Icon className="size-4 shrink-0" />
            <span className="flex-1">{label}</span>
            {currentMode === mode && <Check className="size-3.5 text-primary" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuItem onClick={() => onSelectMode('hidden')} className="gap-2">
        <EyeOff className="size-4 shrink-0" />
        <span>Hide assistant</span>
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
);

export const AIChatBar: React.FC<AIChatBarProps> = ({ mode: modeProp }) => {
  const { aiMode, setAiMode } = useUIStore();
  const shell = useShellConfig();
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const location = useLocation();

  const [query, setQuery] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [entries, setEntries] = useState<AssistantEntry[]>([]);
  const sessionIdRef = useRef<string | undefined>(undefined);
  const entryCounterRef = useRef(0);

  const resolvedMode: ActiveAiAssistantMode | null =
    modeProp ?? (aiMode === 'hidden' ? null : aiMode);

  if (!resolvedMode) {
    return null;
  }

  const assistantTitle = shell.brand?.name ? `${shell.brand.name} AI` : 'AI Assistant';

  const applyResponsePatch = (entryId: string, patch: Partial<AIChatResponse>) => {
    if (patch.sessionId) {
      sessionIdRef.current = patch.sessionId;
    }
    setEntries((prev) =>
      prev.map((item) => {
        if (item.id !== entryId) return item;
        return {
          ...item,
          ...(patch.summary !== undefined ? { summary: patch.summary } : {}),
          ...(patch.surfaceId !== undefined ? { surfaceId: patch.surfaceId } : {}),
          ...(patch.a2uiMessages !== undefined ? { a2uiMessages: patch.a2uiMessages } : {}),
          ...(patch.targetDocType !== undefined ? { targetDocType: patch.targetDocType } : {}),
        };
      })
    );
  };

  const handleSurfaceAction = async (entryId: string, action: ActionPayload) => {
    const transport = AiRegistry.getTransport();
    if (!transport?.sendAction) return;

    setIsProcessing(true);
    try {
      const response = await transport.sendAction(action, {
        sessionId: sessionIdRef.current,
        route: location.pathname,
      });
      if (!response) return;

      if (response.sessionId) {
        sessionIdRef.current = response.sessionId;
      }

      if (response.a2uiMessages?.length || response.summary) {
        setEntries((prev) =>
          prev.map((item) => {
            if (item.id !== entryId) return item;
            const mergedMessages = response.a2uiMessages?.length
              ? [...(item.a2uiMessages ?? []), ...response.a2uiMessages]
              : item.a2uiMessages;
            return {
              ...item,
              ...(response.summary ? { summary: response.summary } : {}),
              ...(mergedMessages ? { a2uiMessages: mergedMessages } : {}),
            };
          })
        );
      }

      if (response.navigateTo) {
        navigate(
          response.navigateTo,
          response.prefill ? { state: { prefill: response.prefill } } : undefined
        );
      }
    } catch (error) {
      console.error('AI action handling failed', error);
      setEntries((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}-${entryCounterRef.current++}`,
          prompt: action.name,
          summary:
            error instanceof Error ? error.message : 'Action could not be completed.',
        },
      ]);
    } finally {
      setIsProcessing(false);
    }
  };

  const submitQuery = async (rawPrompt: string) => {
    const trimmed = rawPrompt.trim();
    if (!trimmed || isProcessing) return;

    const entryId = `${Date.now()}-${entryCounterRef.current++}`;
    setIsProcessing(true);

    try {
      const transport = AiRegistry.getTransport();

      if (transport) {
        setQuery('');
        setEntries((prev) => [...prev, { id: entryId, prompt: trimmed }]);

        const response = await transport.sendPrompt(
          trimmed,
          { sessionId: sessionIdRef.current, route: location.pathname },
          (chunk) => applyResponsePatch(entryId, chunk)
        );

        applyResponsePatch(entryId, response);

        if (response.navigateTo) {
          navigate(
            response.navigateTo,
            response.prefill ? { state: { prefill: response.prefill } } : undefined
          );
        } else if (response.a2uiMessages?.length && resolvedMode !== 'panel') {
          setAiMode('panel');
        }
        return;
      }

      // Default built-in path: parses DocType draft and renders an interactive A2UI preview surface.
      const { targetDocType, prefill } = await AIChatService.parseQueryToDoc(trimmed);
      const surfaceId = `draft-${entryId}`;
      const a2uiMessages = buildDocDraftA2uiMessages(surfaceId, targetDocType, prefill, trimmed);

      setQuery('');
      setEntries((prev) => [
        ...prev,
        {
          id: entryId,
          prompt: trimmed,
          summary: `Opened new ${targetDocType} form with extracted fields.`,
          surfaceId,
          a2uiMessages,
          targetDocType,
        },
      ]);
      navigate(`/doctype/${encodeURIComponent(targetDocType)}/new`, {
        state: { prefill },
      });
    } catch (error) {
      console.error('AI Parsing failed', error);
      const fallbackSummary =
        error instanceof Error && AiRegistry.getTransport()
          ? error.message
          : 'Could not interpret that request. Try specifying a DocType name.';

      setEntries((prev) => {
        const exists = prev.some((item) => item.id === entryId);
        if (exists) {
          return prev.map((item) =>
            item.id === entryId ? { ...item, summary: fallbackSummary } : item
          );
        }
        return [
          ...prev,
          {
            id: entryId,
            prompt: trimmed,
            summary: fallbackSummary,
          },
        ];
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (e.key === 'Escape' && resolvedMode === 'floating') {
      e.preventDefault();
      setAiMode('hidden');
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void submitQuery(query);
    }
  };

  // ============================================================================
  // 1. Sidebar-docked compact card (inside AppSidebar)
  // ============================================================================
  if (resolvedMode === 'sidebar') {
    return (
      <div
        data-testid="ai-assistant-sidebar"
        className="mx-2 mb-2 rounded-lg border bg-background p-2.5 shadow-sm group-data-[collapsible=icon]:hidden"
      >
        <div className="mb-2 flex items-center justify-between gap-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <Sparkles className="size-3.5 shrink-0 text-primary" />
            <span className="truncate text-xs font-medium text-foreground">
              {assistantTitle}
            </span>
          </div>
          <div className="flex items-center">
            <AiDockMenu currentMode="sidebar" onSelectMode={setAiMode} side="top" />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Hide AI Assistant"
              title="Hide (⌘J)"
              onClick={() => setAiMode('hidden')}
              className="size-6 text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" />
            </Button>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <input
            type="text"
            aria-label="Ask AI Assistant"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={isProcessing}
            placeholder={isProcessing ? 'Processing...' : 'Ask AI or draft a doc...'}
            className="h-8 min-w-0 flex-1 rounded-md border border-input bg-muted/40 px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50"
          />
          <Button
            type="button"
            size="icon"
            aria-label="Send AI prompt"
            onClick={() => void submitQuery(query)}
            disabled={!query.trim() || isProcessing}
            className="size-8 shrink-0"
          >
            {isProcessing ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <ArrowUp className="size-3.5" />
            )}
          </Button>
        </div>
      </div>
    );
  }

  // ============================================================================
  // 2. Right-docked Copilot Panel (in-flow on desktop, Sheet on mobile)
  // ============================================================================
  if (resolvedMode === 'panel') {
    const panelInner = (
      <div className="flex h-full flex-col">
        <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b px-4">
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex size-6 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
              <Sparkles className="size-3.5" />
            </div>
            <span className="truncate text-sm font-semibold">{assistantTitle}</span>
          </div>
          <div className="flex items-center gap-1">
            {entries.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Clear AI conversation"
                title="Clear conversation"
                onClick={() => {
                  setEntries([]);
                  sessionIdRef.current = undefined;
                }}
                className="size-7 text-muted-foreground hover:text-foreground"
              >
                <RotateCcw className="size-3.5" />
              </Button>
            )}
            <AiDockMenu currentMode="panel" onSelectMode={setAiMode} />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Hide AI Assistant"
              title="Hide (⌘J)"
              onClick={() => setAiMode('hidden')}
              className="size-7 text-muted-foreground hover:text-foreground"
            >
              <X className="size-4" />
            </Button>
          </div>
        </div>

        <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-4">
          {entries.length === 0 ? (
            <div className="flex flex-1 flex-col justify-center gap-4 text-center">
              <div className="mx-auto flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                <Sparkles className="size-5" />
              </div>
              <div className="flex flex-col gap-1">
                <p className="text-sm font-medium text-foreground">
                  How can I help with your workspace?
                </p>
                <p className="text-xs text-muted-foreground">
                  Describe a document to draft and pre-fill fields automatically.
                </p>
              </div>
              <div className="flex flex-col gap-1.5">
                {QUICK_PROMPTS.map((starter) => (
                  <Button
                    key={starter}
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isProcessing}
                    onClick={() => void submitQuery(starter)}
                    className="h-auto justify-start whitespace-normal py-2 text-left text-xs font-normal"
                  >
                    {starter}
                  </Button>
                ))}
              </div>
            </div>
          ) : (
            entries.map((entry) => {
              const hasA2ui = Boolean(entry.a2uiMessages && entry.a2uiMessages.length > 0);
              return (
                <div key={entry.id} className="flex flex-col gap-2">
                  <div className="ml-auto max-w-[85%] rounded-lg bg-primary px-3 py-2 text-xs text-primary-foreground">
                    {entry.prompt}
                  </div>
                  {entry.summary && (
                    <div className="mr-auto max-w-[90%] rounded-lg border bg-muted/40 px-3 py-2 text-xs text-foreground">
                      {entry.summary}
                    </div>
                  )}
                  {hasA2ui && entry.a2uiMessages && (
                    <div className="w-full">
                      <Suspense
                        fallback={
                          <div className="rounded-lg border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                            Rendering interactive surface…
                          </div>
                        }
                      >
                        <A2uiSurfaceRenderer
                          messages={entry.a2uiMessages}
                          surfaceId={entry.surfaceId}
                          onAction={(action) => handleSurfaceAction(entry.id, action)}
                        />
                      </Suspense>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div className="shrink-0 border-t p-3">
          <div className="flex items-end gap-2 rounded-lg border bg-background p-2 focus-within:ring-1 focus-within:ring-ring">
            <textarea
              rows={2}
              aria-label="Ask AI Assistant"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={isProcessing}
              placeholder={
                isProcessing ? 'Processing...' : 'Ask AI to draft a document... (Enter to send)'
              }
              className="min-w-0 flex-1 resize-none bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none disabled:opacity-50"
            />
            <Button
              type="button"
              size="icon"
              aria-label="Send AI prompt"
              onClick={() => void submitQuery(query)}
              disabled={!query.trim() || isProcessing}
              className="size-8 shrink-0"
            >
              {isProcessing ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <ArrowUp className="size-4" />
              )}
            </Button>
          </div>
          <p className="mt-1.5 text-center text-[11px] text-muted-foreground">
            Press <kbd className="rounded border bg-muted px-1 font-mono text-[10px]">⌘J</kbd> to
            hide or show anytime
          </p>
        </div>
      </div>
    );

    if (isMobile) {
      return (
        <Sheet open onOpenChange={(open) => !open && setAiMode('hidden')}>
          <SheetContent
            side="right"
            className="w-full p-0 sm:max-w-sm [&>button]:hidden"
          >
            <SheetHeader className="sr-only">
              <SheetTitle>{assistantTitle}</SheetTitle>
              <SheetDescription>AI workspace assistant panel</SheetDescription>
            </SheetHeader>
            {panelInner}
          </SheetContent>
        </Sheet>
      );
    }

    return (
      <aside
        aria-label={assistantTitle}
        data-testid="ai-assistant-panel"
        className="sticky top-14 flex h-[calc(100svh-3.5rem)] w-[360px] shrink-0 flex-col border-l bg-background"
      >
        {panelInner}
      </aside>
    );
  }

  // ============================================================================
  // 3. Compact Dismissible Floating Bar
  // ============================================================================
  return (
    <div
      data-testid="ai-assistant-floating"
      className="fixed bottom-5 left-1/2 z-40 w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2"
    >
      <div className="flex items-center gap-1.5 rounded-xl border bg-background/95 p-1.5 pl-3 shadow-lg backdrop-blur supports-[backdrop-filter]:bg-background/85">
        <Sparkles className="size-4 shrink-0 text-primary" />
        <input
          type="text"
          aria-label="Ask AI Assistant"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={isProcessing}
          placeholder={
            isProcessing ? 'Processing...' : `Ask ${assistantTitle}... (Esc to hide)`
          }
          className="h-9 min-w-0 flex-1 bg-transparent px-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none disabled:opacity-50"
        />
        <AiDockMenu currentMode="floating" onSelectMode={setAiMode} side="top" />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Hide AI Assistant"
          title="Hide (⌘J)"
          onClick={() => setAiMode('hidden')}
          className="size-7 text-muted-foreground hover:text-foreground"
        >
          <X className="size-4" />
        </Button>
        <Button
          type="button"
          size="icon"
          aria-label="Send AI prompt"
          onClick={() => void submitQuery(query)}
          disabled={!query.trim() || isProcessing}
          className={cn('size-8 shrink-0 rounded-lg')}
        >
          {isProcessing ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <ArrowUp className="size-4" />
          )}
        </Button>
      </div>
    </div>
  );
};
