// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AIChatBar } from '../AIChatBar';
import { Header } from '../Header';
import { SidebarProvider } from '../ui/sidebar';
import { CommandProvider } from '../../contexts/CommandContext';
import { ShellRegistry } from '../../core/registry/ShellRegistry';
import { resolveEffectiveAiMode, useUIStore } from '../../store/uiStore';

const { mockParseQueryToDoc } = vi.hoisted(() => ({
  mockParseQueryToDoc: vi.fn(),
}));

vi.mock('../../lib/ai/AIChatService', () => ({
  AIChatService: {
    parseQueryToDoc: mockParseQueryToDoc,
  },
}));

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { name: 'Administrator', full_name: 'Administrator', email: 'admin@example.com' },
    logout: vi.fn(),
  }),
}));

vi.mock('../../hooks/use-mobile', () => ({
  useIsMobile: () => false,
}));

const LocationProbe = () => {
  const loc = useLocation();
  return <div data-testid="location-probe">{loc.pathname}</div>;
};

describe('Dockable AI Assistant modes & controls', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    ShellRegistry.clear();
    useUIStore.setState({
      aiMode: 'hidden',
      lastActiveAiMode: 'panel',
      aiModeUserSet: false,
    });
  });

  afterEach(() => {
    cleanup();
    ShellRegistry.clear();
  });

  it('resolves host shell.aiChatBar config and user overrides cleanly', () => {
    expect(resolveEffectiveAiMode(undefined, 'hidden', false)).toBe('hidden');
    expect(resolveEffectiveAiMode(true, 'hidden', false)).toBe('hidden');
    expect(resolveEffectiveAiMode('sidebar', 'hidden', false)).toBe('sidebar');
    expect(resolveEffectiveAiMode('sidebar', 'panel', true)).toBe('panel');
    // Host `false` always disables the AI assistant regardless of stored preference
    expect(resolveEffectiveAiMode(false, 'panel', true)).toBe('hidden');
  });

  it('toggles open to Right Panel by default, switches dock modes, and hides via button or Esc', async () => {
    const user = userEvent.setup();

    useUIStore.getState().toggleAiAssistant();
    expect(useUIStore.getState().aiMode).toBe('panel');

    const { rerender } = render(
      <MemoryRouter>
        <AIChatBar />
      </MemoryRouter>
    );

    expect(screen.getByTestId('ai-assistant-panel')).toBeInTheDocument();

    // Switch from Right Panel -> Sidebar via layout menu
    await user.click(screen.getByRole('button', { name: 'AI Assistant layout' }));
    await user.click(await screen.findByRole('menuitem', { name: /Dock in sidebar/i }));
    expect(useUIStore.getState().aiMode).toBe('sidebar');

    rerender(
      <MemoryRouter>
        <AIChatBar />
      </MemoryRouter>
    );
    expect(screen.getByTestId('ai-assistant-sidebar')).toBeInTheDocument();

    // Switch from Sidebar -> Floating bar
    await user.click(screen.getByRole('button', { name: 'AI Assistant layout' }));
    await user.click(await screen.findByRole('menuitem', { name: /Floating bar/i }));
    expect(useUIStore.getState().aiMode).toBe('floating');

    rerender(
      <MemoryRouter>
        <AIChatBar />
      </MemoryRouter>
    );
    expect(screen.getByTestId('ai-assistant-floating')).toBeInTheDocument();

    // Pressing Escape inside floating input hides the bar
    const input = screen.getByLabelText('Ask AI Assistant');
    await user.click(input);
    await user.keyboard('{Escape}');
    expect(useUIStore.getState().aiMode).toBe('hidden');
  });

  it('submits a prompt and navigates to the drafted DocType form', async () => {
    const user = userEvent.setup();
    mockParseQueryToDoc.mockResolvedValue({
      targetDocType: 'Sales Invoice',
      prefill: { customer: 'Acme' },
    });

    useUIStore.getState().setAiMode('panel');

    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route
            path="*"
            element={
              <>
                <LocationProbe />
                <AIChatBar mode="panel" />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    );

    await user.type(screen.getByLabelText('Ask AI Assistant'), 'Draft invoice for Acme{Enter}');

    await waitFor(() => {
      expect(mockParseQueryToDoc).toHaveBeenCalledWith('Draft invoice for Acme');
      expect(screen.getByTestId('location-probe')).toHaveTextContent(
        '/doctype/Sales%20Invoice/new'
      );
    });
  });

  it('Header renders Toggle AI Assistant when enabled and hides it completely when shell.aiChatBar is false', async () => {
    const user = userEvent.setup();

    const first = render(
      <MemoryRouter>
        <CommandProvider>
          <SidebarProvider>
            <Header />
          </SidebarProvider>
        </CommandProvider>
      </MemoryRouter>
    );

    const toggleBtn = screen.getByRole('button', { name: 'Toggle AI Assistant' });
    expect(toggleBtn).toHaveAttribute('aria-pressed', 'false');

    await user.click(toggleBtn);
    expect(useUIStore.getState().aiMode).toBe('panel');
    first.unmount();

    // Host disables AI bar completely
    ShellRegistry.configure({ aiChatBar: false });
    render(
      <MemoryRouter>
        <CommandProvider>
          <SidebarProvider>
            <Header />
          </SidebarProvider>
        </CommandProvider>
      </MemoryRouter>
    );
    expect(screen.queryByRole('button', { name: 'Toggle AI Assistant' })).toBeNull();
  });
});
