// fetchClientScripts — fetches enabled "Client Script" doctype records scoped to a given
// doctype and view ("Form" or "List"). Field names verified against Frappe's
// frappe/custom/doctype/client_script/client_script.json: `dt`, `view`, `script`, `enabled`.

import { getFrappeClient } from '../api/client';

export interface ClientScriptRecord {
  name: string;
  dt: string;
  view: 'List' | 'Form' | string;
  script: string;
  enabled: 0 | 1;
}

/**
 * Fetches enabled Client Scripts for `doctype` (defaults to `view: 'Form'`, matching existing
 * callers; pass `'List'` for List-view scripts targeting `frappe.listview_settings`).
 */
export async function fetchClientScripts(
  doctype: string,
  view: 'Form' | 'List' = 'Form'
): Promise<ClientScriptRecord[]> {
  const records = await getFrappeClient().call<ClientScriptRecord[]>('frappe.client.get_list', {
    doctype: 'Client Script',
    filters: { dt: doctype, enabled: 1, view },
    fields: ['name', 'dt', 'view', 'script', 'enabled'],
  });
  return records ?? [];
}
