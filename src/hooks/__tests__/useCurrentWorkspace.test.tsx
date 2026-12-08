// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { matchesNavRoute, useCurrentWorkspace } from '../useCurrentWorkspace';
import { useUIStore } from '../../store/uiStore';
import type { Workspace } from '../useWorkspaces';

function makeWorkspace(name: string, sidebarTree: Workspace['sidebarTree']): Workspace {
  return {
    name,
    label: name,
    shortcuts: [],
    widgets: [],
    links: [],
    cards: [],
    quickLists: [],
    sidebarTree,
  };
}

const WORKSPACES: Workspace[] = [
  makeWorkspace('Home', [
    { kind: 'link', label: 'Company', route: '/doctype/Company', linkType: 'DocType', indented: false },
  ]),
  makeWorkspace('Stock', [
    { kind: 'link', label: 'Item', route: '/doctype/Item', linkType: 'DocType', indented: false },
    { kind: 'link', label: 'Warehouse', route: '/doctype/Warehouse', linkType: 'DocType', indented: false },
  ]),
  makeWorkspace('Accounting', [
    {
      kind: 'section',
      label: 'Billing',
      collapsible: true,
      keepClosed: false,
      items: [
        {
          kind: 'link',
          label: 'Sales Invoice',
          route: '/doctype/Sales Invoice',
          linkType: 'DocType',
          indented: true,
        },
      ],
    },
  ]),
];

vi.mock('../useWorkspaces', () => ({
  useWorkspaces: () => ({
    workspaces: WORKSPACES,
    isLoading: false,
    error: null,
  }),
}));

function WorkspaceProbe() {
  const { workspace } = useCurrentWorkspace();
  return (
    <div>
      <div data-testid="active-workspace">{workspace?.name ?? 'none'}</div>
      <nav>
        <Link to="/workspace/Stock">Go Stock</Link>
        <Link to="/workspace/Accounting">Go Accounting</Link>
        <Link to="/workspace/Home">Go Home</Link>
        <Link to="/doctype/Item">Open Item</Link>
        <Link to="/doctype/Sales%20Invoice/SINV-001">Open SINV-001</Link>
      </nav>
    </div>
  );
}

describe('matchesNavRoute', () => {
  it('matches exact routes, percent-encoded spaces, and child record paths without prefix false positives', () => {
    expect(matchesNavRoute('/doctype/Item', '/doctype/Item')).toBe(true);
    expect(matchesNavRoute('/doctype/Item/ITEM-001', '/doctype/Item')).toBe(true);
    expect(matchesNavRoute('/doctype/Sales%20Invoice', '/doctype/Sales Invoice')).toBe(true);
    expect(matchesNavRoute('/doctype/Sales%20Invoice/SINV-001', '/doctype/Sales Invoice')).toBe(true);
    expect(matchesNavRoute('/doctype/Item%20Group', '/doctype/Item')).toBe(false);
    expect(matchesNavRoute('/doctype/Item', 'https://example.com')).toBe(false);
    expect(matchesNavRoute('/doctype/Item', null)).toBe(false);
  });
});

describe('useCurrentWorkspace persistence across sidebar navigation', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    useUIStore.getState().setCurrentWorkspace(null);
  });

  it('retains the selected workspace when clicking a sidebar DocType item instead of reverting to Home', async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter initialEntries={['/workspace/Stock']}>
        <WorkspaceProbe />
        <Routes>
          <Route path="*" element={<div />} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByTestId('active-workspace')).toHaveTextContent('Stock');

    // Navigate to a DocType list item inside Stock
    await user.click(screen.getByRole('link', { name: 'Open Item' }));

    await waitFor(() => {
      expect(screen.getByTestId('active-workspace')).toHaveTextContent('Stock');
    });

    // Switch to Accounting, then open a Sales Invoice document
    await user.click(screen.getByRole('link', { name: 'Go Accounting' }));
    expect(screen.getByTestId('active-workspace')).toHaveTextContent('Accounting');

    await user.click(screen.getByRole('link', { name: 'Open SINV-001' }));
    await waitFor(() => {
      expect(screen.getByTestId('active-workspace')).toHaveTextContent('Accounting');
    });

    // Explicit navigation back to Home updates the active workspace
    await user.click(screen.getByRole('link', { name: 'Go Home' }));
    expect(screen.getByTestId('active-workspace')).toHaveTextContent('Home');
  });

  it('infers the owning workspace on direct deep-link when no workspace was previously selected', () => {
    render(
      <MemoryRouter initialEntries={['/doctype/Sales%20Invoice/SINV-001']}>
        <WorkspaceProbe />
      </MemoryRouter>
    );

    expect(screen.getByTestId('active-workspace')).toHaveTextContent('Accounting');
  });
});
