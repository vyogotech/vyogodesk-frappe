import React, { useEffect, useMemo, useRef } from 'react';
import { EditorState, Compartment, type Extension } from '@codemirror/state';
import { EditorView, keymap, lineNumbers } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { json } from '@codemirror/lang-json';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { html } from '@codemirror/lang-html';
import { markdown } from '@codemirror/lang-markdown';
import { sql } from '@codemirror/lang-sql';
import { css } from '@codemirror/lang-css';
import type { FieldRendererProps } from '../../../core/types';
import { Button } from '../../../components/ui/button';
import { cn } from '../../../lib/utils';

const themeExtension = EditorView.theme({
  '&': {
    backgroundColor: 'hsl(var(--background))',
    color: 'hsl(var(--foreground))',
    fontSize: '0.75rem',
    borderRadius: 'calc(var(--radius) - 2px)',
  },
  '.cm-content': {
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
    padding: '0.5rem 0',
    minHeight: '112px',
  },
  '.cm-gutters': {
    backgroundColor: 'hsl(var(--muted))',
    color: 'hsl(var(--muted-foreground))',
    borderRight: '1px solid hsl(var(--border))',
  },
  '.cm-activeLine': {
    backgroundColor: 'hsl(var(--muted) / 0.45)',
  },
  '.cm-cursor': {
    borderLeftColor: 'hsl(var(--foreground))',
  },
  '&.cm-focused': {
    outline: 'none',
  },
});

function resolveLanguageExtension(fieldtype: string, options?: string): Extension | null {
  const hint = (fieldtype === 'JSON' ? 'json' : options || '').trim().toLowerCase();
  if (hint === 'json') return json();
  if (hint === 'python' || hint === 'py') return python();
  if (hint === 'javascript' || hint === 'js' || hint === 'typescript' || hint === 'ts') {
    return javascript({ typescript: hint === 'typescript' || hint === 'ts' });
  }
  if (hint === 'html' || hint === 'jinja' || hint === 'xml') return html();
  if (hint === 'css' || hint === 'scss') return css();
  if (hint === 'sql') return sql();
  if (hint === 'markdown' || hint === 'md' || fieldtype === 'Markdown Editor') return markdown();
  return null;
}

export const CodeEditorField: React.FC<FieldRendererProps<string>> = ({
  field,
  value,
  onChange,
  disabled,
  error,
}) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const lastEmittedRef = useRef<string | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const editableCompartment = useRef(new Compartment());
  const readOnly = Boolean(disabled || field.read_only);
  const isJsonField =
    field.fieldtype === 'JSON' ||
    (typeof field.options === 'string' && field.options.trim().toUpperCase() === 'JSON');
  const stringValue = typeof value === 'string' ? value : value == null ? '' : String(value);

  const jsonStatus = useMemo<{ valid: boolean; error?: string } | null>(() => {
    if (!isJsonField || !stringValue.trim()) return null;
    try {
      JSON.parse(stringValue);
      return { valid: true };
    } catch (err) {
      return {
        valid: false,
        error: err instanceof Error ? err.message : 'Invalid JSON',
      };
    }
  }, [isJsonField, stringValue]);

  useEffect(() => {
    if (!hostRef.current) return;
    const langExt = resolveLanguageExtension(field.fieldtype, field.options);
    const extensions: Extension[] = [
      lineNumbers(),
      history(),
      keymap.of([...defaultKeymap, ...historyKeymap]),
      syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
      themeExtension,
      EditorView.lineWrapping,
      editableCompartment.current.of([
        EditorView.editable.of(!readOnly),
        EditorState.readOnly.of(readOnly),
      ]),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) {
          const nextDoc = update.state.doc.toString();
          lastEmittedRef.current = nextDoc;
          onChangeRef.current(nextDoc);
        }
      }),
    ];
    if (langExt) extensions.push(langExt);

    const view = new EditorView({
      state: EditorState.create({ doc: stringValue, extensions }),
      parent: hostRef.current,
    });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // Recreate only when language mode changes; value/readOnly sync in separate effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [field.fieldtype, field.options]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: editableCompartment.current.reconfigure([
        EditorView.editable.of(!readOnly),
        EditorState.readOnly.of(readOnly),
      ]),
    });
  }, [readOnly]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    // Skip echoing our own updates or clobbering cursor position mid-keystroke while focused.
    if (stringValue === lastEmittedRef.current || view.hasFocus) return;
    const current = view.state.doc.toString();
    if (current !== stringValue) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: stringValue },
      });
    }
  }, [stringValue]);

  const handleFormatJson = () => {
    if (!isJsonField || !stringValue.trim()) return;
    try {
      const formatted = JSON.stringify(JSON.parse(stringValue), null, 2);
      lastEmittedRef.current = null;
      onChange(formatted);
    } catch {
      // Keep invalid text intact so the alert guides correction.
    }
  };

  return (
    <div className="space-y-1.5">
      {isJsonField && !readOnly && (
        <div className="flex justify-end">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={handleFormatJson}
            disabled={!jsonStatus?.valid}
          >
            Format JSON
          </Button>
        </div>
      )}
      <div
        ref={hostRef}
        className={cn(
          'overflow-hidden rounded-md border border-input bg-background focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2',
          readOnly && 'opacity-70',
          (error || (jsonStatus && !jsonStatus.valid)) && 'border-destructive'
        )}
      />
      {jsonStatus && (
        <p
          role={jsonStatus.valid ? 'status' : 'alert'}
          className={cn('text-xs', jsonStatus.valid ? 'text-success' : 'text-destructive')}
        >
          {jsonStatus.valid ? 'Valid JSON' : `Invalid JSON: ${jsonStatus.error}`}
        </p>
      )}
    </div>
  );
};

export default CodeEditorField;
