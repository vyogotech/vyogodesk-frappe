// Global UI state (1B) — sidebar/theme/workspace/AI placement/toasts. Deliberately app-wide
// (unlike formStore, which is per-instance): there's only one sidebar, one theme, one AI bar.

import { create } from 'zustand';
import type { AiAssistantMode } from '../core/registry/ShellRegistry';

export type ActiveAiAssistantMode = Exclude<AiAssistantMode, 'hidden'>;

const STORAGE_KEY_AI_MODE = 'frappe_ui_ai_mode';
const STORAGE_KEY_AI_LAST_MODE = 'frappe_ui_ai_last_mode';
const STORAGE_KEY_AI_MODEL = 'frappe_ui_ai_model';
const STORAGE_KEY_WORKSPACE = 'frappe_ui_current_workspace';
const STORAGE_KEY_THEME = 'frappe_ui_theme';

type ThemeMode = 'light' | 'dark' | 'system';

function readStoredTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_THEME);
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
    return 'light';
  } catch {
    return 'light';
  }
}

function persistTheme(theme: ThemeMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY_THEME, theme);
  } catch {
    // Ignore storage quota / privacy-mode errors.
  }
}

function readStoredWorkspace(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage.getItem(STORAGE_KEY_WORKSPACE) || null;
  } catch {
    return null;
  }
}

function persistWorkspace(workspace: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (workspace) {
      window.sessionStorage.setItem(STORAGE_KEY_WORKSPACE, workspace);
    } else {
      window.sessionStorage.removeItem(STORAGE_KEY_WORKSPACE);
    }
  } catch {
    // Ignore storage quota / privacy-mode errors.
  }
}

function isAiMode(value: string | null): value is AiAssistantMode {
  return value === 'hidden' || value === 'panel' || value === 'sidebar' || value === 'floating';
}

function isActiveAiMode(value: string | null): value is ActiveAiAssistantMode {
  return value === 'panel' || value === 'sidebar' || value === 'floating';
}

function readStoredAiState(): {
  aiMode: AiAssistantMode;
  lastActiveAiMode: ActiveAiAssistantMode;
  aiModeUserSet: boolean;
} {
  if (typeof window === 'undefined') {
    return { aiMode: 'hidden', lastActiveAiMode: 'panel', aiModeUserSet: false };
  }
  try {
    const rawMode = window.localStorage.getItem(STORAGE_KEY_AI_MODE);
    const rawLast = window.localStorage.getItem(STORAGE_KEY_AI_LAST_MODE);
    const lastActiveAiMode: ActiveAiAssistantMode = isActiveAiMode(rawLast) ? rawLast : 'panel';
    if (isAiMode(rawMode)) {
      return {
        aiMode: rawMode,
        lastActiveAiMode: rawMode === 'hidden' ? lastActiveAiMode : rawMode,
        aiModeUserSet: true,
      };
    }
    return { aiMode: 'hidden', lastActiveAiMode, aiModeUserSet: false };
  } catch {
    return { aiMode: 'hidden', lastActiveAiMode: 'panel', aiModeUserSet: false };
  }
}

function persistAiState(mode: AiAssistantMode, lastActive: ActiveAiAssistantMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY_AI_MODE, mode);
    window.localStorage.setItem(STORAGE_KEY_AI_LAST_MODE, lastActive);
  } catch {
    // Ignore storage quota / privacy-mode errors.
  }
}

function readStoredAiModel(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(STORAGE_KEY_AI_MODEL) || null;
  } catch {
    return null;
  }
}

function persistAiModel(model: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (model) {
      window.localStorage.setItem(STORAGE_KEY_AI_MODEL, model);
    } else {
      window.localStorage.removeItem(STORAGE_KEY_AI_MODEL);
    }
  } catch {
    // Ignore storage quota / privacy-mode errors.
  }
}

interface UIState {
  sidebarCollapsed: boolean;
  currentWorkspace: string | null;
  theme: 'light' | 'dark' | 'system';
  aiMode: AiAssistantMode;
  lastActiveAiMode: ActiveAiAssistantMode;
  aiModeUserSet: boolean;
  aiModel: string | null;
  toasts: Array<{
    id: string;
    type: 'success' | 'error' | 'warning' | 'info';
    title: string;
    message?: string;
  }>;
}

interface UIActions {
  toggleSidebar: () => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setCurrentWorkspace: (workspace: string | null) => void;
  setTheme: (theme: 'light' | 'dark' | 'system') => void;
  setAiMode: (mode: AiAssistantMode) => void;
  setAiModel: (model: string | null) => void;
  toggleAiAssistant: (fallbackMode?: ActiveAiAssistantMode) => void;
  addToast: (toast: Omit<UIState['toasts'][0], 'id'>) => void;
  removeToast: (id: string) => void;
}

const initialAi = readStoredAiState();

/** Resolves effective AI placement given host `shell.aiChatBar` config and user state. */
export function resolveEffectiveAiMode(
  shellConfig: boolean | AiAssistantMode | undefined,
  aiMode: AiAssistantMode,
  aiModeUserSet: boolean
): AiAssistantMode {
  if (shellConfig === false) return 'hidden';
  if (aiModeUserSet) return aiMode;
  if (typeof shellConfig === 'string') return shellConfig;
  return 'hidden';
}

export const useUIStore = create<UIState & UIActions>()((set, get) => ({
  sidebarCollapsed: false,
  currentWorkspace: readStoredWorkspace(),
  theme: readStoredTheme(),
  aiMode: initialAi.aiMode,
  lastActiveAiMode: initialAi.lastActiveAiMode,
  aiModeUserSet: initialAi.aiModeUserSet,
  aiModel: readStoredAiModel(),
  toasts: [],

  toggleSidebar: () => set({ sidebarCollapsed: !get().sidebarCollapsed }),
  setSidebarCollapsed: (collapsed) => set({ sidebarCollapsed: collapsed }),
  setCurrentWorkspace: (workspace) => {
    persistWorkspace(workspace);
    set({ currentWorkspace: workspace });
  },
  setTheme: (theme) => {
    persistTheme(theme);
    set({ theme });
  },

  setAiMode: (mode) => {
    const nextLast = mode === 'hidden' ? get().lastActiveAiMode : mode;
    persistAiState(mode, nextLast);
    set({ aiMode: mode, lastActiveAiMode: nextLast, aiModeUserSet: true });
  },

  setAiModel: (model) => {
    persistAiModel(model);
    set({ aiModel: model });
  },

  toggleAiAssistant: (fallbackMode) => {
    const { aiMode, lastActiveAiMode } = get();
    if (aiMode === 'hidden') {
      const target = fallbackMode ?? lastActiveAiMode ?? 'panel';
      persistAiState(target, target);
      set({ aiMode: target, lastActiveAiMode: target, aiModeUserSet: true });
    } else {
      persistAiState('hidden', aiMode);
      set({ aiMode: 'hidden', lastActiveAiMode: aiMode, aiModeUserSet: true });
    }
  },

  addToast: (toast) => {
    const id = typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `toast_${Math.random().toString(36).slice(2)}`;
    set({ toasts: [...get().toasts, { ...toast, id }] });
    setTimeout(() => get().removeToast(id), 5000);
  },

  removeToast: (id) => {
    set({ toasts: get().toasts.filter((t) => t.id !== id) });
  },
}));
