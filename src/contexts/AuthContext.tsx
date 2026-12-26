import React, { createContext, useContext, useState, useEffect, useRef, ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  ensureFrappeClient,
  initializeFrappeClient,
  STORAGE_KEY_URL,
} from '../lib/api/client';
import { resolveUserAvatarUrl } from '../lib/api/userSession';
import { getRuntimeConfig } from '../lib/api/config';
import { discoverAndInstallExtensions } from '../core/registry/discoverExtensions';
import { setEvalSessionUser } from '../lib/expr/evalScope';
import { setPermissionSession } from '../lib/perm/evaluate';
import { getCsrfToken, setCsrfToken } from '../lib/api/csrf';
import { ensureDeskCsrfToken, initializeDeskRuntime, resetDeskRuntime } from '../lib/deskRuntime';

export interface User {
  name: string;
  email: string;
  full_name: string;
  user_image?: string;
  account_type?: string;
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
      const frappe = ensureFrappeClient();

      // Standalone Desk with no configured URL and no locked backend fails closed to LoginForm
      // without issuing unconfigured network requests.
      if (!options?.force && !frappe.getBaseUrl() && !runtimeConfig.lockBackendUrl) {
        setUser(null);
        setIsLoading(false);
        return;
      }

      // Cookie-first verification: ask the backend directly who is logged in via `sid` cookie.
      const session = await frappe.getCurrentUserSession();
      const currentUser = session?.user ?? null;

      if (currentUser && currentUser !== 'Guest') {
        if (session?.csrf_token) {
          setCsrfToken(session.csrf_token);
        } else if (!getCsrfToken()) {
          // Hydrate CSRF token before issuing authenticated POST RPCs (prevents 400 CSRFTokenError
          // on hard reloads, deep links, and newly opened tabs sharing the `sid` cookie).
          await ensureDeskCsrfToken();
        }

        type RawUserDoc = {
          name?: string;
          email?: string;
          first_name?: string;
          last_name?: string;
          full_name?: string;
          user_image?: string;
          account_type?: string;
          roles?: Array<string | { role?: string }>;
        };

        let userDoc: RawUserDoc | undefined;

        // Primary: Frappe's native User REST resource (`GET /api/resource/User/{id}`), matching
        // mobile and working cleanly on both stock Frappe and gateway/auth-service deployments.
        try {
          const restRes = await frappe.getResource<{ data?: RawUserDoc } & RawUserDoc>(
            'User',
            encodeURIComponent(currentUser)
          );
          const candidate = restRes?.data && typeof restRes.data === 'object' ? restRes.data : restRes;
          if (candidate && (candidate.name || candidate.email || candidate.full_name || candidate.first_name || candidate.user_image)) {
            userDoc = candidate;
          }
        } catch {
          // Fallback to Desk RPC when `/api/resource/User/{id}` isn't exposed or allowed.
          try {
            const rpcRes = await frappe.call<RawUserDoc>('frappe.client.get', {
              doctype: 'User',
              name: currentUser,
            });
            if (rpcRes && typeof rpcRes === 'object') {
              userDoc = rpcRes;
            }
          } catch {
            // Fall back to the rich fields returned by `get_logged_user` (if any).
          }
        }

        const resolvedName = userDoc?.name?.trim() || currentUser;
        const resolvedEmail =
          userDoc?.email?.trim() ||
          session?.email ||
          (resolvedName.includes('@') ? resolvedName : currentUser);
        const combinedFirstLast = [
          userDoc?.first_name?.trim() || session?.first_name || '',
          userDoc?.last_name?.trim() || session?.last_name || '',
        ]
          .filter(Boolean)
          .join(' ')
          .trim();
        const resolvedFullName =
          userDoc?.full_name?.trim() ||
          combinedFirstLast ||
          session?.full_name ||
          resolvedName;
        const resolvedAvatar = resolveUserAvatarUrl(
          userDoc?.user_image || session?.user_image,
          frappe.getBaseUrl()
        );
        const resolvedRoles = Array.isArray(userDoc?.roles)
          ? userDoc.roles
              .map((r) => (typeof r === 'string' ? r : r?.role))
              .filter((r): r is string => typeof r === 'string' && r.length > 0)
          : undefined;

        const resolvedAccountType = userDoc?.account_type?.trim() || session?.account_type;

        setUser({
          name: resolvedName,
          email: resolvedEmail,
          full_name: resolvedFullName,
          user_image: resolvedAvatar,
          account_type: resolvedAccountType,
          roles: resolvedRoles,
        });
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
        initializeFrappeClient(newErpnextUrl);
        setErpnextUrl(newErpnextUrl);
      }

      const frappe = ensureFrappeClient();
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
      setErpnextUrl(ensureFrappeClient().getBaseUrl());
      await checkAuth({ force: true });
    } catch (error) {
      setIsLoading(false);
      throw error;
    }
  };

  const logout = async () => {
    try {
      const frappe = ensureFrappeClient();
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
