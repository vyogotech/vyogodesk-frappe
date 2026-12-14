// Document, DocType metadata, and field definition types.

import type { ResolvedDocPermissions } from './permissions';

export type FrappeFieldType =
    | 'Data'
    | 'Link'
    | 'Dynamic Link'
    | 'Select'
    | 'Table'
    | 'Table MultiSelect'
    | 'Attach'
    | 'Attach Image'
    | 'Text'
    | 'Text Editor'
    | 'Code'
    | 'HTML Editor'
    | 'Markdown Editor'
    | 'Small Text'
    | 'Long Text'
    | 'Int'
    | 'Long Int'
    | 'Float'
    | 'Currency'
    | 'Percent'
    | 'Check'
    | 'Date'
    | 'Datetime'
    | 'Time'
    | 'Duration'
    | 'Rating'
    | 'Color'
    | 'Signature'
    | 'Geolocation'
    | 'Password'
    | 'Read Only'
    | 'Section Break'
    | 'Column Break'
    | 'Tab Break'
    | 'HTML'
    | 'Image'
    | 'Button'
    | 'Heading'
    | 'Barcode'
    | 'JSON'
    | 'Phone'
    | 'Autocomplete'
    | 'Icon';

/**
 * Frappe emits 0|1 for boolean-ish fields over the wire, not JS `boolean` — `field.reqd === true`
 * is never true. New types (DocPerm, ResolvedDocPermissions) use this from the start; existing
 * DocField flags below are still typed `boolean` and get normalised at the transport boundary
 * (owned by 1A) rather than changed here, to avoid a big-bang break of every current consumer.
 */
export type FrappeBool = 0 | 1;

export interface DocField {
    fieldname: string;
    fieldtype: FrappeFieldType;
    label?: string;
    options?: string;
    reqd?: boolean;
    read_only?: boolean;
    hidden?: boolean;
    default?: unknown;
    description?: string;
    in_list_view?: boolean;
    in_standard_filter?: boolean;
    depends_on?: string;
    mandatory_depends_on?: string;
    read_only_depends_on?: string;
    /** Field-level permission tier; 0 = accessible per the DocType's base DocPerm rows. */
    permlevel?: number;
    /** Desk `ControlLink`: bypasses User Permission filters on link search when set. */
    ignore_user_permissions?: boolean | FrappeBool;
    /** Frappe v16 field masking: masks value for roles whose DocPerm has `mask: 1`. */
    mask?: boolean | FrappeBool;
    precision?: string;
    /** Dotted `link_field.source_field` this value auto-populates from. */
    fetch_from?: string;
    idx?: number;
    columns?: number;
    allow_on_submit?: 0 | 1;
    collapsible?: 0 | 1;
    /** Seam for 3B's `frm.set_query` shim — carried as a FieldDispatcher-merged override. */
    link_filters?: unknown;
    /** Desk `ControlLink`: hides the "Create a new ..." action in Link dropdowns when set. */
    only_select?: boolean | FrappeBool;
    /** Desk `QuickEntryForm`: includes this field in the Quick Entry dialog even if optional. */
    allow_in_quick_entry?: boolean | FrappeBool;
    /** Computed/virtual field excluded from Quick Entry inputs. */
    is_virtual?: boolean | FrappeBool;
}

