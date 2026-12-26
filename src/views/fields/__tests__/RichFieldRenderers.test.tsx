import { describe, it, expect, vi, beforeAll } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { DocField } from '../../../core/types';
import {
  LazyCodeEditorField,
  LazyMarkdownEditorField,
  LazyRichTextEditorField,
} from '../rich/LazyRichFields';

describe('Lazy rich field renderers (#29)', () => {
  beforeAll(() => {
    if (!Range.prototype.getClientRects) {
      Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} } as DOMRectList);
    }
    if (!Range.prototype.getBoundingClientRect) {
      Range.prototype.getBoundingClientRect = () => new DOMRect();
    }
  });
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

  it('does not clobber active typing in RichTextEditorField when a stale value prop echoes while focused', async () => {
    const field: DocField = {
      fieldname: 'description',
      label: 'Description',
      fieldtype: 'Text Editor',
    };

    const { rerender } = render(
      <LazyRichTextEditorField field={field} value="<p>Start</p>" onChange={vi.fn()} />
    );

    const textbox = await screen.findByRole('textbox', { name: /enter description/i });
    textbox.focus();
    fireEvent.focus(textbox);
    expect(document.activeElement).toBe(textbox);
    // Simulate typing ahead while focused (before parent prop catches up)
    const p = textbox.querySelector('p')!;
    p.textContent = 'Start typing more';

    // Async echo from parent while focused must NOT overwrite active content
    rerender(
      <LazyRichTextEditorField field={field} value="<p>Start t</p>" onChange={vi.fn()} />
    );
    expect(textbox.textContent).toContain('Start typing more');
  });

  it('syncs RichTextEditorField to an external value update when not focused', async () => {
    const field: DocField = {
      fieldname: 'description',
      label: 'Description',
      fieldtype: 'Text Editor',
    };

    const { rerender } = render(
      <LazyRichTextEditorField field={field} value="<p>Initial</p>" onChange={vi.fn()} />
    );

    const textbox = await screen.findByRole('textbox', { name: /enter description/i });
    expect(textbox.textContent).toContain('Initial');
    expect(document.activeElement).not.toBe(textbox);

    rerender(
      <LazyRichTextEditorField field={field} value="<p>Reloaded from server</p>" onChange={vi.fn()} />
    );
    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: /enter description/i }).textContent).toContain(
        'Reloaded from server'
      );
    });
  });

  it('does not clobber active typing in CodeEditorField when a stale value prop echoes while focused', async () => {
    const field: DocField = {
      fieldname: 'script',
      label: 'Script',
      fieldtype: 'Code',
      options: 'JavaScript',
    };

    const { rerender, container } = render(
      <LazyCodeEditorField field={field} value="const a = 1;" onChange={vi.fn()} />
    );

    await waitFor(() => {
      expect(container.querySelector('.cm-editor')).toBeInTheDocument();
    });
    const content = container.querySelector('.cm-content') as HTMLElement;
    content.focus();
    fireEvent.focus(content);
    content.textContent = 'const a = 123;';

    rerender(
      <LazyCodeEditorField field={field} value="const a = 12;" onChange={vi.fn()} />
    );
    expect(content.textContent).toContain('123');
  });

  it('prevents toolbar buttons from stealing focus in RichTextEditorField', async () => {
    const field: DocField = {
      fieldname: 'description',
      label: 'Description',
      fieldtype: 'Text Editor',
    };

    render(<LazyRichTextEditorField field={field} value="<p>Hello</p>" onChange={vi.fn()} />);

    const textbox = await screen.findByRole('textbox', { name: /enter description/i });
    textbox.focus();
    const boldBtn = screen.getByRole('button', { name: 'Bold' });
    const bulletBtn = screen.getByRole('button', { name: 'Bullet list' });

    const boldMouseDown = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    boldBtn.dispatchEvent(boldMouseDown);
    expect(boldMouseDown.defaultPrevented).toBe(true);

    const bulletMouseDown = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    bulletBtn.dispatchEvent(bulletMouseDown);
    expect(bulletMouseDown.defaultPrevented).toBe(true);
  });
});
