import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useInRouterContext } from 'react-router-dom';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  File as FileIcon,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  Globe,
  Link2,
  Loader2,
  Lock,
  Paperclip,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { DocAttachment, DocTypeMeta, UploadedFile } from '../../core/types';
import { getFrappeClient } from '../../lib/api/client';
import { getRuntimeConfig } from '../../lib/api/config';
import { cn } from '../../lib/utils';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Switch } from '../ui/switch';
import { useToast } from '../ui/use-toast';

export interface DocumentAttachmentsProps {
  doctype: string;
  name: string;
  attachments?: readonly DocAttachment[];
  /** Optional DocType metadata for `max_attachments`, `make_attachments_public`, `protect_attached_files`. */
  meta?: Pick<
    DocTypeMeta,
    'max_attachments' | 'make_attachments_public' | 'protect_attached_files'
  > | null;
  /** Document docstatus (`0` Draft, `1` Submitted, `2` Cancelled) for `protect_attached_files`. */
  docstatus?: 0 | 1 | 2;
  /** Disables uploading, toggling privacy, and deleting when true. */
  readOnly?: boolean;
  /** Called after upload, URL attach, privacy toggle, or delete so the parent refreshes `docinfo`. */
  onRefresh?: () => void | Promise<void>;
  className?: string;
}

const INITIAL_VISIBLE_COUNT = 10;
const MAX_TEXT_PREVIEW_BYTES = 2 * 1024 * 1024;
const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'avif', 'bmp', 'ico']);
const TEXT_EXTENSIONS = new Set(['txt', 'csv', 'json', 'md', 'log', 'xml', 'yaml', 'yml']);

export type AttachmentPreviewKind = 'image' | 'pdf' | 'csv' | 'text' | 'unsupported';

export function resolveAttachmentUrl(attachment: Pick<DocAttachment, 'file_url' | 'file_name'>): string {
  let raw = (attachment.file_url || '').trim();
  if (!raw) {
    const fileName = (attachment.file_name || '').trim();
    if (!fileName) return '#';
    raw = fileName.startsWith('files/') ? `/${fileName}` : `/files/${fileName}`;
  }

  const isWebUrl = /^(https?:)?\/\//i.test(raw);
  if (isWebUrl) return raw;

  let encoded = encodeURI(raw).replace(/#/g, '%23');
  const backendBase = (getRuntimeConfig().backendUrl ?? '').trim().replace(/\/+$/, '');
  if (backendBase && encoded.startsWith('/')) {
    encoded = `${backendBase}${encoded}`;
  }
  return encoded;
}

export function getAttachmentPreviewKind(
  attachment: Pick<DocAttachment, 'file_type' | 'file_name' | 'file_url'>
): AttachmentPreviewKind {
  const fileType = String(attachment.file_type ?? '').trim().toLowerCase();
  const cleanName = String(attachment.file_name || attachment.file_url || '')
    .split('?')[0]
    .toLowerCase();
  const ext = cleanName.includes('.') ? cleanName.split('.').pop() || '' : '';

  if (fileType.includes('pdf') || ext === 'pdf') return 'pdf';
  if (ext === 'csv' || fileType === 'csv') return 'csv';
  if (
    fileType.includes('image') ||
    IMAGE_EXTENSIONS.has(fileType) ||
    IMAGE_EXTENSIONS.has(ext)
  ) {
    return 'image';
  }
  if (TEXT_EXTENSIONS.has(ext) || fileType.includes('text') || fileType === 'json') {
    return 'text';
  }
  return 'unsupported';
}

export function formatAttachmentSize(bytes?: number | null): string {
  if (bytes === undefined || bytes === null || !Number.isFinite(Number(bytes))) return '';
  const n = Number(bytes);
  if (n <= 0) return '';
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function parseSimpleCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some((v) => v.length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    if (row.some((v) => v.length > 0)) rows.push(row);
  }
  return rows;
}

function getErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) {
    return err.message.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }
  return 'Attachment action failed';
}

