// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import SystemConsoleView, { parseSqlConsoleOutput } from '../SystemConsoleView';

const mockCall = vi.fn();
const mockGetList = vi.fn();

vi.mock('../../../lib/api/client', () => ({
  getFrappeClient: () => ({
    call: mockCall,
    getList: mockGetList,
  }),
}));

describe('SystemConsoleView', () => {
  beforeEach(() => {
    mockCall.mockReset();
    mockGetList.mockReset();
    window.localStorage.clear();
    mockGetList.mockResolvedValue({
      rows: [
        {
          name: 'LOG-001',
          type: 'SQL',
          script: 'SELECT name FROM `tabCompany` LIMIT 5',
          committed: 0,
          creation: '2026-12-09 10:00:00',
        },
      ],
      keys: ['name', 'script', 'type', 'committed', 'creation', 'owner'],
      totalCount: 1,
      hasMore: false,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('parses SQL JSON row arrays and tracebacks accurately', () => {
    const parsed = parseSqlConsoleOutput(
      JSON.stringify([
        { name: 'Company A', currency: 'INR' },
        { name: 'Company B', currency: 'USD', extra: null },
      ]),
    );
    expect(parsed.isTraceback).toBe(false);
    expect(parsed.columns).toEqual(['name', 'currency', 'extra']);
    expect(parsed.rows).toHaveLength(2);

    const tb = parseSqlConsoleOutput('Traceback (most recent call last):\n  SyntaxError: bad sql');
    expect(tb.isTraceback).toBe(true);
    expect(tb.rows).toEqual([]);
  });

  it('executes Python code via execute_code with serialized doc payload and renders output', async () => {
    mockCall.mockResolvedValueOnce({
      doctype: 'System Console',
      name: 'System Console',
      type: 'Python',
      console: 'print("hello world")',
      output: 'hello world',
      commit: 0,
    });

    render(
      <MemoryRouter>
        <SystemConsoleView />
      </MemoryRouter>,
    );

    const editor = screen.getByLabelText('Console code editor') as HTMLTextAreaElement;
    fireEvent.change(editor, { target: { value: 'print("hello world")' } });
    fireEvent.click(screen.getByRole('button', { name: /Execute/i }));

    await waitFor(() => {
      expect(mockCall).toHaveBeenCalledWith(
        'frappe.desk.doctype.system_console.system_console.execute_code',
        expect.objectContaining({
          doc: expect.any(String),
        }),
      );
    });

    const sentPayload = JSON.parse(
      (mockCall.mock.calls[0]?.[1] as { doc: string }).doc,
    ) as Record<string, unknown>;
    expect(sentPayload).toMatchObject({
      doctype: 'System Console',
      name: 'System Console',
      type: 'Python',
      console: 'print("hello world")',
      commit: 0,
    });

    expect(await screen.findByText('hello world')).toBeTruthy();
  });

  it('switches to SQL mode, executes query, and renders structured table with row count and JSON view', async () => {
    mockCall.mockResolvedValueOnce({
      type: 'SQL',
      output: JSON.stringify([
        { name: 'vyogo tech', default_currency: 'INR' },
        { name: 'Vyog', default_currency: 'AUD' },
      ]),
    });

    render(
      <MemoryRouter>
        <SystemConsoleView />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'SQL' }));
    const editor = screen.getByLabelText('Console code editor') as HTMLTextAreaElement;
    fireEvent.change(editor, {
      target: { value: 'SELECT name, default_currency FROM `tabCompany`' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Execute/i }));

    expect(await screen.findByText('2 rows')).toBeTruthy();
    expect(await screen.findByText('vyogo tech')).toBeTruthy();
    expect(screen.getByText('Vyog')).toBeTruthy();

    // Switch to raw JSON view
    fireEvent.click(screen.getByRole('button', { name: 'JSON' }));
    expect(await screen.findByText(/"default_currency": "AUD"/)).toBeTruthy();
  });

  it('loads database processlist when Show Processlist switch is toggled on', async () => {
    mockCall.mockResolvedValueOnce([
      {
        Id: 42,
        Time: 0,
        State: 'executing',
        Info: 'SHOW FULL PROCESSLIST',
        Progress: 0,
      },
    ]);

    render(
      <MemoryRouter>
        <SystemConsoleView />
      </MemoryRouter>,
    );

    const toggle = screen.getByRole('switch', { name: /Show Processlist/i });
    fireEvent.click(toggle);

    await waitFor(() => {
      expect(mockCall).toHaveBeenCalledWith(
        'frappe.desk.doctype.system_console.system_console.show_processlist',
      );
    });
    expect(await screen.findByText('SHOW FULL PROCESSLIST')).toBeTruthy();
    expect(screen.getByText('42')).toBeTruthy();
  });

  it('loads recent Console Log entries and restores script + mode into editor on click', async () => {
    render(
      <MemoryRouter>
        <SystemConsoleView />
      </MemoryRouter>,
    );

    const recentBtn = await screen.findByText('SELECT name FROM `tabCompany` LIMIT 5');
    fireEvent.click(recentBtn);

    const editor = screen.getByLabelText('Console code editor') as HTMLTextAreaElement;
    expect(editor.value).toBe('SELECT name FROM `tabCompany` LIMIT 5');
    expect(screen.getByText('Read-only transaction')).toBeTruthy();
  });

  it('consumes localStorage system_console_code/type handoff on mount', () => {
    window.localStorage.setItem('system_console_type', 'SQL');
    window.localStorage.setItem('system_console_code', 'SELECT 1 AS ok');

    render(
      <MemoryRouter>
        <SystemConsoleView />
      </MemoryRouter>,
    );

    const editor = screen.getByLabelText('Console code editor') as HTMLTextAreaElement;
    expect(editor.value).toBe('SELECT 1 AS ok');
    expect(window.localStorage.getItem('system_console_code')).toBeNull();
    expect(window.localStorage.getItem('system_console_type')).toBeNull();
  });
});
