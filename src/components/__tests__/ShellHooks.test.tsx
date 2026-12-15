// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { ShellRegistry } from '../../core/registry/ShellRegistry';
import { HomeRedirect } from '../HomeRedirect';
import LoginForm from '../LoginForm';
import { AppSidebar } from '../AppSidebar';
import { Header } from '../Header';
import { SidebarProvider } from '../ui/sidebar';
import { CommandProvider } from '../../contexts/CommandContext';

const {
  mockUseAuth,
  mockUseWorkspaces,
  mockLogin,
  mockLogout,
} = vi.hoisted(() => ({
  mockUseAuth: vi.fn(),
  mockUseWorkspaces: vi.fn(),
  mockLogin: vi.fn(),
  mockLogout: vi.fn(),
}));

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock('../../hooks/useWorkspaces', () => ({
  useWorkspaces: () => mockUseWorkspaces(),
}));

vi.mock('../../hooks/use-toast', () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock('../../lib/frappe', () => ({
  getFrappeApp: () => ({
    call: vi.fn().mockResolvedValue({ message: [] }),
  }),
}));

vi.mock('../nav/NavPanel', () => ({
  NavPanel: () => <div data-testid="nav-panel">NavPanel</div>,
}));

vi.mock('../nav-documents', () => ({
  NavDocuments: () => <div data-testid="nav-documents">NavDocuments</div>,
}));

vi.mock('../nav-secondary', () => ({
  NavSecondary: () => <div data-testid="nav-secondary">NavSecondary</div>,
}));

vi.mock('../nav-user', () => ({
  NavUser: ({ user }: { user: { name: string } }) => <div data-testid="nav-user">{user.name}</div>,
}));

vi.mock('../../store/uiStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../store/uiStore')>();
  return {
    ...actual,
    useUIStore: () => ({
      theme: 'light',
      setTheme: vi.fn(),
      aiMode: 'hidden',
      aiModeUserSet: false,
      toggleAiAssistant: vi.fn(),
    }),
  };
});

