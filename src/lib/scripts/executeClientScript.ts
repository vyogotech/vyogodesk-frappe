// executeClientScript — runs a raw Client Script body (what Frappe stores in the `Client Script`
// doctype's `script` field) against the sandboxed `frappe` proxy plus standard Frappe Desk
// helper globals (`__`, `flt`, `cint`, `cstr`, `locals`, `cur_frm`).

import { createFrappeProxy } from './frappeProxy';
import {
  createCurFrmProxy,
  createLocalsProxy,
  deskCint,
  deskCstr,
  deskFlt,
  deskTranslate,
} from './scriptContext';

export interface ExecuteScriptResult {
  ok: boolean;
  error?: Error;
}

/**
 * Executes `scriptBody` via `new Function(...)` rather than `eval()`, isolating it from module
 * locals while injecting standard Desk Client Script globals (`frappe`, `__`, `flt`, `cint`,
 * `cstr`, `locals`, `cur_frm`).
 *
 * Returns `{ ok: false, error }` instead of rethrowing so one broken script never prevents
 * other scripts for the same DocType from registering.
 */
export function executeClientScript(scriptBody: string, scriptName: string): ExecuteScriptResult {
  try {
    const frappeProxy = createFrappeProxy(scriptName);
    const localsProxy = createLocalsProxy();
    const curFrmProxy = createCurFrmProxy();
    // eslint-disable-next-line no-new-func -- deliberate sandboxed evaluator for Client Script bodies.
    const run = new Function(
      'frappe',
      '__',
      'flt',
      'cint',
      'cstr',
      'locals',
      'cur_frm',
      scriptBody
    );
    run(frappeProxy, deskTranslate, deskFlt, deskCint, deskCstr, localsProxy, curFrmProxy);
    return { ok: true };
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    console.error(`[executeClientScript] Client Script "${scriptName}" failed to execute:`, err);
    return { ok: false, error: err };
  }
}
