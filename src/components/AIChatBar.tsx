import React, { Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { ActionPayload, ProcessableMessage } from '@a2ui/web_core';
import {
  Check,
  EyeOff,
  FileText,
  History,
  MoreHorizontal,
  PanelBottom,
  PanelLeft,
  PanelRight,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { AIChatService } from '../lib/ai/AIChatService';
import {
  buildDocDraftA2uiMessages,
  parsePageContextFromRoute,
} from '../lib/ai/a2uiAdapters';
import {
  AiRegistry,
  type AIAttachment,
  type AIChatPromptContext,
  type AIChatResponse,
  type AIModelOption,
  type AIPageContext,
  type AISessionSummary,
} from '../core/registry/AiRegistry';
import { getFrappeClient } from '../lib/api/client';
import { useShellConfig } from '../hooks/useShellConfig';
import { useIsMobile } from '../hooks/use-mobile';
import {
  useUIStore,
  type ActiveAiAssistantMode,
} from '../store/uiStore';
import type { AiAssistantMode } from '../core/registry/ShellRegistry';
import { AiPromptComposer } from './ai/AiPromptComposer';
import { Badge } from './ui/badge';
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
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from './ui/sheet';

// Lazy-loaded so apps with `shell.aiChatBar: false` or hidden assistant pay zero A2UI bundle cost.
const A2uiSurfaceRenderer = React.lazy(() => import('./ai/A2uiSurfaceRenderer'));

const STORAGE_KEY_AI_DRAFT = 'frappe_ui_ai_draft';

function readStoredDraft(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(STORAGE_KEY_AI_DRAFT) ?? '';
  } catch {
    return '';
  }
}

function persistDraft(value: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (value) window.localStorage.setItem(STORAGE_KEY_AI_DRAFT, value);
    else window.localStorage.removeItem(STORAGE_KEY_AI_DRAFT);
  } catch {
    // Ignore quota / privacy errors.
  }
}

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (error instanceof Error && error.name === 'AbortError')
  );
}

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
  attachments?: AIAttachment[];
  model?: string;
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
  const { aiMode, setAiMode, aiModel, setAiModel } = useUIStore();
  const shell = useShellConfig();
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const location = useLocation();

  const registryVersion = useSyncExternalStore(AiRegistry.subscribe, AiRegistry.getSnapshot);
  const transport = useMemo(() => {
    void registryVersion;
    return AiRegistry.getTransport();
  }, [registryVersion]);

  const registryModels = useMemo(() => {
    void registryVersion;
    return AiRegistry.getModels();
  }, [registryVersion]);

  const [dynamicModels, setDynamicModels] = useState<AIModelOption[] | null>(null);
  const [query, setQuery] = useState<string>(() => readStoredDraft());
  const [attachments, setAttachments] = useState<AIAttachment[]>([]);
  const [includePageContext, setIncludePageContext] = useState(true);
  const [isProcessing, setIsProcessing] = useState(false);
  const [entries, setEntries] = useState<AssistantEntry[]>([]);

  const [historyOpen, setHistoryOpen] = useState(false);
  const [sessions, setSessions] = useState<AISessionSummary[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);

  const sessionIdRef = useRef<string | undefined>(undefined);
  const entryCounterRef = useRef(0);
  const attachmentCounterRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const previewUrlsRef = useRef<Set<string>>(new Set());

  const resolvedMode: ActiveAiAssistantMode | null =
    modeProp ?? (aiMode === 'hidden' ? null : aiMode);

  // Load dynamic models from active transport when available.
  useEffect(() => {
    let cancelled = false;
    if (!transport?.listModels) {
      setDynamicModels(null);
      return;
    }
    void transport
      .listModels()
      .then((list) => {
        if (!cancelled && Array.isArray(list) && list.length > 0) {
          setDynamicModels(list);
        }
      })
      .catch(() => {
        if (!cancelled) setDynamicModels(null);
      });
    return () => {
      cancelled = true;
    };
  }, [transport]);

  // Revoke object URL previews cleanly on unmount.
  useEffect(() => {
    const urls = previewUrlsRef.current;
    return () => {
      for (const url of urls) {
        if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
          URL.revokeObjectURL(url);
        }
      }
      urls.clear();
    };
  }, []);

  const availableModels = useMemo<readonly AIModelOption[]>(() => {
    if (AiRegistry.hasCustomModels()) return registryModels;
    if (dynamicModels && dynamicModels.length > 0) return dynamicModels;
    return registryModels;
  }, [registryModels, dynamicModels]);

  const selectedModelId = useMemo(() => {
    if (aiModel && availableModels.some((m) => m.id === aiModel)) {
      return aiModel;
    }
    return availableModels[0]?.id ?? '';
  }, [aiModel, availableModels]);

  const livePageContextPatch = useMemo(() => {
    void registryVersion;
    return AiRegistry.getActivePageContextPatch();
  }, [registryVersion]);

  const pageContext = useMemo<AIPageContext>(
    () => ({
      ...parsePageContextFromRoute(location.pathname),
      ...(livePageContextPatch ?? {}),
    }),
    [location.pathname, livePageContextPatch]
  );

  if (!resolvedMode) {
    return null;
  }

  const assistantTitle = shell.brand?.name ? `${shell.brand.name} AI` : 'AI Assistant';

  const handleQueryChange = (next: string) => {
    setQuery(next);
    persistDraft(next);
  };

  const handleAddFiles = (incoming: FileList | File[]) => {
    const files = Array.from(incoming);
    if (files.length === 0) return;

    for (const file of files) {
      const id = `att-${Date.now()}-${attachmentCounterRef.current++}`;
      const isImage = file.type.startsWith('image/');
      const previewUrl =
        isImage && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
          ? URL.createObjectURL(file)
          : undefined;
      if (previewUrl) previewUrlsRef.current.add(previewUrl);

      const initial: AIAttachment = {
        id,
        name: file.name,
        size: file.size,
        mimeType: file.type || 'application/octet-stream',
        status: 'uploading',
        previewUrl,
      };
      setAttachments((prev) => [...prev, initial]);

      const upload = async () => {
        try {
          if (transport?.uploadAttachment) {
            const uploaded = await transport.uploadAttachment(file);
            setAttachments((prev) =>
              prev.map((att) =>
                att.id === id
                  ? {
                      ...att,
                      status: 'ready',
                      fileUrl: uploaded.fileUrl,
                      fileName: uploaded.fileName,
                    }
                  : att
              )
            );
            return;
          }

          let client: ReturnType<typeof getFrappeClient> | null = null;
          try {
            client = getFrappeClient();
          } catch {
            client = null;
          }

          if (client && typeof client.uploadFile === 'function') {
            const uploaded = await client.uploadFile({
              file,
              isPrivate: true,
              folder: 'Home',
            });
            setAttachments((prev) =>
              prev.map((att) =>
                att.id === id
                  ? {
                      ...att,
                      status: 'ready',
                      fileUrl: uploaded.file_url,
                      fileName: uploaded.name,
                    }
                  : att
              )
            );
            return;
          }

          // Graceful local fallback when FrappeClient is not initialized.
          setAttachments((prev) =>
            prev.map((att) => (att.id === id ? { ...att, status: 'ready' } : att))
          );
        } catch (err) {
          setAttachments((prev) =>
            prev.map((att) =>
              att.id === id
                ? {
                    ...att,
                    status: 'error',
                    error: err instanceof Error ? err.message : 'Upload failed',
                  }
                : att
            )
          );
        }
      };

      void upload();
    }
  };

  const handleRemoveAttachment = (id: string) => {
    setAttachments((prev) => {
      const target = prev.find((att) => att.id === id);
      if (target?.previewUrl) {
        previewUrlsRef.current.delete(target.previewUrl);
        if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
          URL.revokeObjectURL(target.previewUrl);
        }
      }
      return prev.filter((att) => att.id !== id);
    });
  };

  const buildPromptContext = (
    readyAttachments?: readonly AIAttachment[],
    signal?: AbortSignal
  ): AIChatPromptContext => ({
    sessionId: sessionIdRef.current,
    route: location.pathname,
    model: selectedModelId || undefined,
    attachments: readyAttachments?.length ? readyAttachments : undefined,
    pageContext: includePageContext ? pageContext : undefined,
    signal,
  });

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
          ...('surfaceId' in patch ? { surfaceId: patch.surfaceId } : {}),
          ...(patch.a2uiMessages !== undefined ? { a2uiMessages: patch.a2uiMessages } : {}),
          ...(patch.targetDocType !== undefined ? { targetDocType: patch.targetDocType } : {}),
        };
      })
    );
  };

  const handleStop = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsProcessing(false);
  };

  const handleOpenHistory = async (open: boolean) => {
    setHistoryOpen(open);
    if (!open || !transport?.listSessions) return;
    setLoadingSessions(true);
    try {
      const list = await transport.listSessions();
      setSessions(Array.isArray(list) ? list : []);
    } catch {
      setSessions([]);
    } finally {
      setLoadingSessions(false);
    }
  };

  const handleSelectSession = async (session: AISessionSummary) => {
    setHistoryOpen(false);
    if (!transport?.loadSession) return;
    setIsProcessing(true);
    try {
      const turns = await transport.loadSession(session.id);
      sessionIdRef.current = session.id;
      setEntries(
        turns.map((turn) => ({
          id: turn.id,
          prompt: turn.prompt,
          summary: turn.summary,
          surfaceId: turn.surfaceId,
          a2uiMessages: turn.a2uiMessages,
          attachments: turn.attachments,
          model: turn.model,
        }))
      );
    } catch (error) {
      console.error('Failed to load AI session', error);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSurfaceAction = async (entryId: string, action: ActionPayload) => {
    const activeTransport = AiRegistry.getTransport();
    if (!activeTransport?.sendAction) return;

    setIsProcessing(true);
    try {
      const response = await activeTransport.sendAction(action, buildPromptContext());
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
            const createsNewSurface = Boolean(
              response.a2uiMessages?.some((msg) => 'createSurface' in msg && msg.createSurface)
            );
            return {
              ...item,
              ...(response.summary ? { summary: response.summary } : {}),
              ...(mergedMessages ? { a2uiMessages: mergedMessages } : {}),
              ...(createsNewSurface ? { surfaceId: undefined } : {}),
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
      if (isAbortError(error)) return;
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
    const readyAttachments = attachments.filter((att) => att.status === 'ready');
    const trimmed =
      rawPrompt.trim() ||
      (readyAttachments.length > 0
        ? `Analyze attached document${readyAttachments.length > 1 ? 's' : ''}: ${readyAttachments
            .map((a) => a.name)
            .join(', ')}`
        : '');

    if (!trimmed || isProcessing) return;

    const entryId = `${Date.now()}-${entryCounterRef.current++}`;
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsProcessing(true);

    try {
      const activeTransport = AiRegistry.getTransport();

      if (activeTransport) {
        setQuery('');
        persistDraft('');
        setAttachments([]);
        setEntries((prev) => [
          ...prev,
          {
            id: entryId,
            prompt: trimmed,
            attachments: readyAttachments.length > 0 ? readyAttachments : undefined,
            model: selectedModelId || undefined,
          },
        ]);

        const response = await activeTransport.sendPrompt(
          trimmed,
          buildPromptContext(readyAttachments, controller.signal),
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
      persistDraft('');
      setAttachments([]);
      setEntries((prev) => [
        ...prev,
        {
          id: entryId,
          prompt: trimmed,
          summary: `Opened new ${targetDocType} form with extracted fields.`,
          surfaceId,
          a2uiMessages,
          targetDocType,
          attachments: readyAttachments.length > 0 ? readyAttachments : undefined,
          model: selectedModelId || undefined,
        },
      ]);
      navigate(`/doctype/${encodeURIComponent(targetDocType)}/new`, {
        state: { prefill },
      });
    } catch (error) {
      if (isAbortError(error)) {
        setEntries((prev) =>
          prev.map((item) =>
            item.id === entryId && !item.summary && !item.a2uiMessages?.length
              ? { ...item, summary: 'Generation stopped.' }
              : item
          )
        );
        return;
      }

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
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setIsProcessing(false);
    }
  };

  // ============================================================================
  // 1. Sidebar-docked compact card (inside AppSidebar)
  // ============================================================================
  if (resolvedMode === 'sidebar') {
    return (
      <div
        data-testid="ai-assistant-sidebar"
        className="mx-2 mb-2 flex flex-col gap-2 rounded-lg border bg-background p-2.5 shadow-sm group-data-[collapsible=icon]:hidden"
      >
        <div className="flex items-center justify-between gap-1">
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

        <AiPromptComposer
          variant="sidebar"
          value={query}
          onChange={handleQueryChange}
          onSubmit={() => void submitQuery(query)}
          onStop={transport ? handleStop : undefined}
          isProcessing={isProcessing}
          placeholder={isProcessing ? 'Processing...' : 'Ask AI or attach a doc...'}
          models={availableModels}
          selectedModelId={selectedModelId}
          onSelectModel={setAiModel}
          attachments={attachments}
          onAddFiles={handleAddFiles}
          onRemoveAttachment={handleRemoveAttachment}
        />
      </div>
    );
  }

  // ============================================================================
  // 2. Right-docked Copilot Panel (in-flow on desktop, Sheet on mobile)
  // ============================================================================
  if (resolvedMode === 'panel') {
    const panelInner = (
      <div className="flex h-full flex-col bg-muted/20">
        <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b bg-card px-4">
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex size-6 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
              <Sparkles className="size-3.5" />
            </div>
            <span className="truncate text-sm font-semibold">{assistantTitle}</span>
          </div>
          <div className="flex items-center gap-1">
            {transport?.listSessions && (
              <Popover open={historyOpen} onOpenChange={(open) => void handleOpenHistory(open)}>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Conversation history"
                    title="Conversation history"
                    className="size-7 text-muted-foreground hover:text-foreground"
                  >
                    <History className="size-3.5" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-64 p-2">
                  <div className="flex flex-col gap-1">
                    <p className="px-2 py-1 text-xs font-medium text-muted-foreground">
                      Recent conversations
                    </p>
                    {loadingSessions ? (
                      <p className="px-2 py-3 text-center text-xs text-muted-foreground">
                        Loading…
                      </p>
                    ) : sessions.length === 0 ? (
                      <p className="px-2 py-3 text-center text-xs text-muted-foreground">
                        No recent conversations
                      </p>
                    ) : (
                      sessions.map((session) => (
                        <Button
                          key={session.id}
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => void handleSelectSession(session)}
                          className="h-auto justify-start px-2 py-1.5 text-left text-xs font-normal"
                        >
                          <span className="truncate">{session.title}</span>
                        </Button>
                      ))
                    )}
                  </div>
                </PopoverContent>
              </Popover>
            )}
            {entries.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Clear AI conversation"
                title="New conversation"
                onClick={() => {
                  handleStop();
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
              <div className="mx-auto flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/15">
                <Sparkles className="size-5" />
              </div>
              <div className="flex flex-col gap-1">
                <p className="text-sm font-semibold text-foreground">
                  How can I help with your workspace?
                </p>
                <p className="text-xs text-muted-foreground">
                  Ask a question, upload documents, or draft a record automatically.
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
                    className="h-auto justify-start whitespace-normal bg-card py-2 text-left text-xs font-normal hover:border-primary/40 hover:bg-primary/[0.05] hover:text-foreground"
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
                  <div className="ml-auto flex max-w-[85%] flex-col items-end gap-1.5">
                    {entry.attachments && entry.attachments.length > 0 && (
                      <div className="flex flex-wrap justify-end gap-1">
                        {entry.attachments.map((att) => (
                          <Badge
                            key={att.id}
                            variant="secondary"
                            className="max-w-[180px] gap-1 border border-primary/20 bg-primary/10 text-[11px] font-normal text-primary"
                          >
                            <FileText className="size-3 shrink-0" />
                            <span className="truncate">{att.name}</span>
                          </Badge>
                        ))}
                      </div>
                    )}
                    <div className="rounded-lg bg-primary px-3 py-2 text-xs text-primary-foreground shadow-sm">
                      {entry.prompt}
                    </div>
                  </div>
                  {entry.summary && (
                    <div className="mr-auto max-w-[90%] rounded-lg border border-border/80 bg-card px-3 py-2 text-xs text-foreground shadow-sm">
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

        <div className="shrink-0 border-t bg-card p-3">
          <AiPromptComposer
            variant="panel"
            value={query}
            onChange={handleQueryChange}
            onSubmit={() => void submitQuery(query)}
            onStop={transport ? handleStop : undefined}
            isProcessing={isProcessing}
            placeholder={
              isProcessing
                ? 'Processing...'
                : 'Ask AI, drop files, or draft a document... (Enter to send)'
            }
            models={availableModels}
            selectedModelId={selectedModelId}
            onSelectModel={setAiModel}
            attachments={attachments}
            onAddFiles={handleAddFiles}
            onRemoveAttachment={handleRemoveAttachment}
            pageContext={pageContext}
            includePageContext={includePageContext}
            onTogglePageContext={setIncludePageContext}
          />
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
      <AiPromptComposer
        variant="floating"
        value={query}
        onChange={handleQueryChange}
        onSubmit={() => void submitQuery(query)}
        onStop={transport ? handleStop : undefined}
        onEscape={() => setAiMode('hidden')}
        isProcessing={isProcessing}
        placeholder={
          isProcessing ? 'Processing...' : `Ask ${assistantTitle}... (Esc to hide)`
        }
        models={availableModels}
        selectedModelId={selectedModelId}
        onSelectModel={setAiModel}
        attachments={attachments}
        onAddFiles={handleAddFiles}
        onRemoveAttachment={handleRemoveAttachment}
        leadingIcon={<Sparkles className="size-4 shrink-0 text-primary" />}
        trailingActions={
          <>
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
          </>
        }
      />
    </div>
  );
};
