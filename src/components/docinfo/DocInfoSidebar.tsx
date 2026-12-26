import React, { useState } from 'react';
import type { DocInfo, DocTypeMeta } from '../../core/types';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Textarea } from '../ui/textarea';
import { Badge } from '../ui/badge';
import { MessageSquare, Paperclip, UserPlus, Tag, Send, X } from 'lucide-react';
import { getFrappeClient } from '../../lib/api/client';
import { formatDate } from '../../lib/format/formatDate';
import { useAuth } from '../../contexts/AuthContext';
import { useFormAttachmentsComponent } from '../../hooks/useRegistry';
import { ExtensionErrorBoundary } from '../../core/registry/ExtensionErrorBoundary';
import { DocumentAttachments } from './DocumentAttachments';

export type DocInfoSidebarTab = 'comments' | 'attachments' | 'details';

export interface DocInfoSidebarProps {
  doctype: string;
  name: string;
  docinfo?: DocInfo | null;
  /** Optional DocType metadata for attachment limits, privacy defaults, and protection rules. */
  meta?: Pick<
    DocTypeMeta,
    'max_attachments' | 'make_attachments_public' | 'protect_attached_files'
  > | null;
  docstatus?: 0 | 1 | 2;
  readOnly?: boolean;
  /** Initial tab when uncontrolled (defaults to `'comments'`). */
  defaultTab?: DocInfoSidebarTab;
  /** Controlled active tab. */
  activeTab?: DocInfoSidebarTab;
  onTabChange?: (tab: DocInfoSidebarTab) => void;
  onRefresh?: () => void | Promise<void>;
  className?: string;
}

function useSafeAuthUser() {
  try {
    return useAuth().user;
  } catch {
    return null;
  }
}

