import React, { useState } from 'react';
import type { FieldRendererProps } from '../../../core/types';
import { Button } from '../../../components/ui/button';
import { cn } from '../../../lib/utils';
import { CodeEditorField } from './CodeEditorField';

/** Safe Markdown preview renderer producing React elements only (never dangerouslySetInnerHTML). */
function renderInlineMarkdown(text: string, keyPrefix: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(<strong key={`${keyPrefix}-b-${idx++}`}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith('*') && token.endsWith('*')) {
      parts.push(<em key={`${keyPrefix}-i-${idx++}`}>{token.slice(1, -1)}</em>);
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={`${keyPrefix}-c-${idx++}`}
          className="rounded bg-muted px-1 py-0.5 font-mono text-xs"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

function renderSafeMarkdown(source: string): React.ReactNode[] {
  const lines = source.split('\n');
  const nodes: React.ReactNode[] = [];
  let listItems: string[] = [];
  let codeLines: string[] | null = null;

  const flushList = (key: string) => {
    if (listItems.length === 0) return;
    nodes.push(
      <ul key={key} className="list-disc space-y-1 pl-5 text-sm">
        {listItems.map((item, i) => (
          <li key={`${key}-${i}`}>{renderInlineMarkdown(item, `${key}-${i}`)}</li>
        ))}
      </ul>
    );
    listItems = [];
  };

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    if (line.trim().startsWith('```')) {
      flushList(`ul-${idx}`);
      if (codeLines !== null) {
        nodes.push(
          <pre key={`pre-${idx}`} className="overflow-x-auto rounded bg-muted p-2 font-mono text-xs">
            <code>{codeLines.join('\n')}</code>
          </pre>
        );
        codeLines = null;
      } else {
        codeLines = [];
      }
      continue;
    }
    if (codeLines !== null) {
      codeLines.push(line);
      continue;
    }
    if (/^[-*]\s+/.test(line.trim())) {
      listItems.push(line.trim().replace(/^[-*]\s+/, ''));
      continue;
    }
    flushList(`ul-${idx}`);
    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      const content = renderInlineMarkdown(heading[2], `h-${idx}`);
      if (level === 1) nodes.push(<h1 key={`h-${idx}`} className="text-lg font-semibold">{content}</h1>);
      else if (level === 2) nodes.push(<h2 key={`h-${idx}`} className="text-base font-semibold">{content}</h2>);
      else nodes.push(<h3 key={`h-${idx}`} className="text-sm font-semibold">{content}</h3>);
      continue;
    }
    if (line.trim()) {
      nodes.push(<p key={`p-${idx}`} className="text-sm">{renderInlineMarkdown(line, `p-${idx}`)}</p>);
    }
  }

  flushList('ul-end');
  if (codeLines !== null) {
    nodes.push(
      <pre key="pre-end" className="overflow-x-auto rounded bg-muted p-2 font-mono text-xs">
        <code>{codeLines.join('\n')}</code>
      </pre>
    );
  }
  return nodes;
}

export const MarkdownEditorField: React.FC<FieldRendererProps<string>> = (props) => {
  const [tab, setTab] = useState<'edit' | 'preview'>('edit');
  const markdownText = typeof props.value === 'string' ? props.value : '';

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1">
        <Button
          type="button"
          size="sm"
          variant={tab === 'edit' ? 'secondary' : 'ghost'}
          className="h-7 px-2.5 text-xs"
          onClick={() => setTab('edit')}
        >
          Edit
        </Button>
        <Button
          type="button"
          size="sm"
          variant={tab === 'preview' ? 'secondary' : 'ghost'}
          className="h-7 px-2.5 text-xs"
          onClick={() => setTab('preview')}
        >
          Preview
        </Button>
      </div>
      {tab === 'edit' ? (
        <CodeEditorField {...props} field={{ ...props.field, options: 'Markdown' }} />
      ) : (
        <div
          className={cn(
            'min-h-[120px] space-y-2 rounded-md border border-input bg-background px-3 py-2 text-foreground',
            props.error && 'border-destructive'
          )}
        >
          {markdownText.trim() ? (
            renderSafeMarkdown(markdownText)
          ) : (
            <p className="text-xs text-muted-foreground">Nothing to preview</p>
          )}
        </div>
      )}
    </div>
  );
};

export default MarkdownEditorField;
