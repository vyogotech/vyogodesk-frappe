// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import SmartForm from '../SmartForm';
import { registerDefaultFieldRenderers } from '@/views/fields/FieldRenderers';

const { mockGetMeta, mockGetDoc, mockDeleteDoc } = vi.hoisted(() => ({
  mockGetMeta: vi.fn(),
  mockGetDoc: vi.fn(),
  mockDeleteDoc: vi.fn(),
}));

vi.mock('@/lib/api/client', () => ({
  getFrappeClient: () => ({
    getMeta: mockGetMeta,
    getDoc: mockGetDoc,
    saveDoc: vi.fn(),
    deleteDoc: mockDeleteDoc,
    call: vi.fn().mockResolvedValue({}),
  }),
}));

vi.mock('@/lib/frappe', () => ({
  getFrappeApp: () => ({
    call: vi.fn().mockResolvedValue({ message: [] }),
    getDocList: vi.fn().mockResolvedValue([]),
  }),
}));

vi.mock('@/lib/scripts', () => ({
  loadAndRunClientScripts: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { full_name: 'Administrator', email: 'admin@example.com' },
    isAuthenticated: true,
    isLoading: false,
    logout: vi.fn(),
  }),
}));

describe('SmartForm Desk-style header toolbar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    registerDefaultFieldRenderers();
    mockGetMeta.mockResolvedValue({
      meta: {
        name: 'Warehouse',
        module: 'Stock',
        is_submittable: false,
        fields: [
          { fieldname: 'warehouse_name', fieldtype: 'Data', label: 'Warehouse Name' },
        ],
      },
      childMetas: {},
    });
    mockGetDoc.mockResolvedValue({
      doc: {
        name: 'Finished Goods - ACME',
        doctype: 'Warehouse',
        docstatus: 0,
        warehouse_name: 'Finished Goods',
      },
      docinfo: {
        attachments: [],
        comments: [],
        assignments: [],
        tags: '',
      },
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('organizes sheet-mode actions into compact icon buttons, More actions menu, primary Update, and Close icon', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    render(
      <MemoryRouter>
        <SmartForm doctype="Warehouse" name="Finished Goods - ACME" onClose={onClose} />
      </MemoryRouter>
    );

    expect(await screen.findByText('Finished Goods - ACME')).toBeInTheDocument();

    // Compact icon utilities & close
    expect(screen.getByRole('button', { name: 'Attachments' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Print' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'More actions' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Back to List' })).toBeNull();

    // Secondary actions live inside the Desk-style overflow menu, not on the main bar
    expect(screen.queryByRole('button', { name: 'Open Full View' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'More actions' }));
    expect(await screen.findByRole('menuitem', { name: 'Open Full View' })).toBeInTheDocument();
    const deleteItem = screen.getByRole('menuitem', { name: 'Delete' });
    await user.click(deleteItem);

    // Clicking Delete opens the confirmation dialog cleanly outside the menu
    expect(await screen.findByText('Delete Warehouse Finished Goods - ACME?')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('renders Back to List on the left in full-page mode and hides sheet-only controls', async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter>
        <SmartForm doctype="Warehouse" name="Finished Goods - ACME" />
      </MemoryRouter>
    );

    expect(await screen.findByText('Edit Warehouse')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back to List' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'More actions' }));
    expect(screen.queryByRole('menuitem', { name: 'Open Full View' })).toBeNull();
    expect(await screen.findByRole('menuitem', { name: 'Delete' })).toBeInTheDocument();
  });
});
