// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { SingleDocType } from '../SingleDocType';
import { SmartForm } from '../../forms';
import { SmartList } from '../../lists';
import { registerDefaultFieldRenderers } from '../../fields/FieldRenderers';

// Import JSON fixtures matching real Frappe responses
import singleMetaFixture from '../../../test/fixtures/frappe/singledoctype-meta.json';
import singleDocFixture from '../../../test/fixtures/frappe/singledoctype-doc.json';
import singleSavedocsFixture from '../../../test/fixtures/frappe/singledoctype-savedocs-response.json';

import type { Document } from '../../../core/types';

const mockGetMeta = vi.fn();
const mockGetDoc = vi.fn();
const mockSaveDoc = vi.fn();
const mockCall = vi.fn();
const mockGetDocList = vi.fn();

vi.mock('../../../lib/api/client', () => ({
  getFrappeClient: () => ({
    getMeta: mockGetMeta,
    getDoc: mockGetDoc,
    saveDoc: mockSaveDoc,
    call: mockCall,
    getDocList: mockGetDocList,
  }),
}));

vi.mock('../../../lib/frappe', () => ({
  getFrappeApp: () => ({
    getDocList: mockGetDocList,
    call: mockCall,
  }),
}));

vi.mock('../../../lib/scripts', () => ({
  loadAndRunClientScripts: vi.fn().mockResolvedValue(undefined),
  loadAndRunListClientScripts: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { full_name: 'Administrator', email: 'admin@example.com' },
    logout: vi.fn(),
  }),
}));

