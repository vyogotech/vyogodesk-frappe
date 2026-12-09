import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUp,
  ChevronDown,
  Cpu,
  FileImage,
  FileSpreadsheet,
  FileText,
  Loader2,
  Paperclip,
  Square,
  X,
} from 'lucide-react';
import type {
  AIAttachment,
  AIModelOption,
  AIPageContext,
} from '../../core/registry/AiRegistry';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { cn } from '../../lib/utils';

export interface AiPromptComposerProps {
  value: string;
  onChange: (next: string) => void;
  onSubmit: () => void;
  onStop?: () => void;
  isProcessing: boolean;
  placeholder?: string;
  models: readonly AIModelOption[];
  selectedModelId: string;
  onSelectModel: (modelId: string) => void;
  attachments: readonly AIAttachment[];
  onAddFiles: (files: FileList | File[]) => void;
  onRemoveAttachment: (id: string) => void;
  pageContext?: AIPageContext | null;
  includePageContext?: boolean;
  onTogglePageContext?: (include: boolean) => void;
  variant?: 'panel' | 'sidebar' | 'floating';
  onEscape?: () => void;
  leadingIcon?: React.ReactNode;
  trailingActions?: React.ReactNode;
}

const ACCEPTED_FILE_TYPES =
  '.pdf,.png,.jpg,.jpeg,.webp,.gif,.csv,.xlsx,.xls,.txt,.md,.json,.doc,.docx';

function formatAttachmentSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatPageContextLabel(ctx?: AIPageContext | null): string | null {
  if (!ctx) return null;
  if (ctx.doctype && ctx.docname) return `${ctx.doctype} · ${ctx.docname}`;
  if (ctx.doctype) return ctx.doctype;
  if (ctx.report) return `Report · ${ctx.report}`;
  if (ctx.workspace) return `Workspace · ${ctx.workspace}`;
  return null;
}

function getAttachmentIcon(mimeType: string, name: string): React.ComponentType<{ className?: string }> {
  if (mimeType.startsWith('image/')) return FileImage;
  const lower = name.toLowerCase();
  if (
    mimeType.includes('spreadsheet') ||
    mimeType.includes('csv') ||
    lower.endsWith('.csv') ||
    lower.endsWith('.xlsx') ||
    lower.endsWith('.xls')
  ) {
    return FileSpreadsheet;
  }
  return FileText;
}

interface ModelSelectorProps {
  models: readonly AIModelOption[];
  selectedModelId: string;
  onSelectModel: (modelId: string) => void;
  compact?: boolean;
  side?: 'top' | 'bottom';
  disabled?: boolean;
}