describe('Phase 2 Shell Hooks Integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLogin.mockResolvedValue(undefined);
    mockUseAuth.mockReturnValue({
      user: { name: 'admin', email: 'admin@acme.com', full_name: 'Admin User' },
      isAuthenticated: true,
      isLoading: false,
      erpnextUrl: '',
      backendUrl: '',
      lockBackendUrl: false,
      login: mockLogin,
      establishSession: vi.fn(),
      logout: mockLogout,
      checkAuth: vi.fn(),
    });
    mockUseWorkspaces.mockReturnValue({
      workspaces: [{ name: 'Home', label: 'Home', shortcuts: [{ name: 'Item', label: 'Item' }], widgets: [], links: [], cards: [], quickLists: [], sidebarTree: [] }],
      isLoading: false,
    });
  });

  afterEach(() => {
    cleanup();
    ShellRegistry.clear();
  });

  it('HomeRedirect navigates immediately to shell.homeRoute without waiting on useWorkspaces', async () => {
    // Even if useWorkspaces is still loading, shell.homeRoute redirects right away
    mockUseWorkspaces.mockReturnValue({ workspaces: [], isLoading: true });
    ShellRegistry.configure({ homeRoute: '/custom/home' });

    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<HomeRedirect />} />
          <Route path="/custom/home" element={<div data-testid="custom-home">Custom Home</div>} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByTestId('custom-home')).toBeInTheDocument();
  });

  it('HomeRedirect defaults to /my-day when shell.homeRoute is unset and falls back to workspace when personalDashboard is false', async () => {
    const first = render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<HomeRedirect />} />
          <Route path="/my-day" element={<div data-testid="my-day-page">My Day</div>} />
        </Routes>
      </MemoryRouter>
    );
    expect(await screen.findByTestId('my-day-page')).toBeInTheDocument();
    first.unmount();

    ShellRegistry.configure({ personalDashboard: false });
    mockUseWorkspaces.mockReturnValue({
      workspaces: [{ name: 'Accounting', label: 'Accounting', shortcuts: [], widgets: [], links: [], cards: [], quickLists: [], sidebarTree: [] }],
      isLoading: false,
    });

    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<HomeRedirect />} />
          <Route
            path="/workspace/Accounting"
            element={<div data-testid="workspace-accounting">Accounting</div>}
          />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByTestId('workspace-accounting')).toBeInTheDocument();
  });

  it('HomeRedirect handles /login post-auth redirect and safe redirect-to query params', async () => {
    const plain = render(
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<HomeRedirect />} />
          <Route path="/my-day" element={<div data-testid="my-day-from-login">My Day</div>} />
        </Routes>
      </MemoryRouter>
    );
    expect(await screen.findByTestId('my-day-from-login')).toBeInTheDocument();
    plain.unmount();

    const withRedirect = render(
      <MemoryRouter initialEntries={['/login?redirect-to=%2Fdoctype%2FToDo']}>
        <Routes>
          <Route path="/login" element={<HomeRedirect />} />
          <Route path="/doctype/ToDo" element={<div data-testid="todo-target">ToDo List</div>} />
        </Routes>
      </MemoryRouter>
    );
    expect(await screen.findByTestId('todo-target')).toBeInTheDocument();
    withRedirect.unmount();

    // Protocol-relative external redirect must be rejected and fall back to /my-day
    render(
      <MemoryRouter initialEntries={['/login?redirect-to=%2F%2Fevil.example%2Fphish']}>
        <Routes>
          <Route path="/login" element={<HomeRedirect />} />
          <Route path="/my-day" element={<div data-testid="safe-fallback">My Day</div>} />
        </Routes>
      </MemoryRouter>
    );
    expect(await screen.findByTestId('safe-fallback')).toBeInTheDocument();
  });

  it('LoginForm hides Instance URL when lockBackendUrl is true and preserves placeholders when false', async () => {
    const user = userEvent.setup();

    // Unlocked default Desk
    const unlocked = render(<LoginForm />);
    expect(screen.getByPlaceholderText('https://your-instance.erpnext.com')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Enter your username')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('••••••••')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByText('Vyogo Desk for Frappe')).toBeInTheDocument();
    unlocked.unmount();

    // Locked deployment with custom branding
    mockUseAuth.mockReturnValue({
      user: null,
      isAuthenticated: false,
      isLoading: false,
      erpnextUrl: 'https://locked.acme.com',
      backendUrl: 'https://locked.acme.com',
      lockBackendUrl: true,
      login: mockLogin,
      establishSession: vi.fn(),
      logout: mockLogout,
      checkAuth: vi.fn(),
    });
    ShellRegistry.configure({
      brand: {
        name: 'Acme Portal',
        subtitle: 'Sign in with your workspace account',
        logo: <div data-testid="custom-login-logo">ACME</div>,
      },
    });

    render(<LoginForm />);
    expect(screen.queryByPlaceholderText('https://your-instance.erpnext.com')).toBeNull();
    expect(screen.getByTestId('custom-login-logo')).toBeInTheDocument();
    expect(screen.getByText('Acme Portal')).toBeInTheDocument();
    expect(screen.getByText('Sign in with your workspace account')).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText('Enter your username'), 'alice');
    await user.type(screen.getByPlaceholderText('••••••••'), 'secret');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => {
      expect(mockLogin).toHaveBeenCalledWith('alice', 'secret', 'https://locked.acme.com');
    });
  });

  it('AppSidebar renders shell.brand and respects showWorkspaceExtras: false', () => {
    ShellRegistry.configure({
      brand: {
        name: 'Vyogo Cloud',
        subtitle: 'Supply Chain',
        logo: <div data-testid="sidebar-logo">V</div>,
      },
      showWorkspaceExtras: false,
    });

    render(
      <MemoryRouter>
        <CommandProvider>
          <SidebarProvider>
            <AppSidebar />
          </SidebarProvider>
        </CommandProvider>
      </MemoryRouter>
    );

    expect(screen.getByTestId('sidebar-logo')).toBeInTheDocument();
    expect(screen.getByText('Vyogo Cloud')).toBeInTheDocument();
    expect(screen.getByText('Supply Chain')).toBeInTheDocument();
    expect(screen.queryByTestId('nav-documents')).toBeNull();
    expect(screen.queryByTestId('nav-secondary')).toBeNull();
  });

  it('Header renders shell.brand.name, shell.headerActions, and shell.userMenuItems with Logout', async () => {
    const user = userEvent.setup();
    const onBilling = vi.fn();

    ShellRegistry.configure({
      brand: { name: 'Vyogo Cloud' },
      headerActions: [<button key="sync" data-testid="custom-header-action">Sync</button>],
      userMenuItems: [{ label: 'Billing', onClick: onBilling }],
    });

    render(
      <MemoryRouter>
        <CommandProvider>
          <SidebarProvider>
            <Header />
          </SidebarProvider>
        </CommandProvider>
      </MemoryRouter>
    );

    expect(screen.getByText('Vyogo Cloud')).toBeInTheDocument();
    expect(screen.getByTestId('custom-header-action')).toBeInTheDocument();

    // Open user dropdown menu (last button in header is the Avatar trigger)
    const buttons = screen.getAllByRole('button');
    const avatarTrigger = buttons[buttons.length - 1];
    await user.click(avatarTrigger);

    const billingItem = await screen.findByRole('menuitem', { name: 'Billing' });
    expect(billingItem).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Settings' })).toBeNull();
    expect(screen.getByRole('menuitem', { name: 'Logout' })).toBeInTheDocument();

    await user.click(billingItem);
    expect(onBilling).toHaveBeenCalledTimes(1);
  });

  it('Header hides user email when showUserEmail is false and renders userSubtitle (e.g. company name) when set', async () => {
    const user = userEvent.setup();

    ShellRegistry.configure({
      showUserEmail: false,
      userSubtitle: null,
    });

    const first = render(
      <MemoryRouter>
        <CommandProvider>
          <SidebarProvider>
            <Header />
          </SidebarProvider>
        </CommandProvider>
      </MemoryRouter>
    );

    let buttons = screen.getAllByRole('button');
    await user.click(buttons[buttons.length - 1]);
    expect(await screen.findByText('Admin User')).toBeInTheDocument();
    expect(screen.queryByText('admin@acme.com')).toBeNull();
    first.unmount();

    ShellRegistry.configure({
      showUserEmail: false,
      userSubtitle: 'Acme Pty Ltd',
    });

    render(
      <MemoryRouter>
        <CommandProvider>
          <SidebarProvider>
            <Header />
          </SidebarProvider>
        </CommandProvider>
      </MemoryRouter>
    );

    buttons = screen.getAllByRole('button');
    await user.click(buttons[buttons.length - 1]);
    expect(await screen.findByText('Admin User')).toBeInTheDocument();
    expect(screen.getByText('Acme Pty Ltd')).toBeInTheDocument();
    expect(screen.queryByText('admin@acme.com')).toBeNull();
  });
});