describe('SingleDocType Renderer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    registerDefaultFieldRenderers();

    mockGetMeta.mockResolvedValue({
      meta: singleMetaFixture.docs[0],
      childMetas: {},
    });

    mockGetDoc.mockResolvedValue({
      doc: { ...singleDocFixture.docs[0] },
      docinfo: singleDocFixture.docinfo,
    });

    mockSaveDoc.mockImplementation(async (doc: Document) => ({
      doc: {
        ...singleSavedocsFixture.docs[0],
        ...doc,
      },
      _server_messages: singleSavedocsFixture._server_messages,
    }));

    mockCall.mockResolvedValue({ message: [] });
    mockGetDocList.mockResolvedValue([]);
  });

  it('renders Single DocType with metadata, badges, tabs, and existing field values', async () => {
    render(
      <MemoryRouter initialEntries={['/doctype/System Settings']}>
        <SingleDocType doctype="System Settings" />
      </MemoryRouter>
    );

    // Header & Badges
    expect(await screen.findByRole('heading', { name: 'System Settings' })).toBeInTheDocument();
    expect(screen.getByText('Single DocType')).toBeInTheDocument();
    expect(screen.getByText('Core')).toBeInTheDocument();

    // Tabs declared in meta fixture
    expect(screen.getByRole('tab', { name: 'General' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Security' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Backups' })).toBeInTheDocument();

    // Field value populated from getdoc fixture
    const systemNameInput = screen.getByDisplayValue('Frappe ERP Demo');
    expect(systemNameInput).toBeInTheDocument();

    // Ensure multi-doc specific buttons/badges are NOT rendered
    expect(screen.queryByRole('button', { name: /delete/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /amend/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /cancel document/i })).toBeNull();
    expect(screen.queryByText(/draft/i)).toBeNull();
    expect(screen.queryByText(/submitted/i)).toBeNull();
  });

  it('navigates between tabs and displays fields in each tab', async () => {
    render(
      <MemoryRouter initialEntries={['/doctype/System Settings']}>
        <SingleDocType doctype="System Settings" />
      </MemoryRouter>
    );

    await screen.findByRole('heading', { name: 'System Settings' });

    // Switch to Security tab
    const securityTab = screen.getByRole('tab', { name: 'Security' });
    fireEvent.pointerDown(securityTab);
    fireEvent.click(securityTab);

    // Check for fields in Security tab
    await waitFor(() => {
      expect(screen.getByText('Session Settings')).toBeInTheDocument();
    });
    expect(screen.getByDisplayValue('24')).toBeInTheDocument();

    // Switch to Backups tab
    const backupsTab = screen.getByRole('tab', { name: 'Backups' });
    fireEvent.pointerDown(backupsTab);
    fireEvent.click(backupsTab);

    // Check for fields in Backups tab
    await waitFor(() => {
      expect(screen.getByText('Backup Limits')).toBeInTheDocument();
    });
    expect(screen.getByDisplayValue('10')).toBeInTheDocument();
  });

  it('tracks dirty state on input and saves successfully via FrappeClient.saveDoc', async () => {
    render(
      <MemoryRouter initialEntries={['/doctype/System Settings']}>
        <SingleDocType doctype="System Settings" />
      </MemoryRouter>
    );

    const input = await screen.findByDisplayValue('Frappe ERP Demo');

    // Initially clean
    expect(screen.queryByText(/unsaved changes/i)).toBeNull();

    // Modify input
    fireEvent.change(input, { target: { value: 'My Production ERP' } });

    // Unsaved changes indicator appears
    await waitFor(() => {
      expect(screen.getByText(/unsaved changes/i)).toBeInTheDocument();
    });

    // Click Save Changes in header
    const saveButton = screen.getByRole('button', { name: /save changes/i });
    fireEvent.click(saveButton);

    await waitFor(() => {
      expect(mockSaveDoc).toHaveBeenCalledTimes(1);
    });

    const calledDoc = mockSaveDoc.mock.calls[0][0];
    expect(calledDoc.doctype).toBe('System Settings');
    expect(calledDoc.name).toBe('System Settings');
    expect(calledDoc.system_name).toBe('My Production ERP');
    expect(calledDoc.__islocal).toBeUndefined();
  });

  it('supports discarding unsaved changes and reloading original document', async () => {
    render(
      <MemoryRouter initialEntries={['/doctype/System Settings']}>
        <SingleDocType doctype="System Settings" />
      </MemoryRouter>
    );

    const input = await screen.findByDisplayValue('Frappe ERP Demo');
    fireEvent.change(input, { target: { value: 'Temporary Change' } });

    expect(screen.getByDisplayValue('Temporary Change')).toBeInTheDocument();

    // Click Discard button
    const discardButton = screen.getByRole('button', { name: /discard/i });
    fireEvent.click(discardButton);

    await waitFor(() => {
      expect(mockGetDoc).toHaveBeenCalledWith('System Settings', 'System Settings');
    });
  });

  it('triggers save on Cmd+S / Ctrl+S keyboard shortcut', async () => {
    render(
      <MemoryRouter initialEntries={['/doctype/System Settings']}>
        <SingleDocType doctype="System Settings" />
      </MemoryRouter>
    );

    const input = await screen.findByDisplayValue('Frappe ERP Demo');
    fireEvent.change(input, { target: { value: 'Shortcut Saved ERP' } });

    // Trigger Cmd+S
    fireEvent.keyDown(window, { key: 's', metaKey: true });

    await waitFor(() => {
      expect(mockSaveDoc).toHaveBeenCalledTimes(1);
    });
    expect(mockSaveDoc.mock.calls[0][0].system_name).toBe('Shortcut Saved ERP');
  });

  it('validates mandatory fields and blocks save when required field is empty', async () => {
    render(
      <MemoryRouter initialEntries={['/doctype/System Settings']}>
        <SingleDocType doctype="System Settings" />
      </MemoryRouter>
    );

    const input = await screen.findByDisplayValue('Frappe ERP Demo');
    // Clear required system_name field
    fireEvent.change(input, { target: { value: '' } });

    const saveButton = screen.getByRole('button', { name: /save changes/i });
    fireEvent.click(saveButton);

    // SaveDoc should not have been called due to validation failure
    expect(mockSaveDoc).not.toHaveBeenCalled();
    await waitFor(() => {
      const errorElements = screen.getAllByText(/system name is required/i);
      expect(errorElements.length).toBeGreaterThanOrEqual(1);
    });
  });

  it('renders loading skeleton when fetching document', () => {
    mockGetMeta.mockReturnValue(new Promise(() => {})); // Never resolves

    const { container } = render(
      <MemoryRouter initialEntries={['/doctype/System Settings']}>
        <SingleDocType doctype="System Settings" />
      </MemoryRouter>
    );

    expect(container.querySelector('.animate-pulse')).toBeInTheDocument();
  });

  it('renders error state when fetch fails with retry option', async () => {
    mockGetMeta.mockRejectedValue(new Error('Network connection failed'));

    render(
      <MemoryRouter initialEntries={['/doctype/System Settings']}>
        <SingleDocType doctype="System Settings" />
      </MemoryRouter>
    );

    expect(await screen.findByText('Failed to load System Settings')).toBeInTheDocument();
    expect(screen.getByText('Network connection failed')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();
  });

  it('integrates seamlessly with SmartForm when doctype is single', async () => {
    render(
      <MemoryRouter initialEntries={['/doctype/System Settings/System Settings']}>
        <Routes>
          <Route path="/doctype/:doctype/:name" element={<SmartForm />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByRole('heading', { name: 'System Settings' })).toBeInTheDocument();
    expect(screen.getByText('Single DocType')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Frappe ERP Demo')).toBeInTheDocument();
  });

  it('integrates seamlessly with SmartList and renders SingleDocType directly', async () => {
    render(
      <MemoryRouter initialEntries={['/doctype/System Settings']}>
        <Routes>
          <Route path="/doctype/:doctype" element={<SmartList />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Single DocType')).toBeInTheDocument();
    }, { timeout: 4000 });
    expect(screen.getByRole('heading', { name: 'System Settings' })).toBeInTheDocument();
    expect(screen.getByDisplayValue('Frappe ERP Demo')).toBeInTheDocument();
  });
});
