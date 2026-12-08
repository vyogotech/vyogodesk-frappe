import { useEffect, useMemo } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SidebarProvider } from "@/components/ui/sidebar";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, useRoutes, type RouteObject } from "react-router-dom";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { AppSidebar } from "@/components/AppSidebar";
import { WorkspaceRail, RAIL_WIDTH } from "@/components/nav/WorkspaceRail";
import LoginForm from "@/components/LoginForm";
import { initializeFrappe } from "@/lib/frappe";
import { loadRuntimeConfig, setRuntimeConfig, type RuntimeConfig } from "@/lib/api/config";
import { initializeFramework, isFrameworkInitialized } from "@/init";
import { installBundledExtensions } from "@/core/registry/installExtension";
import type { DefinedExtension } from "@/sdk";
import { CommandPalette } from "@/components/CommandPalette";
import { CommandProvider } from "@/contexts/CommandContext";
import { Header } from "@/components/Header";
import { routes } from "@/routes";
import { useExtensionRoutes } from "@/hooks/useRegistry";
import { useShellConfig } from "@/hooks/useShellConfig";
import { ExtensionErrorBoundary } from "@/core/registry/ExtensionErrorBoundary";
import { ThemeProvider } from "@/components/ThemeProvider";
import { AIChatBar } from "@/components/AIChatBar";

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
  const { isAuthenticated, isLoading } = useAuth();
  const shell = useShellConfig();
  const extensionRoutes = useExtensionRoutes();

  useEffect(() => {
    const styleId = "frappe-shell-theme";
    const existing = document.getElementById(styleId);
    if (!shell.theme) {
      existing?.remove();
      return;
    }

    const lines: string[] = [];
    const rootVars: string[] = [];
    if (shell.theme.cssVars) {
      for (const [key, val] of Object.entries(shell.theme.cssVars)) {
        const varName = key.startsWith("--") ? key : `--${key}`;
        rootVars.push(`  ${varName}: ${val};`);
      }
    }
    if (shell.theme.fontFamily) {
      rootVars.push(`  font-family: ${shell.theme.fontFamily};`);
    }
    if (rootVars.length > 0) {
      lines.push(`:root {\n${rootVars.join("\n")}\n}`);
    }
    if (shell.theme.fontFamily) {
      lines.push(`body {\n  font-family: ${shell.theme.fontFamily};\n}`);
    }
    if (shell.theme.darkCssVars && Object.keys(shell.theme.darkCssVars).length > 0) {
      const darkVars = Object.entries(shell.theme.darkCssVars).map(([key, val]) => {
        const varName = key.startsWith("--") ? key : `--${key}`;
        return `  ${varName}: ${val};`;
      });
      lines.push(`.dark {\n${darkVars.join("\n")}\n}`);
    }

    if (lines.length === 0) {
      existing?.remove();
      return;
    }

    const styleEl =
      existing instanceof HTMLStyleElement ? existing : document.createElement("style");
    styleEl.id = styleId;
    styleEl.textContent = lines.join("\n");
    if (!styleEl.parentNode) {
      document.head.appendChild(styleEl);
    }

    return () => {
      styleEl.remove();
    };
  }, [shell.theme]);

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
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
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

  const hideRail = shell.rail === "hidden";

  return (
    <CommandProvider>
      <SidebarProvider>
        <CommandPalette />
        <div
          className="min-h-screen flex w-full"
          style={{ ["--rail-width" as string]: hideRail ? "0px" : RAIL_WIDTH }}
        >
          {/* Rail first, then the collapsible panel — matching Desk, where collapsing the
              sidebar leaves the rail in place. */}
          {!hideRail && <WorkspaceRail />}
          {/* The shadcn Sidebar's visible pane is `position: fixed; left: 0`, so without this it
              renders UNDERNEATH the in-flow rail and clips the panel's labels. Offsetting both
              states keeps the collapse animation intact: expanded sits beside the rail, collapsed
              still slides fully off-screen. */}
          <AppSidebar className="left-[var(--rail-width)] group-data-[collapsible=offcanvas]:left-[calc(var(--rail-width)-var(--sidebar-width))]" />
          <main className="flex-1 flex flex-col relative">
            <Header />
            <div className="flex-1 p-2">{routeElement}</div>
            {shell.aiChatBar !== false && <AIChatBar />}
          </main>
        </div>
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
