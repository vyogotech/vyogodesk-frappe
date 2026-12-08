// Reusable Frappe Desk document naming helpers, ported directly from:
//   - frappe/model/naming.py (set_new_name, set_name_from_naming_options, _prompt_autoname, validate_name)
//   - frappe/desk/form/save.py (savedocs, set_local_name)
//   - frappe/public/js/frappe/form/layout.js (get_new_name_field)
//   - frappe/public/js/frappe/model/create_new.js (get_new_name, get_new_doc)
//   - frappe/public/js/frappe/form/save.js (check_mandatory __newname check)

import type { DocField, DocTypeMeta, Document } from '../../core/types';

const RANDOM_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';

function randomAlnum(length = 10): string {
  let out = '';
  for (let i = 0; i < length; i++) {
    out += RANDOM_CHARS[Math.floor(Math.random() * RANDOM_CHARS.length)];
  }
  return out;
}

/**
 * Generates Desk's temporary client-side document name (`new-<slug>-<10chars>`),
 * matching `frappe.model.get_new_name(doctype)` (`create_new.js:77-80`) and
 * `savedocs()`'s attachment-relinking check (`save.py:20`).
 */
export function generateLocalDocName(doctype: string): string {
  const slug = doctype
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `new-${slug || 'doc'}-${randomAlnum(10)}`;
}

/**
 * Returns true when Frappe requires the user to type the document's `name` manually
 * via the synthetic `__newname` field (Desk `layout.js:81-82`, `naming.py:231, 598-605`).
 *
 * Covers `autoname: "Prompt"` / `"prompt"` / `"name"` and `naming_rule: "Set by user"`.
 */
export function requiresPromptName(meta: DocTypeMeta | null | undefined): boolean {
  if (!meta || meta.issingle) return false;

  const autoname = meta.autoname?.trim().toLowerCase() ?? '';
  if (autoname === 'prompt' || autoname === 'name' || autoname.startsWith('prompt:')) {
    return true;
  }

  const namingRule = meta.naming_rule?.trim().toLowerCase() ?? '';
  return namingRule === 'set by user';
}

/**
 * Extracts `<fieldname>` when `meta.autoname` is `field:<fieldname>` (e.g. `field:company_name`),
 * verifying that the field actually exists on `meta.fields` (`naming.py:220, 589-595`).
 */
export function getAutonameField(meta: DocTypeMeta | null | undefined): string | null {
  if (!meta || meta.issingle) return null;
  const autoname = meta.autoname?.trim() ?? '';
  if (!autoname.toLowerCase().startsWith('field:')) return null;
  const fieldname = autoname.slice('field:'.length).trim();
  if (!fieldname) return null;
  return meta.fields.some((f) => f.fieldname === fieldname) ? fieldname : null;
}

/**
 * Builds Desk's synthetic required `__newname` `Data` field (`layout.js:69-88`, `quick_entry.js:130-139`).
 * Sent to `savedocs` as `doc.__newname`, where `save.py:110-111` assigns `doc.name = doc.__newname`.
 */
export function createPromptNameField(meta: DocTypeMeta): DocField {
  return {
    fieldname: '__newname',
    label: `${meta.name} Name`,
    fieldtype: 'Data',
    reqd: true,
    description: 'Enter a unique name for this document',
  };
}

/**
 * Validates client-side naming requirements before calling `frappe.desk.form.save.savedocs`,
 * mirroring `save.js:175-178` and `naming.py:225-227, 529-539, 598-605`.
 */
export function validateDocumentName(
  meta: DocTypeMeta,
  doc: Document,
  isNew: boolean
): Record<string, string> {
  if (!isNew || meta.issingle) return {};

  if (requiresPromptName(meta)) {
    const raw = doc.__newname;
    const entered = typeof raw === 'string' ? raw.trim() : '';
    if (!entered) {
      return { __newname: `${meta.name} Name is required` };
    }
    if (/[<>]/.test(entered)) {
      return { __newname: "Name cannot contain special characters like '<', '>'" };
    }
    if (entered === meta.name && meta.name !== 'DocType') {
      return { __newname: `Name of ${meta.name} cannot be ${meta.name}` };
    }
    return {};
  }

  // For `field:<fieldname>` doctypes, do NOT force-require hidden or non-mandatory fields:
  // ERPNext controllers (Item, Customer, Supplier, etc.) override `autoname()` in Python
  // and compute the name from `naming_series` when the field is hidden via Property Setter
  // (e.g. Stock Settings -> Item Naming By = "Naming Series" hides `item_code`).
  // Visible mandatory fields are already checked by FormController.validate().
  const autonameField = getAutonameField(meta);
  if (autonameField) {
    const df = meta.fields.find((f) => f.fieldname === autonameField);
    if (df && !df.hidden) {
      const raw = doc[autonameField];
      const entered = raw !== undefined && raw !== null ? String(raw).trim() : '';
      if (entered && /[<>]/.test(entered)) {
        return { [autonameField]: "Name cannot contain special characters like '<', '>'" };
      }
    }
  }

  return {};
}

/**
 * Prepares the document payload for `frappe.desk.form.save.savedocs` (`save.py:20-27, 100-112`):
 * - New non-single docs get `__islocal: 1` and a Desk-formatted temporary `name` (`new-<slug>-...`).
 * - Prompt-named docs carry trimmed `__newname` so `set_local_name(doc)` assigns `doc.name`.
 * - Single DocTypes stamp `name = doctype`.
 */
export function prepareDocForSave(
  meta: DocTypeMeta,
  doc: Document,
  isNew: boolean
): Document & { __islocal?: 0 | 1; __newname?: string } {
  if (meta.issingle) {
    return { ...doc, name: meta.name, doctype: meta.name };
  }

  if (!isNew) {
    return doc;
  }

  const localName =
    typeof doc.name === 'string' && doc.name.trim()
      ? doc.name.trim()
      : generateLocalDocName(meta.name);

  const payload: Document & { __islocal?: 0 | 1; __newname?: string } = {
    ...doc,
    doctype: meta.name,
    name: localName,
    __islocal: 1,
  };

  if (requiresPromptName(meta)) {
    const entered = typeof doc.__newname === 'string' ? doc.__newname.trim() : '';
    if (entered) {
      payload.__newname = entered;
    }
  } else if ('__newname' in payload && !payload.__newname) {
    delete payload.__newname;
  }

  return payload;
}

/**
 * Determines which field on a new document receives the initial text typed in a Link search box,
 * matching Desk's `create_new.js:45-55`.
 */
export function buildInitialNamePrefill(
  meta: DocTypeMeta,
  initialName?: string
): Record<string, unknown> {
  const trimmed = initialName?.trim();
  if (!trimmed) return {};

  if (requiresPromptName(meta)) {
    return { __newname: trimmed };
  }

  const autonameField = getAutonameField(meta);
  if (autonameField) {
    return { [autonameField]: trimmed };
  }

  if (meta.title_field && meta.fields.some((f) => f.fieldname === meta.title_field)) {
    return { [meta.title_field]: trimmed };
  }

  const firstReqData = meta.fields.find(
    (f) => f.reqd && !f.read_only && !f.hidden && f.fieldtype === 'Data'
  );
  if (firstReqData) {
    return { [firstReqData.fieldname]: trimmed };
  }

  return {};
}