export const DocInfoSidebar: React.FC<DocInfoSidebarProps> = ({
  doctype,
  name,
  docinfo,
  meta,
  docstatus = 0,
  readOnly = false,
  defaultTab = 'comments',
  activeTab,
  onTabChange,
  onRefresh,
  className,
}) => {
  const user = useSafeAuthUser();
  const registeredAttachments = useFormAttachmentsComponent(doctype);
  const AttachmentsComponent = registeredAttachments?.component ?? DocumentAttachments;
  const attachmentsExtensionName = registeredAttachments?.extensionName ?? 'attachments';
  const [newComment, setNewComment] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [newTag, setNewTag] = useState('');
  const [internalTab, setInternalTab] = useState<DocInfoSidebarTab>(defaultTab);

  const currentTab = activeTab ?? internalTab;
  const handleTabChange = (next: string) => {
    const typed = next as DocInfoSidebarTab;
    setInternalTab(typed);
    onTabChange?.(typed);
  };

  const tagsList = (docinfo?.tags || '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newComment.trim()) return;

    setIsSubmitting(true);
    try {
      const frappe = getFrappeClient();
      const userEmail = user?.email || user?.name || '';
      const userName = user?.full_name || userEmail;
      await frappe.call('frappe.desk.form.utils.add_comment', {
        reference_doctype: doctype,
        reference_name: name,
        content: newComment,
        comment_email: userEmail,
        comment_by: userName,
      });
      setNewComment('');
      if (onRefresh) await onRefresh();
    } catch (err) {
      console.error('Failed to add comment:', err);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAddTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTag.trim()) return;

    try {
      const frappe = getFrappeClient();
      await frappe.call('frappe.desk.doctype.tag.tag.add_tag', {
        dt: doctype,
        dn: name,
        tag: newTag.trim(),
      });
      setNewTag('');
      if (onRefresh) await onRefresh();
    } catch (err) {
      console.error('Failed to add tag:', err);
    }
  };

  const handleRemoveTag = async (tag: string) => {
    try {
      const frappe = getFrappeClient();
      await frappe.call('frappe.desk.doctype.tag.tag.remove_tag', {
        dt: doctype,
        dn: name,
        tag,
      });
      if (onRefresh) await onRefresh();
    } catch (err) {
      console.error('Failed to remove tag:', err);
    }
  };

  return (
    <Card className={className || 'w-full h-full border border-border rounded-lg shadow-sm'}>
      <CardHeader className="p-4 border-b bg-muted/40">
        <CardTitle className="text-sm font-semibold flex items-center gap-2 text-foreground">
          <span className="flex size-5 shrink-0 items-center justify-center rounded bg-primary/10 text-primary">
            <Paperclip className="size-3" />
          </span>
          <span>Activity &amp; Attachments</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        <Tabs value={currentTab} onValueChange={handleTabChange} className="w-full">
          <TabsList className="grid w-full grid-cols-3 h-auto rounded-none border-b bg-muted/20 p-0">
            <TabsTrigger
              value="attachments"
              className="rounded-none border-b-2 border-transparent py-2.5 px-1 text-xs text-muted-foreground focus-visible:ring-inset focus-visible:ring-offset-0 data-[state=active]:border-primary data-[state=active]:bg-background data-[state=active]:text-primary data-[state=active]:shadow-none"
            >
              <Paperclip className="h-3.5 w-3.5 mr-1 shrink-0" />
              <span className="truncate">Files ({docinfo?.attachments?.length || 0})</span>
            </TabsTrigger>
            <TabsTrigger
              value="comments"
              className="rounded-none border-b-2 border-transparent py-2.5 px-1 text-xs text-muted-foreground focus-visible:ring-inset focus-visible:ring-offset-0 data-[state=active]:border-primary data-[state=active]:bg-background data-[state=active]:text-primary data-[state=active]:shadow-none"
            >
              <MessageSquare className="h-3.5 w-3.5 mr-1 shrink-0" />
              <span className="truncate">Comments ({docinfo?.comments?.length || 0})</span>
            </TabsTrigger>
            <TabsTrigger
              value="details"
              className="rounded-none border-b-2 border-transparent py-2.5 px-1 text-xs text-muted-foreground focus-visible:ring-inset focus-visible:ring-offset-0 data-[state=active]:border-primary data-[state=active]:bg-background data-[state=active]:text-primary data-[state=active]:shadow-none"
            >
              <Tag className="h-3.5 w-3.5 mr-1 shrink-0" />
              <span className="truncate">Tags</span>
            </TabsTrigger>
          </TabsList>

          <TabsContent value="attachments" className="p-4 m-0">
            <ExtensionErrorBoundary extensionName={attachmentsExtensionName}>
              <AttachmentsComponent
                doctype={doctype}
                name={name}
                attachments={docinfo?.attachments}
                meta={meta}
                docstatus={docstatus}
                readOnly={readOnly}
                onRefresh={onRefresh}
              />
            </ExtensionErrorBoundary>
          </TabsContent>

          <TabsContent value="comments" className="p-4 space-y-4 m-0">
            <form onSubmit={handleAddComment} className="space-y-2">
              <Textarea
                placeholder="Add a comment..."
                value={newComment}
                onChange={(e) => setNewComment(e.target.value)}
                className="min-h-[70px] text-xs"
              />
              <Button
                type="submit"
                size="sm"
                disabled={isSubmitting || !newComment.trim()}
                className="w-full"
              >
                <Send className="h-3.5 w-3.5 mr-1" />
                Comment
              </Button>
            </form>

            <div className="space-y-3 mt-4">
              {(docinfo?.comments || []).map((comment: Record<string, unknown>, idx: number) => (
                <div
                  key={String(comment.name || idx)}
                  className="p-3 border border-border/70 bg-muted/35 rounded-lg text-xs space-y-1"
                >
                  <div className="flex justify-between font-semibold text-foreground">
                    <span className="text-primary">{String(comment.comment_email || 'User')}</span>
                    <span className="text-[10px] font-normal text-muted-foreground">
                      {comment.creation ? formatDate(comment.creation) : ''}
                    </span>
                  </div>
                  <p className="text-muted-foreground whitespace-pre-wrap">
                    {String(comment.content || '')}
                  </p>
                </div>
              ))}
              {!docinfo?.comments?.length && (
                <p className="text-xs text-muted-foreground text-center py-4">No comments yet</p>
              )}
            </div>
          </TabsContent>

          <TabsContent value="details" className="p-4 space-y-6 m-0">
            {/* Tags section */}
            <div className="space-y-2">
              <label className="text-xs font-semibold flex items-center gap-1.5 text-foreground">
                <Tag className="h-3.5 w-3.5 text-primary" /> Tags
              </label>
              <div className="flex flex-wrap gap-1.5">
                {tagsList.map((tag) => (
                  <Badge
                    key={tag}
                    variant="secondary"
                    className="gap-1 border border-primary/20 bg-primary/10 pr-1 text-xs text-primary"
                  >
                    <span>{tag}</span>
                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() => void handleRemoveTag(tag)}
                        aria-label={`Remove tag ${tag}`}
                        className="rounded-full p-0.5 hover:bg-primary/20"
                      >
                        <X className="size-2.5" />
                      </button>
                    )}
                  </Badge>
                ))}
                {!tagsList.length && (
                  <span className="text-xs text-muted-foreground">No tags</span>
                )}
              </div>
              {!readOnly && (
                <form onSubmit={handleAddTag} className="flex gap-2 pt-1">
                  <Input
                    placeholder="Add tag..."
                    value={newTag}
                    onChange={(e) => setNewTag(e.target.value)}
                    className="h-8 text-xs"
                  />
                  <Button type="submit" size="sm" variant="outline" className="h-8">
                    Add
                  </Button>
                </form>
              )}
            </div>

            {/* Assignments section */}
            <div className="space-y-2">
              <label className="text-xs font-semibold flex items-center gap-1.5 text-foreground">
                <UserPlus className="h-3.5 w-3.5 text-primary" /> Assigned To
              </label>
              <div className="space-y-1.5">
                {(docinfo?.assignments || []).map((assignee: string, idx: number) => (
                  <div
                    key={idx}
                    className="flex items-center gap-2 rounded-md border border-border/70 bg-muted/35 px-2.5 py-1.5 text-xs text-foreground"
                  >
                    <span className="size-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
                    <span className="truncate">{assignee}</span>
                  </div>
                ))}
                {!docinfo?.assignments?.length && (
                  <p className="text-xs text-muted-foreground">No users assigned</p>
                )}
              </div>
            </div>
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
};
