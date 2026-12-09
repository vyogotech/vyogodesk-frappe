import { useEffect, useMemo } from "react";
import { Toaster } from "./components/ui/toaster";
import { Toaster as Sonner } from "./components/ui/sonner";
import { TooltipProvider } from "./components/ui/tooltip";
import { SidebarInset, SidebarProvider } from "./components/ui/sidebar";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, useNavigate, useRoutes, type RouteObject } from "react-router-dom";
import { setScriptRouterNavigate, setScriptSessionUser } from "./lib/scripts";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import { AppSidebar } from "./components/AppSidebar";
import LoginForm from "./components/LoginForm";
import { initializeFrappe } from "./lib/frappe";
import { loadRuntimeConfig, setRuntimeConfig, type RuntimeConfig } from "./lib/api/config";
import { initializeFramework, isFrameworkInitialized } from "./init";
import { installBundledExtensions } from "./core/registry/installExtension";
import type { DefinedExtension } from "./sdk";
import { CommandPalette } from "./components/CommandPalette";
import { CommandProvider } from "./contexts/CommandContext";
import { Header } from "./components/Header";
import { routes } from "./routes";
import { useExtensionRoutes } from "./hooks/useRegistry";
import { useShellConfig } from "./hooks/useShellConfig";
import { ExtensionErrorBoundary } from "./core/registry/ExtensionErrorBoundary";
import { ThemeProvider } from "./components/ThemeProvider";
import { AIChatBar } from "./components/AIChatBar";
import { autoConnectFrappeAiTransport } from "./lib/ai/frappeAiTransport";
import { DeskDialogHost } from "./components/DeskDialogHost";
import { applyShellTheme } from "./lib/shellTheme";
import { resolveEffectiveAiMode, useUIStore } from "./store/uiStore";

const queryClient = new QueryClient();

export interface BootstrapOptions {
  /** Bundled first-party extensions installed with `allowShell: true` before rendering. */
  extensions?: readonly DefinedExtension[];
  /** Optional runtime config overrides applied before loading `/config.json`. */
  config?: Partial<Pick<RuntimeConfig, 'backendUrl' | 'lockBackendUrl'>>;
}

/**
 * Load runtime configuration first so `lockBackendUrl` and `/config.json` are respected
 * before initializing `FrappeAPI` / `FrappeClient` and the core registries.
 */
export async function bootstrapFrappeApp(options?: BootstrapOptions): Promise<void> {
  if (options?.config) {
    setRuntimeConfig(options.config);
  }
  const config = await loadRuntimeConfig();
  initializeFrappe(config.backendUrl || undefined, { persist: !config.lockBackendUrl });
  if (!isFrameworkInitialized()) {
    initializeFramework();
  }
  if (options?.extensions?.length) {
    await installBundledExtensions(options.extensions);
  }
}

const AuthenticatedApp = () => {
  const { user, isAuthenticated, isLoading } = useAuth();
  const navigate = useNavigate();
  const shell = useShellConfig();
  const extensionRoutes = useExtensionRoutes();
  const { aiMode, aiModeUserSet, toggleAiAssistant } = useUIStore();

  useEffect(() => {
    setScriptRouterNavigate((to) => navigate(to));
    return () => setScriptRouterNavigate(null);
  }, [navigate]);

  useEffect(() => {
    setScriptSessionUser(user?.name);
  }, [user?.name]);

  const aiEnabled = shell.aiChatBar !== false;
  const effectiveAiMode = resolveEffectiveAiMode(shell.aiChatBar, aiMode, aiModeUserSet);

  // Token overrides + density from host.shell.configure({ theme }); see lib/shellTheme.
  useEffect(() => applyShellTheme(shell.theme), [shell.theme]);

  // Auto-connect to frappe_ai's live Realtime relay when installed & enabled on the site.
  useEffect(() => {
    if (!aiEnabled || !isAuthenticated) return;
    let active = true;
    let dispose: (() => void) | null = null;

    void autoConnectFrappeAiTransport().then((cleanup) => {
      if (active) {
        dispose = cleanup;
      } else {
        cleanup();
      }
    });

    return () => {
      active = false;
      dispose?.();
    };
  }, [aiEnabled, isAuthenticated]);

  // Global ⌘J / Ctrl+J shortcut to toggle the AI Assistant when enabled.
  useEffect(() => {
    if (!aiEnabled || !isAuthenticated) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'j') {
        event.preventDefault();
        const fallback =
          typeof shell.aiChatBar === 'string' && shell.aiChatBar !== 'hidden'
            ? shell.aiChatBar
            : undefined;
        toggleAiAssistant(fallback);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [aiEnabled, isAuthenticated, shell.aiChatBar, toggleAiAssistant]);

  const mergedRoutes = useMemo<RouteObject[]>(() => {
    if (extensionRoutes.length === 0) return routes;
    const wrapped: RouteObject[] = extensionRoutes.map((extRoute) => ({
      path: extRoute.path,
      element: (
        <ExtensionErrorBoundary extensionName="route">
          {extRoute.element}
        </ExtensionErrorBoundary>
      ),
    }));
    const catchAllIdx = routes.findIndex((r) => r.path === "*");
    if (catchAllIdx === -1) return [...routes, ...wrapped];
    return [
      ...routes.slice(0, catchAllIdx),
      ...wrapped,
      ...routes.slice(catchAllIdx),
    ];
  }, [extensionRoutes]);
  const routeElement = useRoutes(mergedRoutes);

  if (isLoading) {
    return (
      <div className="flex min-h-svh items-center justify-center bg-background">
        <div className="size-8 animate-spin rounded-full border-2 border-muted border-t-primary" />
      </div>
    );
  }

  if (!isAuthenticated) {
    if (shell.LoginComponent) {
      const CustomLogin = shell.LoginComponent;
      return (
        <ExtensionErrorBoundary extensionName="shell-login">
          <CustomLogin />
        </ExtensionErrorBoundary>
      );
    }
    return <LoginForm />;
  }

  return (
    <CommandProvider>
      <SidebarProvider>
        <CommandPalette />
        <DeskDialogHost />
        <AppSidebar variant="inset" />
        <SidebarInset className="min-w-0">
          <Header />
          <div className="flex min-w-0 flex-1">
            <div className="flex min-w-0 flex-1 flex-col">{routeElement}</div>
            {effectiveAiMode === 'panel' && <AIChatBar mode="panel" />}
          </div>
          {effectiveAiMode === 'floating' && <AIChatBar mode="floating" />}
        </SidebarInset>
      </SidebarProvider>
    </CommandProvider>
  );
};

const App = () => {
  if (!isFrameworkInitialized()) {
    initializeFramework();
  }

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <TooltipProvider>
          <Toaster />
          <Sonner />
          <BrowserRouter>
            <AuthProvider>
              <AuthenticatedApp />
            </AuthProvider>
          </BrowserRouter>
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
};

export default App;
