import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { DocField } from '../../../core/types';
import {
  LazyCodeEditorField,
  LazyMarkdownEditorField,
  LazyRichTextEditorField,
} from '../rich/LazyRichFields';

describe('Lazy rich field renderers (#29)', () => {
  it('renders lazy CodeMirror JSON editor with valid/invalid status and Format JSON action', async () => {
    const onChange = vi.fn();
    const field: DocField = { fieldname: 'payload', label: 'Payload', fieldtype: 'JSON' };

    const { rerender, container } = render(
      <LazyCodeEditorField field={field} value='{"a":1}' onChange={onChange} />
    );

    await waitFor(() => {
      expect(container.querySelector('.cm-editor')).toBeInTheDocument();
    });
    expect(screen.getByRole('status')).toHaveTextContent('Valid JSON');

    fireEvent.click(screen.getByRole('button', { name: /format json/i }));
    expect(onChange).toHaveBeenCalledWith('{\n  "a": 1\n}');

    rerender(<LazyCodeEditorField field={field} value="{bad" onChange={onChange} />);
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Invalid JSON/i);
    });
  });

  it('respects disabled and read_only on CodeEditorField', async () => {
    const field: DocField = {
      fieldname: 'script',
      label: 'Script',
      fieldtype: 'Code',
      options: 'Python',
      read_only: true,
    };

    const { container } = render(
      <LazyCodeEditorField field={field} value="print('hi')" onChange={vi.fn()} />
    );

    await waitFor(() => {
      expect(container.querySelector('.cm-editor')).toBeInTheDocument();
    });
    expect(container.querySelector('.cm-content')).toHaveAttribute('contenteditable', 'false');
  });

  it('renders lazy MarkdownEditorField with Edit/Preview toggle and escapes HTML/script tags safely', async () => {
    const field: DocField = {
      fieldname: 'notes',
      label: 'Notes',
      fieldtype: 'Markdown Editor',
    };
    const malicious = '# Hello\n\n<script>alert(1)</script>\n\n- **Bold** item';

    const { container } = render(
      <LazyMarkdownEditorField field={field} value={malicious} onChange={vi.fn()} />
    );

    await waitFor(() => {
      expect(container.querySelector('.cm-editor')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /preview/i }));
    expect(screen.getByRole('heading', { name: 'Hello' })).toBeInTheDocument();
    expect(container.querySelector('script')).not.toBeInTheDocument();
    expect(screen.getByText(/<script>alert\(1\)<\/script>/)).toBeInTheDocument();
  });

  it('renders lazy RichTextEditorField with accessible textbox and respects disabled mode', async () => {
    const field: DocField = {
      fieldname: 'description',
      label: 'Description',
      fieldtype: 'Text Editor',
    };

    const { rerender } = render(
      <LazyRichTextEditorField field={field} value="<p>Initial note</p>" onChange={vi.fn()} />
    );

    const textbox = await screen.findByRole('textbox', { name: /enter description/i });
    expect(textbox).toBeInTheDocument();
    expect(textbox).toHaveAttribute('contenteditable', 'true');
    expect(textbox.textContent).toContain('Initial note');

    rerender(
      <LazyRichTextEditorField
        field={field}
        value="<p>Locked note</p>"
        onChange={vi.fn()}
        disabled
      />
    );
    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: /enter description/i })).toHaveAttribute(
        'contenteditable',
        'false'
      );
    });
  });
});
