// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { StatusBadge } from '../StatusBadge';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { TableCell } from '../ui/table';
import { cn } from '../../lib/utils';

afterEach(cleanup);

describe('StatusBadge', () => {
  it('defaults to the neutral tone', () => {
    render(<StatusBadge>Draft</StatusBadge>);
    const badge = screen.getByText('Draft');
    expect(badge.tagName).toBe('SPAN');
    expect(badge).toHaveClass('rounded-full', 'border', 'text-muted-foreground', 'bg-background');
  });

  it.each([
    ['success', 'text-success', 'bg-success/10'],
    ['warning', 'text-warning', 'bg-warning/10'],
    ['info', 'text-info', 'bg-info/10'],
    ['danger', 'text-destructive', 'bg-destructive/10'],
  ] as const)('renders tone=%s with token classes', (tone, text, tint) => {
    render(<StatusBadge tone={tone}>Label</StatusBadge>);
    expect(screen.getByText('Label')).toHaveClass(text, tint);
  });

  it('renders a Frappe indicator colour, taking precedence over tone', () => {
    render(
      <StatusBadge tone="danger" indicator="Light Blue">
        Open
      </StatusBadge>
    );
    const badge = screen.getByText('Open');
    expect(badge).toHaveClass('text-indicator-cyan', 'bg-indicator-cyan/10', 'border-indicator-cyan/30');
    expect(badge).not.toHaveClass('text-destructive');
  });

  it('merges caller className and forwards HTML props', () => {
    render(
      <StatusBadge indicator="green" className="px-2 text-[11px]" title="Paid">
        Paid
      </StatusBadge>
    );
    const badge = screen.getByTitle('Paid');
    expect(badge).toHaveClass('px-2', 'text-[11px]', 'text-indicator-green');
    expect(badge).not.toHaveClass('px-2.5');
  });
});

describe('density-aware primitives', () => {
  it('sizes Button/Input from --control-height and TableCell from --table-cell-py', () => {
    render(
      <>
        <Button>Save</Button>
        <Button size="sm">Small</Button>
        <Button size="icon" aria-label="icon" />
        <Input placeholder="name" />
        <table>
          <tbody>
            <tr>
              <TableCell>cell</TableCell>
            </tr>
          </tbody>
        </table>
      </>
    );
    expect(screen.getByText('Save')).toHaveClass('h-control');
    expect(screen.getByText('Small')).toHaveClass('h-[calc(var(--control-height)_-_0.25rem)]');
    expect(screen.getByLabelText('icon')).toHaveClass('h-control', 'w-[var(--control-height)]');
    expect(screen.getByPlaceholderText('name')).toHaveClass('h-control');
    expect(screen.getByText('cell')).toHaveClass('py-cell', 'px-4');
  });

  it('lets a caller height override the density token (tailwind-merge knows the tokens)', () => {
    expect(cn('h-control px-4', 'h-8')).toBe('px-4 h-8');
    expect(cn('px-4 py-cell', 'py-1')).toBe('px-4 py-1');
    expect(cn('gap-section', 'gap-2')).toBe('gap-2');
    render(<Button className="h-6">Tiny</Button>);
    const tiny = screen.getByText('Tiny');
    expect(tiny).toHaveClass('h-6');
    expect(tiny).not.toHaveClass('h-control');
  });
});
