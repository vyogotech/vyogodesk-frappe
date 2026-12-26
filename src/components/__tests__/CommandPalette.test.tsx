// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { CommandPalette } from '../CommandPalette';
import { CommandProvider, useCommand } from '../../contexts/CommandContext';

const { mockCall } = vi.hoisted(() => ({
  mockCall: vi.fn(),
}));

vi.mock('../../lib/api/client', () => ({
  getFrappeClient: () => ({
    call: (method: string, args?: unknown) => mockCall(method, args).then((r: { message?: unknown }) => r?.message ?? r),
    callRaw: mockCall,
  }),
}));

vi.mock('../../hooks/useWorkspaces', () => ({
  useWorkspaces: () => ({
    workspaces: [{ name: 'Shift & Attendance', label: 'Shift & Attendance' }],
  }),
}));

const OpenOnMount: React.FC = () => {
  const { setOpen } = useCommand();
  React.useEffect(() => {
    setOpen(true);
  }, [setOpen]);
  return null;
};

describe('CommandPalette v16 global search & CommandDialog props', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    if (!HTMLElement.prototype.scrollIntoView) {
      HTMLElement.prototype.scrollIntoView = () => {};
    }
    mockCall.mockImplementation(async (method: string) => {
      if (method === 'frappe.utils.global_search.search') {
        return {
          message: [
            {
              doctype: 'Supplier',
              name: 'Apex Hardware India',
              title: 'Apex Hardware India',
            },
          ],
        };
      }
      return { message: [] };
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('calls frappe.utils.global_search.search without emitting React onOpenChange DOM warnings', async () => {
    const user = userEvent.setup();
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    render(
      <MemoryRouter>
        <CommandProvider>
          <OpenOnMount />
          <CommandPalette />
        </CommandProvider>
      </MemoryRouter>
    );

    const input = await screen.findByPlaceholderText('Search anything...');
    await user.type(input, 'Apex');

    await waitFor(() => {
      expect(mockCall).toHaveBeenCalledWith('frappe.utils.global_search.search', {
        text: 'Apex',
        start: 0,
        limit: 15,
      });
    });

    expect(await screen.findByText('Apex Hardware India')).toBeInTheDocument();
    expect(mockCall).not.toHaveBeenCalledWith('frappe.search.search', expect.anything());

    const reactWarnings = errorSpy.mock.calls.filter((args) =>
      args.some((a) => typeof a === 'string' && a.includes('onOpenChange'))
    );
    expect(reactWarnings).toEqual([]);
    errorSpy.mockRestore();
  });
});