export interface DocTypeMeta {
    name: string;
    module: string;
    fields: DocField[];
    title_field?: string;
    search_fields?: string[];
    sort_field?: string;
    sort_order?: 'ASC' | 'DESC';
    is_submittable?: boolean;
    is_tree?: boolean;
    issingle?: boolean | FrappeBool;
    /** True/1 when the DocType is a Virtual DocType (backed by controller hooks rather than a SQL table). */
    is_virtual?: boolean | FrappeBool;
    /** Desk hides Save/Menu toolbar when 1 (e.g. read-only report singles like System Health Report). */
    hide_toolbar?: boolean | FrappeBool;
    /** DocType permission rows returned by `getdoctype` / `DocType` metadata. */
    permissions?: {
        role?: string;
        read?: FrappeBool | boolean;
        write?: FrappeBool | boolean;
        create?: FrappeBool | boolean;
        delete?: FrappeBool | boolean;
        print?: FrappeBool | boolean;
    }[];
    /** Frappe's "User cannot create" flag (`in_create: 1` hides "New <DocType>" in list and link dropdowns). */
    in_create?: boolean | FrappeBool;
    track_changes?: boolean;
    /** Maximum number of file attachments permitted on a record (`0` / unset = unlimited). */
    max_attachments?: number;
    /** When 1, newly uploaded document attachments default to public (`/files/...`) instead of private. */
    make_attachments_public?: boolean | FrappeBool;
    /** When 1, attached files on submitted documents cannot be deleted. */
    protect_attached_files?: boolean | FrappeBool;
    /** Gates whether a Data Import can target this doctype at all — checked server-side too. */
    allow_import?: FrappeBool;
    /** Desk `QuickEntryForm`: 1 enables the compact Quick Entry modal when creating new records. */
    quick_entry?: boolean | FrappeBool;
    /** Frappe naming rule (`prompt`, `field:<fieldname>`, `naming_series:`, `hash`, etc.). */
    autoname?: string;
    /** Frappe v14+ human-readable naming rule (`Set by user`, `By fieldname`, `By "Naming Series" field`, etc.). */
    naming_rule?: string;
    /** "DocType State" rows — the authoritative colour for a `status` value in list/quick-list
     *  indicators (frappe.get_indicator). Often empty: many doctypes colour status from an app
     *  bundle's listview_settings instead, which a standalone client can't load. */
    states?: { title: string; color?: string }[];
    /** Compiled Form client script bundle returned by `desk.form.load.getdoctype`. */
    __js?: string;
    /** Compiled Custom Client Scripts (`Client Script` DocType, Form view) returned by `getdoctype`. */
    __custom_js?: string;
    /** Compiled List client script (`<doctype>_list.js`) returned by `getdoctype`. */
    __list_js?: string;
    /** Compiled Custom Client Scripts (List view) returned by `getdoctype`. */
    __custom_list_js?: string;
    /** Compiled Calendar client script (`<doctype>_calendar.js`) returned by `getdoctype`. */
    __calendar_js?: string;
    /** Compiled Kanban client script returned by `getdoctype`. */
    __kanban_js?: string;
    /** Compiled Tree client script returned by `getdoctype`. */
    __tree_js?: string;
    /** Compiled per-DocType CSS returned by `getdoctype`. */
    __css?: string;
}

export interface Document {
    name: string;
    doctype: string;
    docstatus?: 0 | 1 | 2;
    creation?: string;
    modified?: string;
    modified_by?: string;
    owner?: string;
    [key: string]: unknown;
}

/** One row of `docinfo.attachments` returned by `frappe.desk.form.load.getdoc` (`File` DocType). */
export interface DocAttachment {
    name: string;
    file_name?: string;
    file_url?: string;
    file_type?: string;
    file_size?: number;
    is_private?: FrappeBool | boolean;
    attached_to_field?: string | null;
    folder?: string;
    [key: string]: unknown;
}

/**
 * `getdoc`'s sidebar payload. Shape verified against a live container (frappe 17.0.0-dev), not
 * assumed — see src/test/fixtures/frappe/getdoc-existing-response.json. Richer than the original
 * sketch: Frappe's docinfo carries several log arrays beyond comments/attachments/assignments.
 */
export interface DocInfo {
    /** Per-user RESOLVED permissions for this document — not the DocType's configured DocPerm rows. */
    permissions?: ResolvedDocPermissions;
    comments?: Record<string, unknown>[];
    communications?: unknown[];
    versions?: unknown[];
    attachments?: DocAttachment[];
    assignments?: string[];
    /** Frappe emits a comma-separated STRING, not string[]. */
    tags?: string;
    shared?: unknown[];
    user_info?: Record<string, { fullname?: string; image?: string | null; name?: string; email?: string; time_zone?: string }>;
    assignment_logs?: unknown[];
    attachment_logs?: unknown[];
    info_logs?: unknown[];
    like_logs?: unknown[];
    workflow_logs?: unknown[];
    automated_messages?: unknown[];
    views?: unknown[];
    additional_timeline_content?: unknown[];
    milestones?: unknown[];
    is_document_followed?: boolean | null;
    document_email?: string | null;
}
