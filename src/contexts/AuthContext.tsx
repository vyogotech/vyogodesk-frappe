import React, { createContext, useContext, useState, useEffect, useRef, ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getFrappeApp, initializeFrappe, STORAGE_KEY_URL } from '../lib/frappe';
import { getRuntimeConfig } from '../lib/api/config';
import { discoverAndInstallExtensions } from '../core/registry/discoverExtensions';
import { setEvalSessionUser } from '../lib/expr/evalScope';
import { setPermissionSession } from '../lib/perm/evaluate';
import { setCsrfToken } from '../lib/api/csrf';
import { ensureDeskCsrfToken, initializeDeskRuntime, resetDeskRuntime } from '../lib/deskRuntime';

export interface User {
  name: string;
  email: string;
  full_name: string;
  user_image?: string;
  roles?: string[];
}

export interface AuthContextType {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  erpnextUrl: string;
  backendUrl: string;
  lockBackendUrl: boolean;
  login: (username: string, password: string, erpnextUrl?: string) => Promise<void>;
  establishSession: (exchange: () => Promise<void>) => Promise<void>;
  logout: () => void;
  checkAuth: (options?: { force?: boolean }) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

interface AuthProviderProps {
  children: ReactNode;
}

export const AuthProvider: React.FC<AuthProviderProps> = ({ children }) => {
  const queryClient = useQueryClient();
  const initialConfig = getRuntimeConfig();
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [lockBackendUrl, setLockBackendUrl] = useState<boolean>(initialConfig.lockBackendUrl);
  const [erpnextUrl, setErpnextUrl] = useState<string>(() => {
    // Locked deployments ignore localStorage so stale saved URLs cannot override `/config.json`.
    if (initialConfig.lockBackendUrl) {
      return initialConfig.backendUrl;
    }
    // No public-demo-server default — read stored URL or runtime config default, else empty.
    if (typeof window !== 'undefined') {
      return localStorage.getItem(STORAGE_KEY_URL) || initialConfig.backendUrl || '';
    }
    return initialConfig.backendUrl || '';
  });

  const checkAuth = async (options?: { force?: boolean }) => {
    try {
      const runtimeConfig = getRuntimeConfig();
      setLockBackendUrl(runtimeConfig.lockBackendUrl);
      const frappe = getFrappeApp();

      // Standalone Desk with no configured URL and no locked backend fails closed to LoginForm
      // without issuing unconfigured network requests.
      if (!options?.force && !frappe.getBaseUrl() && !runtimeConfig.lockBackendUrl) {
        setUser(null);
        setIsLoading(false);
        return;
      }

      // Cookie-first verification: ask the backend directly who is logged in via `sid` cookie.
      const currentUser = await frappe.getCurrentUser();

      if (currentUser && currentUser !== 'Guest') {
        // Hydrate CSRF token before issuing authenticated POST RPCs (prevents 400 CSRFTokenError
        // on hard reloads, deep links, and newly opened tabs sharing the `sid` cookie).
        await ensureDeskCsrfToken();
        try {
          const response = await frappe.call<{
            message?: {
              name?: string;
              email?: string;
              full_name?: string;
              user_image?: string;
              roles?: { role?: string }[];
            };
          }>('frappe.client.get', {
            doctype: 'User',
            name: currentUser,
          });
          if (response.message) {
            const msg = response.message;
            const roles = Array.isArray(msg.roles)
              ? msg.roles.map((r) => r.role).filter((r): r is string => typeof r === 'string' && r.length > 0)
              : undefined;
            setUser({
              name: msg.name || currentUser,
              email: msg.email || currentUser,
              full_name: msg.full_name || msg.name || currentUser,
              user_image: msg.user_image,
              roles,
            });
          } else {
            setUser({
              name: currentUser,
              email: currentUser,
              full_name: currentUser,
            });
          }
        } catch {
          setUser({
            name: currentUser,
            email: currentUser,
            full_name: currentUser,
          });
        }
      } else {
        setUser(null);
      }
    } catch (error) {
      console.error('Auth check failed:', error);
      setUser(null);
    } finally {
      setIsLoading(false);
    }
  };

  const login = async (username: string, password: string, newErpnextUrl?: string) => {
    setIsLoading(true);
    try {
      const runtimeConfig = getRuntimeConfig();
      if (!runtimeConfig.lockBackendUrl && newErpnextUrl) {
        initializeFrappe(newErpnextUrl);
        setErpnextUrl(newErpnextUrl);
      }

      const frappe = getFrappeApp();
      await frappe.login(username, password);
      await checkAuth({ force: true });
    } catch (error) {
      setIsLoading(false);
      throw error;
    }
  };

  const establishSession = async (exchange: () => Promise<void>) => {
    setIsLoading(true);
    try {
      await exchange();
      setErpnextUrl(getFrappeApp().getBaseUrl());
      await checkAuth({ force: true });
    } catch (error) {
      setIsLoading(false);
      throw error;
    }
  };

  const logout = async () => {
    try {
      const frappe = getFrappeApp();
      await frappe.logout();
    } catch (error) {
      console.error('Logout failed:', error);
    } finally {
      setUser(null);
      // Non-negotiable: without this, the next user to log in on this device sees whatever
      // documents/lists TanStack Query still has cached from the previous session.
      queryClient.clear();
      setCsrfToken(null);
      resetDeskRuntime();
    }
  };

  useEffect(() => {
    checkAuth();
  }, []);

  // Keeps `frappe.session.user` resolvable inside depends_on expressions and syncs
  // the user's roles into the permission evaluator for permlevel/action gating.
  useEffect(() => {
    setEvalSessionUser(user?.name ?? null);
    setPermissionSession(user?.name ?? null, user?.roles ?? []);
  }, [user]);

  // Extension discovery (3C) needs an authenticated session — its RPCs (e.g.
  // frappe.utils.change_log.get_versions) aren't guest-accessible, and calling it at raw app
  // boot (before login) 403s every time. Runs once per successful session, not on every re-render.
  const extensionsDiscoveredRef = useRef(false);
  useEffect(() => {
    if (user && !extensionsDiscoveredRef.current) {
      extensionsDiscoveredRef.current = true;
      discoverAndInstallExtensions();
      void initializeDeskRuntime();
    }
    if (!user) {
      extensionsDiscoveredRef.current = false;
    }
  }, [user]);

  const value: AuthContextType = {
    user,
    isAuthenticated: !!user,
    isLoading,
    erpnextUrl,
    backendUrl: erpnextUrl,
    lockBackendUrl,
    login,
    establishSession,
    logout,
    checkAuth,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
