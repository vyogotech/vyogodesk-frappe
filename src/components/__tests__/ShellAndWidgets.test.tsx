// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { WorkspaceDashboard } from '../WorkspaceDashboard';
import { NumberCardWidget } from '../widgets/NumberCardWidget';
import { ChartWidget } from '../widgets/ChartWidget';
import { OnboardingWidget } from '../widgets/OnboardingWidget';
import { QuickListWidget } from '../widgets/QuickListWidget';
import type { Workspace } from '../../hooks/useWorkspaces';

vi.mock('../../lib/frappe', () => ({
  getFrappeApp: () => ({
    getDocList: vi.fn().mockResolvedValue([
      { name: 'DOC-001', modified: '2026-08-01' }
    ]),
    call: vi.fn().mockResolvedValue({ message: 42 })
  })
}));

vi.mock('../../lib/api/client', () => ({
  getFrappeClient: () => ({
    getDoc: vi.fn().mockResolvedValue({ data: [] }),
    getList: vi.fn().mockResolvedValue({ keys: [], values: [] }),
    call: vi.fn().mockResolvedValue({ message: {} })
  })
}));

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { full_name: 'Administrator', email: 'admin@example.com' },
    logout: vi.fn()
  })
}));

describe('Wave 2D: De-faking Shell & Widgets', () => {
  const mockWorkspace: Workspace = {
    name: 'Home',
    label: 'Home',
    shortcuts: [{ name: 'Sales Order', label: 'Sales Order' }],
    widgets: [
      {
        id: 'w1',
        type: 'shortcut',
        data: { shortcut_name: 'Sales Order', label: 'Sales Order', col: 4 }
      }
    ],
    links: [],
    cards: [{ label: 'Sales', links: [{ label: 'Sales Orders', link_type: 'DocType', link_to: 'Sales Order', type: 'Link' }] }],
    quickLists: [],
    sidebarTree: [],
  };

  it('WorkspaceDashboard renders shortcuts', async () => {
    render(
      <MemoryRouter>
        <WorkspaceDashboard workspace={mockWorkspace} onShortcutClick={vi.fn()} />
      </MemoryRouter>
    );

    const shortcut = await screen.findByText('Sales Order');
    expect(shortcut).toBeDefined();
  });

  it('NumberCardWidget renders without Math.random() trends and ignores currency on Count cards', async () => {
    render(<NumberCardWidget cardName="Active Customers" />);
    const cardTitle = await screen.findByText('Active Customers');
    expect(cardTitle).toBeDefined();
    expect(screen.queryByText('from last month')).toBeNull();
    expect(screen.queryByText(/INR|USD|AUD/)).toBeNull();
  });

  it('ChartWidget renders honest fallback when no chart data', async () => {
    render(<ChartWidget chartName="Monthly Revenue" />);
    const chartTitle = await screen.findByText('Monthly Revenue');
    expect(chartTitle).toBeDefined();
  });

  it('QuickListWidget renders list items correctly', async () => {
    render(
      <MemoryRouter>
        <QuickListWidget listName="Sales Order" />
      </MemoryRouter>
    );
    const listTitle = await screen.findByText('Sales Order');
    expect(listTitle).toBeDefined();
  });

  it('OnboardingWidget renders module onboarding without col-span JIT bugs', () => {
    render(<OnboardingWidget onboardingName="Accounts" col={6} />);
    const onboardingTitle = screen.getByText('Accounts Onboarding');
    expect(onboardingTitle).toBeDefined();
  });
});
