// Barrel + entry point for the server Client Script compatibility layer.
// Loads both Form-view (`frappe.ui.form.on`) and List-view (`frappe.listview_settings`)
// Client Scripts from Frappe's `Client Script` DocType, deduplicating per DocType per session
// and auto-invalidating whenever a `Client Script` record is saved or deleted.

export type { FrmProxy, FrmCallOptions, FrmFieldDictEntry } from './frmProxy';
export { createFrmProxy } from './frmProxy';
export type { FrappeProxy, FrappeCallOptions, FrappeMsgprintOptions } from './frappeProxy';
export { createFrappeProxy } from './frappeProxy';
export type { ExecuteScriptResult } from './executeClientScript';
export { executeClientScript } from './executeClientScript';
export type { ClientScriptRecord } from './fetchClientScripts';
export { fetchClientScripts } from './fetchClientScripts';
export type { ListViewClientSettings, ListViewProxy } from './scriptContext';
export {
  clearListViewClientSettings,
  deskCint,
  deskCstr,
  deskDatetime,
  deskFlt,
  deskTranslate,
  getChildRowCdn,
  getListViewClientSettings,
  resolveDeskRoute,
  setActiveScriptForm,
  setScriptRouterNavigate,
  setScriptSessionUser,
} from './scriptContext';

import { EventBus } from '../../core/eventbus/EventBus';
import { ScriptRegistry } from '../../core/registry/ScriptRegistry';
import { fetchClientScripts } from './fetchClientScripts';
import { executeClientScript } from './executeClientScript';
import {
  clearListViewClientSettings,
  getListViewClientSettings,
  type ListViewClientSettings,
} from './scriptContext';

const loadedDoctypes = new Set<string>();
const inFlight = new Map<string, Promise<void>>();
const loadedListDoctypes = new Set<string>();
const inFlightList = new Map<string, Promise<ListViewClientSettings | undefined>>();
const registeredServerScripts = new Map<string, string[]>();

/** Clears cached server Client Scripts for a DocType (or all DocTypes) so edits apply immediately. */
export function invalidateClientScriptsCache(doctype?: string): void {
  if (doctype) {
    loadedDoctypes.delete(doctype);
    loadedListDoctypes.delete(doctype);
    clearListViewClientSettings(doctype);
    const names = registeredServerScripts.get(doctype) ?? [];
    for (const scriptName of names) {
      ScriptRegistry.unregister(doctype, scriptName);
    }
    registeredServerScripts.delete(doctype);
  } else {
    for (const [dt, names] of registeredServerScripts.entries()) {
      for (const scriptName of names) {
        ScriptRegistry.unregister(dt, scriptName);
      }
    }
    registeredServerScripts.clear();
    loadedDoctypes.clear();
    loadedListDoctypes.clear();
    clearListViewClientSettings();
  }
}

// Auto-invalidate when the user saves or deletes a `Client Script` record in the UI.
EventBus.on('doc:saved', (payload) => {
  if (payload.doctype === 'Client Script') {
    const targetDt = typeof payload.doc?.dt === 'string' ? payload.doc.dt : undefined;
    invalidateClientScriptsCache(targetDt);
  }
});

EventBus.on('doc:deleted', (payload) => {
  if (payload.doctype === 'Client Script') {
    invalidateClientScriptsCache();
  }
});

/**
 * Fetches enabled Form-view Client Scripts for `doctype` and executes each one, registering its
 * hooks into ScriptRegistry. Safe to call multiple times — runs once per doctype until invalidated.
 */
export async function loadAndRunClientScripts(doctype: string): Promise<void> {
  if (loadedDoctypes.has(doctype)) return;

  const pending = inFlight.get(doctype);
  if (pending) return pending;

  const run = (async () => {
    try {
      const records = await fetchClientScripts(doctype, 'Form');
      const names: string[] = [];
      for (const record of records) {
        executeClientScript(record.script, record.name);
        names.push(record.name);
      }
      if (names.length > 0) {
        registeredServerScripts.set(doctype, names);
      }
      loadedDoctypes.add(doctype);
    } catch (error) {
      console.error(`[loadAndRunClientScripts] Failed to load Client Scripts for "${doctype}":`, error);
    } finally {
      inFlight.delete(doctype);
    }
  })();

  inFlight.set(doctype, run);
  return run;
}

/**
 * Fetches enabled List-view Client Scripts for `doctype`, executes them (populating
 * `frappe.listview_settings[doctype]`), and returns the resolved listview settings if any.
 */
export async function loadAndRunListClientScripts(
  doctype: string
): Promise<ListViewClientSettings | undefined> {
  if (loadedListDoctypes.has(doctype)) {
    return getListViewClientSettings(doctype);
  }

  const pending = inFlightList.get(doctype);
  if (pending) return pending;

  const run = (async () => {
    try {
      const records = await fetchClientScripts(doctype, 'List');
      for (const record of records) {
        executeClientScript(record.script, record.name);
      }
      loadedListDoctypes.add(doctype);
      return getListViewClientSettings(doctype);
    } catch (error) {
      console.error(`[loadAndRunListClientScripts] Failed to load List Client Scripts for "${doctype}":`, error);
      return undefined;
    } finally {
      inFlightList.delete(doctype);
    }
  })();

  inFlightList.set(doctype, run);
  return run;
}
