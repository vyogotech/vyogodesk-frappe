/**
 * Canonical parser for Frappe `Select` / `Autocomplete` `df.options` values,
 * mirroring `frappe/public/js/frappe/form/controls/select.js` (`set_options` + `parse_option`).
 *
 * Frappe Desk scripts (e.g. `Module Def`'s `module_def.js`, `Report`, `Print Format`,
 * `Email Account`, `Salary Slip`) routinely call:
 *   `frm.set_df_property("app_name", "options", ["", "frappe", "erpnext", "hrms"])`
 * or pass an array of `{ label, value, disabled? }` objects, in addition to the
 * newline-delimited string stored in DocType JSON.
 */

export interface SelectOptionItem {
    value: string;
    label: string;
    disabled?: boolean;
}

export interface ParsedSelectOptions {
    items: SelectOptionItem[];
    allowEmpty: boolean;
}

export function parseSelectOptions(
    raw: unknown,
    sort?: boolean | 0 | 1,
): ParsedSelectOptions {
    if (raw === null || raw === undefined) {
        return { items: [], allowEmpty: false };
    }

    const entries: unknown[] =
        typeof raw === 'string'
            ? raw.split('\n')
            : Array.isArray(raw)
              ? raw
              : [String(raw)];

    const seen = new Set<string>();
    const items: SelectOptionItem[] = [];
    let allowEmpty = false;

    for (const entry of entries) {
        if (entry === null || entry === undefined) {
            allowEmpty = true;
            continue;
        }

        if (typeof entry === 'object') {
            const obj = entry as { value?: unknown; label?: unknown; disabled?: unknown };
            const rawVal = obj.value === null || obj.value === undefined ? '' : String(obj.value);
            const rawLabel =
                obj.label === null || obj.label === undefined ? rawVal : String(obj.label);
            if (rawVal === '') {
                allowEmpty = true;
                continue;
            }
            if (seen.has(rawVal)) continue;
            seen.add(rawVal);
            items.push({
                value: rawVal,
                label: rawLabel || rawVal,
                disabled: Boolean(obj.disabled),
            });
            continue;
        }

        const str = String(entry).trim();
        if (!str) {
            allowEmpty = true;
            continue;
        }
        if (seen.has(str)) continue;
        seen.add(str);
        items.push({ value: str, label: str });
    }

    if (sort) {
        items.sort((a, b) => a.label.localeCompare(b.label));
    }

    return { items, allowEmpty };
}

export function parseSelectOptionValues(raw: unknown, sort?: boolean | 0 | 1): string[] {
    return parseSelectOptions(raw, sort).items.map((item) => item.value);
}