function AttachmentIcon({ attachment }: { attachment: DocAttachment }) {
  const kind = getAttachmentPreviewKind(attachment);
  if (kind === 'image') return <FileImage className="size-4 shrink-0 text-primary" />;
  if (kind === 'pdf') return <FileText className="size-4 shrink-0 text-destructive" />;
  if (kind === 'csv') return <FileSpreadsheet className="size-4 shrink-0 text-success" />;
  if (kind === 'text') return <FileCode2 className="size-4 shrink-0 text-info" />;
  return <FileIcon className="size-4 shrink-0 text-muted-foreground" />;
}

function FileRecordLink({
  fileId,
  className,
  children,
}: {
  fileId: string;
  className?: string;
  children: React.ReactNode;
}) {
  const inRouter = useInRouterContext();
  const to = `/doctype/File/${encodeURIComponent(fileId)}`;
  if (inRouter) {
    return (
      <Link to={to} className={className}>
        {children}
      </Link>
    );
  }
  return (
    <a href={to} className={className}>
      {children}
    </a>
  );
}

export const DocumentAttachments: React.FC<DocumentAttachmentsProps> = ({
  doctype,
  name,
  attachments: propAttachments,
  meta,
  docstatus = 0,
  readOnly = false,
  onRefresh,
  className,
}) => {
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [localAttachments, setLocalAttachments] = useState<DocAttachment[]>(
    () => [...(propAttachments ?? [])]
  );
  const [isPrivateUpload, setIsPrivateUpload] = useState<boolean>(
    () => !meta?.make_attachments_public
  );
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [showUrlForm, setShowUrlForm] = useState(false);
  const [webUrl, setWebUrl] = useState('');
  const [webUrlName, setWebUrlName] = useState('');
  const [attachingUrl, setAttachingUrl] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<DocAttachment | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [previewAttachment, setPreviewAttachment] = useState<DocAttachment | null>(null);
  const [previewText, setPreviewText] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Keep local list synchronized when authoritative `docinfo.attachments` updates
  useEffect(() => {
    setLocalAttachments([...(propAttachments ?? [])]);
  }, [propAttachments]);

  useEffect(() => {
    setIsPrivateUpload(!meta?.make_attachments_public);
  }, [meta?.make_attachments_public]);

  const maxAttachments = Number(meta?.max_attachments ?? 0);
  const maxReached = maxAttachments > 0 && localAttachments.length >= maxAttachments;
  const remainingSlots =
    maxAttachments > 0 ? Math.max(0, maxAttachments - localAttachments.length) : null;

  // Match Frappe Desk `attachments.js:can_delete_attachment()`
  const canDelete = useMemo(() => {
    if (readOnly) return false;
    if (meta?.protect_attached_files && docstatus === 1) return false;
    return true;
  }, [readOnly, meta?.protect_attached_files, docstatus]);

  const visibleAttachments = useMemo(() => {
    if (showAll || localAttachments.length <= INITIAL_VISIBLE_COUNT) {
      return localAttachments;
    }
    return localAttachments.slice(0, INITIAL_VISIBLE_COUNT);
  }, [localAttachments, showAll]);

  // Load CSV / plain text preview content when preview modal opens
  useEffect(() => {
    if (!previewAttachment) {
      setPreviewText(null);
      setPreviewError(null);
      setPreviewLoading(false);
      setCopiedUrl(false);
      return;
    }
    const kind = getAttachmentPreviewKind(previewAttachment);
    if (kind !== 'csv' && kind !== 'text') {
      setPreviewText(null);
      setPreviewError(null);
      setPreviewLoading(false);
      return;
    }
    if (
      previewAttachment.file_size &&
      Number(previewAttachment.file_size) > MAX_TEXT_PREVIEW_BYTES
    ) {
      setPreviewError('File is larger than 2 MB — download or open in a new tab to inspect.');
      setPreviewText(null);
      return;
    }

    let cancelled = false;
    const url = resolveAttachmentUrl(previewAttachment);
    setPreviewLoading(true);
    setPreviewError(null);
    fetch(url, { credentials: 'include' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.text();
      })
      .then((text) => {
        if (!cancelled) {
          setPreviewText(text.slice(0, 200_000));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPreviewError('Preview unavailable for this file. Use Open or Download instead.');
        }
      })
      .finally(() => {
        if (!cancelled) setPreviewLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [previewAttachment]);

  const handleUploadFiles = async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0 || readOnly) return;

    if (maxReached) {
      toast({
        title: 'Attachment limit reached',
        description: `Maximum of ${maxAttachments} attachment${maxAttachments === 1 ? '' : 's'} allowed on ${doctype}.`,
        variant: 'destructive',
      });
      return;
    }

    const batch = remainingSlots !== null ? incoming.slice(0, remainingSlots) : incoming;
    if (remainingSlots !== null && incoming.length > remainingSlots) {
      toast({
        title: 'Attachment limit applied',
        description: `Only uploading ${batch.length} of ${incoming.length} files to stay within the limit of ${maxAttachments}.`,
      });
    }

    setUploading(true);
    const client = getFrappeClient();
    const uploadedDocs: DocAttachment[] = [];
    const failedNames: string[] = [];

    for (const file of batch) {
      try {
        const res: UploadedFile = await client.uploadFile({
          file,
          doctype,
          docname: name,
          isPrivate: isPrivateUpload,
          folder: 'Home/Attachments',
        });
        uploadedDocs.push({
          name: res.name,
          file_name: res.file_name || file.name,
          file_url: res.file_url,
          file_size: res.file_size ?? file.size,
          is_private: res.is_private,
          folder: 'Home/Attachments',
        });
      } catch (err) {
        failedNames.push(`${file.name} (${getErrorMessage(err)})`);
      }
    }

    setUploading(false);

    if (uploadedDocs.length > 0) {
      setLocalAttachments((prev) => {
        const existing = new Set(prev.map((a) => a.name));
        return [...uploadedDocs.filter((u) => !existing.has(u.name)), ...prev];
      });
      toast({
        title:
          uploadedDocs.length === 1
            ? 'File attached'
            : `${uploadedDocs.length} files attached`,
        description: uploadedDocs.map((u) => u.file_name || u.name).join(', '),
      });
      await onRefresh?.();
    }

    if (failedNames.length > 0) {
      toast({
        title: 'Upload failed',
        description: failedNames.join('; '),
        variant: 'destructive',
      });
    }
  };

  const handleAttachUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = webUrl.trim();
    if (!trimmed || readOnly) return;

    if (!/^https?:\/\/.+/i.test(trimmed)) {
      toast({
        title: 'Invalid URL',
        description: 'Enter a valid http:// or https:// file link.',
        variant: 'destructive',
      });
      return;
    }

    setAttachingUrl(true);
    try {
      const client = getFrappeClient();
      const uploaded = await client.call<UploadedFile>('upload_file', {
        file_url: trimmed,
        ...(webUrlName.trim() ? { file_name: webUrlName.trim() } : {}),
        doctype,
        docname: name,
        is_private: isPrivateUpload ? 1 : 0,
        folder: 'Home/Attachments',
      });
      if (uploaded?.name) {
        setLocalAttachments((prev) => [
          {
            name: uploaded.name,
            file_name: uploaded.file_name || webUrlName.trim() || trimmed,
            file_url: uploaded.file_url || trimmed,
            file_size: uploaded.file_size,
            is_private: uploaded.is_private,
          },
          ...prev.filter((a) => a.name !== uploaded.name),
        ]);
      }
      setWebUrl('');
      setWebUrlName('');
      setShowUrlForm(false);
      toast({ title: 'Link attached', description: trimmed });
      await onRefresh?.();
    } catch (err) {
      toast({
        title: 'Could not attach link',
        description: getErrorMessage(err),
        variant: 'destructive',
      });
    } finally {
      setAttachingUrl(false);
    }
  };

  const handleTogglePrivacy = async (attachment: DocAttachment) => {
    if (readOnly || !attachment.name) return;
    if (/^https?:\/\//i.test(attachment.file_url || '')) return;

    const nextPrivate = attachment.is_private ? 0 : 1;
    setTogglingId(attachment.name);
    try {
      const client = getFrappeClient();
      const updated = await client.call<Partial<DocAttachment>>('frappe.client.set_value', {
        doctype: 'File',
        name: attachment.name,
        fieldname: 'is_private',
        value: nextPrivate,
      });

      const patch = (item: DocAttachment): DocAttachment =>
        item.name === attachment.name
          ? {
              ...item,
              is_private: nextPrivate as 0 | 1,
              ...(updated?.file_url ? { file_url: updated.file_url } : {}),
            }
          : item;

      setLocalAttachments((prev) => prev.map(patch));
      setPreviewAttachment((prev) => (prev ? patch(prev) : null));
      toast({
        title: nextPrivate ? 'Marked private' : 'Marked public',
        description: `${attachment.file_name || attachment.name} is now ${nextPrivate ? 'private' : 'public'}.`,
      });
      await onRefresh?.();
    } catch (err) {
      toast({
        title: 'Could not change file privacy',
        description: getErrorMessage(err),
        variant: 'destructive',
      });
    } finally {
      setTogglingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    const target = pendingDelete;
    if (!target || !canDelete) return;
    setDeletingId(target.name);
    try {
      const client = getFrappeClient();
      await client.call('frappe.desk.form.utils.remove_attach', {
        fid: target.name,
        dt: doctype,
        dn: name,
      });
      setLocalAttachments((prev) => prev.filter((item) => item.name !== target.name));
      if (previewAttachment?.name === target.name) {
        setPreviewAttachment(null);
      }
      setPendingDelete(null);
      toast({
        title: 'Attachment removed',
        description: target.file_name || target.name,
      });
      await onRefresh?.();
    } catch (err) {
      toast({
        title: 'Could not remove attachment',
        description: getErrorMessage(err),
        variant: 'destructive',
      });
    } finally {
      setDeletingId(null);
    }
  };

  const handleCopyPreviewUrl = async (attachment: DocAttachment) => {
    const resolved = resolveAttachmentUrl(attachment);
    try {
      const absolute = new URL(resolved, window.location.origin).href;
      await navigator.clipboard.writeText(absolute);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      toast({
        title: 'Copy failed',
        description: 'Could not copy link to clipboard.',
        variant: 'destructive',
      });
    }
  };

  const previewKind = previewAttachment ? getAttachmentPreviewKind(previewAttachment) : null;
  const previewUrl = previewAttachment ? resolveAttachmentUrl(previewAttachment) : '';
  const previewCsvRows = useMemo(() => {
    if (previewKind !== 'csv' || !previewText) return [];
    return parseSimpleCsv(previewText).slice(0, 101);
  }, [previewKind, previewText]);

  return (
    <div className={cn('space-y-3', className)}>
      {/* Header & upload controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <Paperclip className="size-3.5 text-muted-foreground" />
          <span>Attachments</span>
          <Badge variant="secondary" className="h-5 px-1.5 text-[10px] font-medium tabular-nums">
            {maxAttachments > 0
              ? `${localAttachments.length} / ${maxAttachments}`
              : localAttachments.length}
          </Badge>
        </div>

        {!readOnly && !maxReached && (
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs"
              onClick={() => setShowUrlForm((v) => !v)}
              aria-expanded={showUrlForm}
            >
              <Link2 className="mr-1 size-3.5" />
              Link
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 px-2.5 text-xs"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
            >
              {uploading ? (
                <Loader2 className="mr-1 size-3.5 animate-spin" />
              ) : (
                <Upload className="mr-1 size-3.5" />
              )}
              Attach File
            </Button>
          </div>
        )}
      </div>

      {/* Hidden multi-file input */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        aria-label="Upload attachment files"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            void handleUploadFiles(e.target.files);
          }
          e.target.value = '';
        }}
      />

      {/* Drag & Drop upload area + Private/Public default switch */}
      {!readOnly && !maxReached && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            setIsDragging(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            if (e.dataTransfer.files?.length) {
              void handleUploadFiles(e.dataTransfer.files);
            }
          }}
          className={cn(
            'rounded-lg border border-dashed p-3 transition-colors',
            isDragging
              ? 'border-primary bg-primary/5'
              : 'border-border bg-muted/20 hover:border-primary/40'
          )}
        >
          <div className="flex flex-col items-center gap-1.5 text-center">
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="text-xs font-medium text-foreground hover:text-primary"
            >
              {uploading ? 'Uploading attachment...' : 'Drop files here or click to browse'}
            </button>
            <div className="flex items-center gap-2 pt-0.5">
              <Switch
                id={`attach-private-${doctype}-${name}`}
                checked={isPrivateUpload}
                onCheckedChange={setIsPrivateUpload}
                aria-label="Upload as private file"
              />
              <Label
                htmlFor={`attach-private-${doctype}-${name}`}
                className="flex cursor-pointer items-center gap-1 text-[11px] font-normal text-muted-foreground"
              >
                {isPrivateUpload ? (
                  <>
                    <Lock className="size-3" /> Private
                  </>
                ) : (
                  <>
                    <Globe className="size-3" /> Public
                  </>
                )}
              </Label>
            </div>
          </div>
        </div>
      )}

      {maxReached && (
        <p className="rounded-md border border-border bg-muted/30 px-2.5 py-1.5 text-[11px] text-muted-foreground">
          Maximum attachment limit ({maxAttachments}) reached.
        </p>
      )}

      {/* Attach Web Link inline form */}
      {showUrlForm && !readOnly && !maxReached && (
        <form
          onSubmit={handleAttachUrl}
          className="space-y-2 rounded-lg border border-border bg-muted/20 p-2.5"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-foreground">Attach from Web URL</span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-5"
              aria-label="Close URL form"
              onClick={() => setShowUrlForm(false)}
            >
              <X className="size-3" />
            </Button>
          </div>
          <Input
            type="url"
            value={webUrl}
            onChange={(e) => setWebUrl(e.target.value)}
            placeholder="https://example.com/document.pdf"
            className="h-8 bg-background text-xs"
            required
          />
          <Input
            type="text"
            value={webUrlName}
            onChange={(e) => setWebUrlName(e.target.value)}
            placeholder="Display name (optional)"
            className="h-8 bg-background text-xs"
          />
          <div className="flex justify-end gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs"
              onClick={() => setShowUrlForm(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              className="h-7 px-2.5 text-xs"
              disabled={attachingUrl || !webUrl.trim()}
            >
              {attachingUrl && <Loader2 className="mr-1 size-3 animate-spin" />}
              Attach Link
            </Button>
          </div>
        </form>
      )}

      {/* Attachment list */}
      {visibleAttachments.length === 0 ? (
        <p className="py-3 text-center text-xs text-muted-foreground">No attachments uploaded</p>
      ) : (
        <div className="space-y-1.5">
          {visibleAttachments.map((file, idx) => {
            const url = resolveAttachmentUrl(file);
            const isPrivate = Boolean(file.is_private);
            const isExternalLink = /^https?:\/\//i.test(file.file_url || '');
            const sizeLabel = formatAttachmentSize(file.file_size);
            const label = file.file_name || file.file_url || 'Attachment';

            return (
              <div
                key={file.name || `${label}-${idx}`}
                className="group flex flex-col gap-1.5 rounded-lg border border-border bg-card p-2.5 text-xs transition-colors hover:bg-muted/40"
              >
                <button
                  type="button"
                  onClick={() => setPreviewAttachment(file)}
                  className="flex min-w-0 w-full items-center gap-2 text-left"
                  title={`Preview ${label}`}
                >
                  <AttachmentIcon attachment={file} />
                  <span className="min-w-0 flex-1 truncate font-medium text-foreground group-hover:text-primary">
                    {label}
                  </span>
                </button>

                <div className="flex items-center justify-between gap-2 pl-6">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-[10px] text-muted-foreground">
                    {sizeLabel && <span>{sizeLabel}</span>}
                    <span>{isPrivate ? 'Private' : 'Public'}</span>
                    {file.attached_to_field && (
                      <span className="truncate">· {file.attached_to_field}</span>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-0.5">
                    {!readOnly && !isExternalLink && file.name && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-6 text-muted-foreground hover:text-foreground"
                        disabled={togglingId === file.name}
                        aria-label={isPrivate ? `Make ${label} public` : `Make ${label} private`}
                        title={
                          isPrivate
                            ? 'Private — click to make public'
                            : 'Public — click to make private'
                        }
                        onClick={() => void handleTogglePrivacy(file)}
                      >
                        {togglingId === file.name ? (
                          <Loader2 className="size-3 animate-spin" />
                        ) : isPrivate ? (
                          <Lock className="size-3" />
                        ) : (
                          <Globe className="size-3" />
                        )}
                      </Button>
                    )}

                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-6 text-muted-foreground hover:text-foreground"
                      aria-label={`Preview ${label}`}
                      title="Preview"
                      onClick={() => setPreviewAttachment(file)}
                    >
                      <Eye className="size-3" />
                    </Button>

                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-6 text-muted-foreground hover:text-foreground"
                      asChild
                    >
                      <a
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        download={isExternalLink ? undefined : file.file_name || undefined}
                        aria-label={`Download ${label}`}
                        title="Open / Download"
                      >
                        <Download className="size-3" />
                      </a>
                    </Button>

                    {canDelete && file.name && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-6 text-muted-foreground hover:text-destructive"
                        disabled={deletingId === file.name}
                        aria-label={`Remove ${label}`}
                        title="Remove attachment"
                        onClick={() => setPendingDelete(file)}
                      >
                        {deletingId === file.name ? (
                          <Loader2 className="size-3 animate-spin" />
                        ) : (
                          <Trash2 className="size-3" />
                        )}
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          {localAttachments.length > INITIAL_VISIBLE_COUNT && !showAll && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 w-full text-xs text-muted-foreground"
              onClick={() => setShowAll(true)}
            >
              Show all {localAttachments.length} attachments
            </Button>
          )}
        </div>
      )}

      {/* Delete confirmation dialog */}
      <AlertDialog
        open={Boolean(pendingDelete)}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove attachment?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes{' '}
              <span className="font-medium text-foreground">
                {pendingDelete?.file_name || pendingDelete?.name}
              </span>{' '}
              from {doctype} {name}.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleConfirmDelete()}>
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Inline Attachment Preview Dialog */}
      <Dialog
        open={Boolean(previewAttachment)}
        onOpenChange={(open) => {
          if (!open) setPreviewAttachment(null);
        }}
      >
        <DialogContent className="flex max-h-[88vh] max-w-3xl flex-col gap-3">
          {previewAttachment && (
            <>
              <DialogHeader className="space-y-1 pr-8">
                <DialogTitle className="flex items-center gap-2 text-base">
                  <AttachmentIcon attachment={previewAttachment} />
                  <span className="truncate">
                    {previewAttachment.file_name || previewAttachment.file_url || 'Attachment'}
                  </span>
                </DialogTitle>
                <DialogDescription asChild>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <Badge variant="secondary" className="text-[11px]">
                      {previewAttachment.is_private ? 'Private' : 'Public'}
                    </Badge>
                    {formatAttachmentSize(previewAttachment.file_size) && (
                      <span>{formatAttachmentSize(previewAttachment.file_size)}</span>
                    )}
                    {previewAttachment.name && (
                      <FileRecordLink
                        fileId={previewAttachment.name}
                        className="inline-flex items-center gap-1 text-primary hover:underline"
                      >
                        File record
                        <ExternalLink className="size-3" />
                      </FileRecordLink>
                    )}
                  </div>
                </DialogDescription>
              </DialogHeader>

              {/* Preview toolbar */}
              <div className="flex flex-wrap items-center gap-2 border-y border-border py-2">
                <Button type="button" variant="outline" size="sm" className="h-8 text-xs" asChild>
                  <a href={previewUrl} target="_blank" rel="noreferrer">
                    <ExternalLink className="mr-1.5 size-3.5" />
                    Open in New Tab
                  </a>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 text-xs"
                  onClick={() => void handleCopyPreviewUrl(previewAttachment)}
                >
                  {copiedUrl ? (
                    <Check className="mr-1.5 size-3.5 text-success" />
                  ) : (
                    <Copy className="mr-1.5 size-3.5" />
                  )}
                  {copiedUrl ? 'Copied' : 'Copy Link'}
                </Button>
                {!readOnly &&
                  !/^https?:\/\//i.test(previewAttachment.file_url || '') &&
                  previewAttachment.name && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs"
                      disabled={togglingId === previewAttachment.name}
                      onClick={() => void handleTogglePrivacy(previewAttachment)}
                    >
                      {previewAttachment.is_private ? (
                        <>
                          <Globe className="mr-1.5 size-3.5" />
                          Make Public
                        </>
                      ) : (
                        <>
                          <Lock className="mr-1.5 size-3.5" />
                          Make Private
                        </>
                      )}
                    </Button>
                  )}
                {canDelete && previewAttachment.name && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="ml-auto h-8 text-xs text-destructive hover:text-destructive"
                    onClick={() => setPendingDelete(previewAttachment)}
                  >
                    <Trash2 className="mr-1.5 size-3.5" />
                    Remove
                  </Button>
                )}
              </div>

              {/* Preview body */}
              <div className="min-h-[240px] flex-1 overflow-auto rounded-md border border-border bg-muted/20 p-2">
                {previewKind === 'image' && (
                  <div className="flex min-h-[280px] items-center justify-center">
                    <img
                      src={previewUrl}
                      alt={previewAttachment.file_name || 'Attachment preview'}
                      className="max-h-[60vh] max-w-full rounded object-contain"
                    />
                  </div>
                )}

                {previewKind === 'pdf' && (
                  <iframe
                    src={previewUrl}
                    title={previewAttachment.file_name || 'PDF preview'}
                    className="h-[60vh] w-full rounded border-0 bg-background"
                  />
                )}

                {(previewKind === 'csv' || previewKind === 'text') && (
                  <>
                    {previewLoading ? (
                      <div className="flex h-48 items-center justify-center text-xs text-muted-foreground">
                        <Loader2 className="mr-2 size-4 animate-spin" />
                        Loading preview...
                      </div>
                    ) : previewError ? (
                      <div className="flex h-48 flex-col items-center justify-center gap-2 text-center text-xs text-muted-foreground">
                        <p>{previewError}</p>
                        <Button size="sm" variant="outline" asChild>
                          <a href={previewUrl} target="_blank" rel="noreferrer">
                            Open File
                          </a>
                        </Button>
                      </div>
                    ) : previewKind === 'csv' && previewCsvRows.length > 0 ? (
                      <div className="overflow-auto">
                        <table className="w-full border-collapse text-xs">
                          <thead>
                            <tr className="border-b border-border bg-muted/50">
                              {previewCsvRows[0].map((cell, idx) => (
                                <th
                                  key={idx}
                                  className="whitespace-nowrap px-2.5 py-1.5 text-left font-medium text-foreground"
                                >
                                  {cell}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {previewCsvRows.slice(1).map((row, rIdx) => (
                              <tr key={rIdx} className="border-b border-border/60">
                                {row.map((cell, cIdx) => (
                                  <td
                                    key={cIdx}
                                    className="max-w-xs truncate px-2.5 py-1.5 text-muted-foreground"
                                  >
                                    {cell}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <pre className="whitespace-pre-wrap break-words p-2 font-mono text-xs text-foreground">
                        {previewText || '(Empty file)'}
                      </pre>
                    )}
                  </>
                )}

                {previewKind === 'unsupported' && (
                  <div className="flex h-52 flex-col items-center justify-center gap-3 text-center">
                    <FileIcon className="size-10 text-muted-foreground/60" />
                    <div>
                      <p className="text-sm font-medium text-foreground">
                        Preview not available for this file type
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Open or download the file directly to view its contents.
                      </p>
                    </div>
                    <Button size="sm" asChild>
                      <a href={previewUrl} target="_blank" rel="noreferrer">
                        <Download className="mr-1.5 size-3.5" />
                        Open / Download File
                      </a>
                    </Button>
                  </div>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default DocumentAttachments;
