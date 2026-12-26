import React, { useEffect, useRef } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import { Bold, Code, Italic, List, ListOrdered, Redo2, Undo2 } from 'lucide-react';
import type { FieldRendererProps } from '../../../core/types';
import { Button } from '../../../components/ui/button';
import { cn } from '../../../lib/utils';

export const RichTextEditorField: React.FC<FieldRendererProps<string>> = ({
  field,
  value,
  onChange,
  disabled,
  error,
}) => {
  const readOnly = Boolean(disabled || field.read_only);
  const placeholder = `Enter ${field.label?.toLowerCase() || field.fieldname}`;
  const htmlValue = typeof value === 'string' ? value : value == null ? '' : String(value);
  const lastEmittedRef = useRef<string | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const editor = useEditor({
    extensions: [
      StarterKit,
      Placeholder.configure({ placeholder }),
    ],
    content: htmlValue,
    editable: !readOnly,
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': placeholder,
        class:
          'min-h-[120px] px-3 py-2 text-sm text-foreground focus:outline-none [&_p]:my-1 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-xs',
      },
    },
    onUpdate: ({ editor: activeEditor }) => {
      const nextHtml = activeEditor.getHTML();
      lastEmittedRef.current = nextHtml;
      onChangeRef.current(nextHtml);
    },
  });

  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    editor.setEditable(!readOnly);
  }, [editor, readOnly]);

  useEffect(() => {
    if (!editor || editor.isDestroyed || !editor.schema) return;
    // Skip echoing our own updates or clobbering cursor position mid-keystroke while focused.
    const isFocused = editor.view?.hasFocus() || document.activeElement === editor.view?.dom;
    if (htmlValue === lastEmittedRef.current || isFocused) return;
    if (editor.getHTML() !== htmlValue) {
      lastEmittedRef.current = null;
      editor.commands.setContent(htmlValue || '', { emitUpdate: false });
    }
  }, [editor, htmlValue]);

  const toolBtn = (
    label: string,
    active: boolean,
    onClick: () => void,
    icon: React.ReactNode
  ) => (
    <Button
      type="button"
      variant={active ? 'secondary' : 'ghost'}
      size="icon"
      aria-label={label}
      aria-pressed={active}
      disabled={readOnly || !editor}
      onMouseDown={(e) => {
        // Keep focus inside ProseMirror so rapid typing after clicking a toolbar button is never lost.
        e.preventDefault();
      }}
      onClick={onClick}
      className="size-7"
    >
      {icon}
    </Button>
  );

  return (
    <div
      className={cn(
        'overflow-hidden rounded-md border border-input bg-background focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2',
        readOnly && 'opacity-70',
        error && 'border-destructive'
      )}
    >
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-0.5 border-b border-border bg-muted/40 px-1.5 py-1">
          {toolBtn(
            'Bold',
            Boolean(editor?.isActive('bold')),
            () => editor?.chain().focus().toggleBold().run(),
            <Bold className="size-3.5" />
          )}
          {toolBtn(
            'Italic',
            Boolean(editor?.isActive('italic')),
            () => editor?.chain().focus().toggleItalic().run(),
            <Italic className="size-3.5" />
          )}
          {toolBtn(
            'Bullet list',
            Boolean(editor?.isActive('bulletList')),
            () => editor?.chain().focus().toggleBulletList().run(),
            <List className="size-3.5" />
          )}
          {toolBtn(
            'Ordered list',
            Boolean(editor?.isActive('orderedList')),
            () => editor?.chain().focus().toggleOrderedList().run(),
            <ListOrdered className="size-3.5" />
          )}
          {toolBtn(
            'Inline code',
            Boolean(editor?.isActive('code')),
            () => editor?.chain().focus().toggleCode().run(),
            <Code className="size-3.5" />
          )}
          <div className="ml-auto flex items-center gap-0.5">
            {toolBtn(
              'Undo',
              false,
              () => editor?.chain().focus().undo().run(),
              <Undo2 className="size-3.5" />
            )}
            {toolBtn(
              'Redo',
              false,
              () => editor?.chain().focus().redo().run(),
              <Redo2 className="size-3.5" />
            )}
          </div>
        </div>
      )}
      <EditorContent editor={editor} />
    </div>
  );
};

export default RichTextEditorField;