const ModelSelectorMenu: React.FC<ModelSelectorProps> = ({
  models,
  selectedModelId,
  onSelectModel,
  compact = false,
  side = 'top',
  disabled = false,
}) => {
  const activeModel = models.find((m) => m.id === selectedModelId) ?? models[0];

  const groupedModels = useMemo(() => {
    const groups = new Map<string, AIModelOption[]>();
    for (const model of models) {
      const provider = model.provider?.trim() || 'Models';
      const existing = groups.get(provider);
      if (existing) existing.push(model);
      else groups.set(provider, [model]);
    }
    return Array.from(groups.entries());
  }, [models]);

  if (!activeModel) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={disabled}
          aria-label="Select AI model"
          title={`Model: ${activeModel.label}`}
          className={cn(
            'gap-1 text-muted-foreground hover:text-foreground font-normal',
            compact ? 'h-7 px-1.5 text-[11px] max-w-[130px]' : 'h-7 px-2 text-xs max-w-[170px]'
          )}
        >
          <Cpu className="size-3.5 shrink-0" />
          <span className="truncate">{activeModel.label}</span>
          <ChevronDown className="size-3 shrink-0 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side={side} className="w-64">
        <DropdownMenuRadioGroup value={activeModel.id} onValueChange={onSelectModel}>
          {groupedModels.map(([provider, items], groupIdx) => (
            <React.Fragment key={provider}>
              {groupIdx > 0 && <DropdownMenuSeparator />}
              <DropdownMenuGroup>
                <DropdownMenuLabel className="text-[11px] text-muted-foreground">
                  {provider}
                </DropdownMenuLabel>
                {items.map((model) => (
                  <DropdownMenuRadioItem
                    key={model.id}
                    value={model.id}
                    className="flex flex-col items-start gap-0.5 py-1.5"
                  >
                    <span className="text-xs font-medium text-foreground">{model.label}</span>
                    {model.description && (
                      <span className="text-[11px] text-muted-foreground leading-snug">
                        {model.description}
                      </span>
                    )}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuGroup>
            </React.Fragment>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

interface AttachmentChipBarProps {
  attachments: readonly AIAttachment[];
  onRemove: (id: string) => void;
  disabled?: boolean;
}

const AttachmentChipBar: React.FC<AttachmentChipBarProps> = ({
  attachments,
  onRemove,
  disabled = false,
}) => {
  if (attachments.length === 0) return null;

  return (
    <div
      data-testid="ai-attachment-list"
      className="flex flex-wrap items-center gap-1.5"
    >
      {attachments.map((att) => {
        const Icon = getAttachmentIcon(att.mimeType, att.name);
        const isError = att.status === 'error';
        const isUploading = att.status === 'uploading';
        return (
          <div
            key={att.id}
            title={isError ? att.error || 'Upload failed' : att.name}
            className={cn(
              'flex max-w-full items-center gap-1.5 rounded-md border px-2 py-1 text-[11px]',
              isError
                ? 'border-destructive/40 bg-destructive/10 text-destructive'
                : 'border-primary/20 bg-primary/[0.06] text-foreground'
            )}
          >
            {att.previewUrl && !isError ? (
              <img
                src={att.previewUrl}
                alt={att.name}
                className="size-4 shrink-0 rounded-sm object-cover"
              />
            ) : isUploading ? (
              <Loader2 className="size-3.5 shrink-0 animate-spin text-primary" />
            ) : isError ? (
              <AlertCircle className="size-3.5 shrink-0 text-destructive" />
            ) : (
              <Icon className="size-3.5 shrink-0 text-primary" />
            )}
            <span className="max-w-[140px] truncate font-medium">{att.name}</span>
            {att.size > 0 && (
              <span className="shrink-0 text-[10px] text-muted-foreground">
                {formatAttachmentSize(att.size)}
              </span>
            )}
            <button
              type="button"
              disabled={disabled}
              aria-label={`Remove ${att.name}`}
              onClick={() => onRemove(att.id)}
              className="ml-0.5 rounded-sm p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50"
            >
              <X className="size-3" />
            </button>
          </div>
        );
      })}
    </div>
  );
};

/**
 * Shadcn-styled AI Prompt Composer supporting model selection, multi-file document uploads
 * (button + drag-and-drop), active Frappe page-context toggling, and stop/cancel control.
 */
export const AiPromptComposer: React.FC<AiPromptComposerProps> = ({
  value,
  onChange,
  onSubmit,
  onStop,
  isProcessing,
  placeholder,
  models,
  selectedModelId,
  onSelectModel,
  attachments,
  onAddFiles,
  onRemoveAttachment,
  pageContext,
  includePageContext = true,
  onTogglePageContext,
  variant = 'panel',
  onEscape,
  leadingIcon,
  trailingActions,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);

  const activeModel = models.find((m) => m.id === selectedModelId) ?? models[0];
  const supportsAttachments = activeModel?.supportsAttachments !== false;
  const hasUploadingAttachment = attachments.some((att) => att.status === 'uploading');
  const hasReadyAttachment = attachments.some((att) => att.status === 'ready');
  const canSubmit = !isProcessing && !hasUploadingAttachment && (Boolean(value.trim()) || hasReadyAttachment);
  const showStop = isProcessing && Boolean(onStop);

  const contextLabel = formatPageContextLabel(pageContext);

  const triggerFilePicker = () => {
    if (!supportsAttachments || isProcessing) return;
    fileInputRef.current?.click();
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      onAddFiles(e.target.files);
    }
    // Reset input value so re-selecting the same file fires onChange again.
    e.target.value = '';
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!supportsAttachments || isProcessing) return;
    if (e.dataTransfer.types.includes('Files')) {
      e.preventDefault();
      setIsDraggingFiles(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setIsDraggingFiles(false);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingFiles(false);
    if (!supportsAttachments || isProcessing) return;
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onAddFiles(e.dataTransfer.files);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (e.key === 'Escape' && onEscape) {
      e.preventDefault();
      onEscape();
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (canSubmit) onSubmit();
    }
  };

  const handleTextareaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    onChange(e.target.value);
    const el = textareaRef.current;
    if (el) {
      el.style.height = 'auto';
      el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
    }
  };

  const hiddenFileInput = (
    <input
      ref={fileInputRef}
      type="file"
      multiple
      accept={ACCEPTED_FILE_TYPES}
      aria-label="Upload documents for AI"
      onChange={handleFileInputChange}
      className="hidden"
    />
  );

  const actionButton = showStop ? (
    <Button
      type="button"
      size="icon"
      variant="destructive"
      aria-label="Stop generating"
      title="Stop generating"
      onClick={onStop}
      className="size-7 shrink-0 rounded-md"
    >
      <Square className="size-3 fill-current" />
    </Button>
  ) : (
    <Button
      type="button"
      size="icon"
      aria-label="Send AI prompt"
      onClick={onSubmit}
      disabled={!canSubmit}
      className={cn('shrink-0', variant === 'floating' ? 'size-8 rounded-lg' : 'size-7 rounded-md')}
    >
      {isProcessing ? (
        <Loader2 className="size-3.5 animate-spin" />
      ) : (
        <ArrowUp className="size-3.5" />
      )}
    </Button>
  );

  // ============================================================================
  // Floating Bar Variant
  // ============================================================================
  if (variant === 'floating') {
    return (
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={cn(
          'flex flex-col gap-1.5 rounded-xl border bg-background/95 p-1.5 pl-3 shadow-lg backdrop-blur supports-[backdrop-filter]:bg-background/85 transition-colors',
          isDraggingFiles && 'ring-2 ring-primary/50 bg-accent/30'
        )}
      >
        {hiddenFileInput}
        {attachments.length > 0 && (
          <div className="pr-1.5 pt-1">
            <AttachmentChipBar
              attachments={attachments}
              onRemove={onRemoveAttachment}
              disabled={isProcessing}
            />
          </div>
        )}
        <div className="flex items-center gap-1.5">
          {leadingIcon}
          <input
            type="text"
            aria-label="Ask AI Assistant"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={isProcessing}
            placeholder={placeholder}
            className="h-9 min-w-0 flex-1 bg-transparent px-2 text-sm text-foreground placeholder:text-muted-foreground outline-none focus:outline-none focus-visible:outline-none disabled:opacity-50"
          />
          {supportsAttachments && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Attach documents"
              title="Attach documents or images"
              disabled={isProcessing}
              onClick={triggerFilePicker}
              className="size-7 shrink-0 text-muted-foreground hover:text-foreground"
            >
              <Paperclip className="size-4" />
            </Button>
          )}
          <ModelSelectorMenu
            models={models}
            selectedModelId={selectedModelId}
            onSelectModel={onSelectModel}
            compact
            side="top"
            disabled={isProcessing}
          />
          {trailingActions}
          {actionButton}
        </div>
      </div>
    );
  }

  // ============================================================================
  // Sidebar Compact Card Variant
  // ============================================================================
  if (variant === 'sidebar') {
    return (
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={cn(
          'flex flex-col gap-1.5 rounded-md border border-input bg-muted/30 p-1.5 focus-within:ring-1 focus-within:ring-ring transition-colors',
          isDraggingFiles && 'ring-2 ring-primary/50 bg-accent/30'
        )}
      >
        {hiddenFileInput}
        <AttachmentChipBar
          attachments={attachments}
          onRemove={onRemoveAttachment}
          disabled={isProcessing}
        />
        <input
          type="text"
          aria-label="Ask AI Assistant"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={isProcessing}
          placeholder={placeholder}
          className="h-7 min-w-0 w-full bg-transparent px-1.5 text-xs text-foreground placeholder:text-muted-foreground outline-none focus:outline-none focus-visible:outline-none disabled:opacity-50"
        />
        <div className="flex items-center justify-between gap-1">
          <div className="flex min-w-0 items-center gap-0.5">
            {supportsAttachments && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Attach documents"
                title="Attach documents or images"
                disabled={isProcessing}
                onClick={triggerFilePicker}
                className="size-7 shrink-0 text-muted-foreground hover:text-foreground"
              >
                <Paperclip className="size-3.5" />
              </Button>
            )}
            <ModelSelectorMenu
              models={models}
              selectedModelId={selectedModelId}
              onSelectModel={onSelectModel}
              compact
              side="top"
              disabled={isProcessing}
            />
          </div>
          {actionButton}
        </div>
      </div>
    );
  }

  // ============================================================================
  // Full Right-Docked Panel Composer Variant (shadcn PromptInput layout)
  // ============================================================================
  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={cn(
        'flex flex-col gap-2 rounded-lg border bg-background p-2.5 shadow-sm focus-within:border-primary/40 focus-within:ring-2 focus-within:ring-primary/15 transition-all',
        isDraggingFiles && 'ring-2 ring-primary/50 bg-accent/30'
      )}
    >
      {hiddenFileInput}

      {(contextLabel || attachments.length > 0) && (
        <div className="flex flex-col gap-1.5">
          {contextLabel && onTogglePageContext && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-pressed={includePageContext}
                aria-label={
                  includePageContext
                    ? `Exclude page context: ${contextLabel}`
                    : `Include page context: ${contextLabel}`
                }
                onClick={() => onTogglePageContext(!includePageContext)}
                className="inline-flex max-w-full items-center focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring rounded-full"
              >
                <Badge
                  variant={includePageContext ? 'secondary' : 'outline'}
                  className={cn(
                    'max-w-full gap-1 px-2 py-0.5 text-[11px] font-medium cursor-pointer transition-colors',
                    includePageContext
                      ? 'border border-primary/20 bg-primary/10 text-primary hover:bg-primary/15'
                      : 'opacity-60 line-through'
                  )}
                >
                  <FileText className="size-3 shrink-0 text-primary" />
                  <span className="truncate">{contextLabel}</span>
                </Badge>
              </button>
            </div>
          )}

          <AttachmentChipBar
            attachments={attachments}
            onRemove={onRemoveAttachment}
            disabled={isProcessing}
          />
        </div>
      )}

      <textarea
        ref={textareaRef}
        rows={2}
        aria-label="Ask AI Assistant"
        value={value}
        onChange={handleTextareaChange}
        onKeyDown={handleKeyDown}
        disabled={isProcessing}
        placeholder={placeholder}
        className="min-w-0 w-full resize-none bg-transparent text-sm text-foreground placeholder:text-muted-foreground outline-none focus:outline-none focus-visible:outline-none disabled:opacity-50"
      />

      <div className="flex items-center justify-between gap-2 pt-0.5">
        <div className="flex min-w-0 items-center gap-1">
          {supportsAttachments && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Attach documents"
              title="Attach documents or images"
              disabled={isProcessing}
              onClick={triggerFilePicker}
              className="size-7 shrink-0 text-muted-foreground hover:text-foreground"
            >
              <Paperclip className="size-4" />
            </Button>
          )}
          <ModelSelectorMenu
            models={models}
            selectedModelId={selectedModelId}
            onSelectModel={onSelectModel}
            side="top"
            disabled={isProcessing}
          />
        </div>

        <div className="flex items-center gap-1.5">
          {isDraggingFiles && (
            <span className="text-[11px] text-primary font-medium">Drop files to attach</span>
          )}
          {actionButton}
        </div>
      </div>
    </div>
  );
};
