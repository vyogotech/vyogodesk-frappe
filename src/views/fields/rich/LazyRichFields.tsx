import React, { Suspense } from 'react';
import type { FieldRendererProps } from '../../../core/types';
import { Textarea } from '../../../components/ui/textarea';

const CodeEditorImpl = React.lazy(() => import('./CodeEditorField'));
const RichTextEditorImpl = React.lazy(() => import('./RichTextEditorField'));
const MarkdownEditorImpl = React.lazy(() => import('./MarkdownEditorField'));

const LoadingTextareaFallback: React.FC<FieldRendererProps<string>> = ({
  field,
  value,
  onChange,
  disabled,
}) => (
  <Textarea
    placeholder={`Enter ${field.label?.toLowerCase() || field.fieldname}`}
    value={typeof value === 'string' ? value : ''}
    onChange={(e) => onChange(e.target.value)}
    disabled={disabled || field.read_only}
    className="min-h-[120px] text-xs"
  />
);

/** Lazy-loaded CodeMirror 6 editor for `Code` and `JSON` fields. */
export const LazyCodeEditorField: React.FC<FieldRendererProps<string>> = (props) => (
  <Suspense fallback={<LoadingTextareaFallback {...props} />}>
    <CodeEditorImpl {...props} />
  </Suspense>
);

/** Lazy-loaded TipTap v3 rich text editor for `Text Editor` and `HTML Editor` fields. */
export const LazyRichTextEditorField: React.FC<FieldRendererProps<string>> = (props) => (
  <Suspense fallback={<LoadingTextareaFallback {...props} />}>
    <RichTextEditorImpl {...props} />
  </Suspense>
);

/** Lazy-loaded CodeMirror Markdown editor with safe React preview. */
export const LazyMarkdownEditorField: React.FC<FieldRendererProps<string>> = (props) => (
  <Suspense fallback={<LoadingTextareaFallback {...props} />}>
    <MarkdownEditorImpl {...props} />
  </Suspense>
);
