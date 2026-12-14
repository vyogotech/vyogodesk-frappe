# Extending `vyogodesk-frappe`

`vyogodesk-frappe` can be deployed standalone as a general-purpose Frappe Desk UI or consumed as a library dependency by downstream vertical applications (customer portals, operations consoles, branded suites) without forking core code.

---

## Architecture & Package Entrypoints

`package.json` exposes seven entrypoints:

| Import path | Purpose |
| --- | --- |
| `vyogodesk-frappe` | `createFrappeApp`, `FrappeApp`, `bootstrapFrappeApp`, and core option/extension types |
| `vyogodesk-frappe/sdk` | `defineExtension`, `ExtensionHost`, registry/DocType types, `ListFilter`, view-config resolvers (`resolveKanbanConfig`, `resolveCalendarConfig`, `getFilterableFields`, `getPrimaryDateFilterField`), `useAuth`, `useShellConfig`, `getFrappeClient`, `getRuntimeConfig`, TanStack Query hooks (`useList`, `useDoc`, `useMeta`, `useSaveDoc`, `useDeleteDoc`, `qk`) |
| `vyogodesk-frappe/ui` | SMVC views (`SmartList`, `SmartForm`, `FormWizard`, `UserProfileForm`, `SingleDocType`, `CalendarView`, `KanbanView`, `SheetView`, `GanttView`, `PrintPreview`, `ReportRunner`, `WorkspaceDashboard`, `ExtensionErrorBoundary`), token-driven `StatusBadge` + `indicatorClasses` / `docstatusTone`, date pickers (`DatePicker`, `DateTimePicker`, `DateRangePicker`, `Calendar`), `Popover`, and shared shadcn/ui primitives |
| `vyogodesk-frappe/styles.css` | Base Tailwind directives and design tokens (`--primary`, `--success`/`--warning`/`--info`, `--indicator-*`, density, `--font-sans`, `.dark` tokens) — see [theming.md](./theming.md) |
| `vyogodesk-frappe/themes/*.css` | Optional theme presets (`blue.css`, `compact.css`), imported after `styles.css` |
| `vyogodesk-frappe/tailwind-preset` | `frappeTailwindPreset` for consumer `tailwind.config.ts` |
| `vyogodesk-frappe/vite` | `createFrappeViteConfig` for consumer `vite.config.ts` (plain ESM JS so Node can load it from `node_modules`) |

See [`examples/extension-starter/`](../examples/extension-starter/) for a complete minimal downstream project.

---

## Bootstrapping with `createFrappeApp`

Call `createFrappeApp` in your application's `src/main.tsx`:

```ts
import './index.css';
import { createFrappeApp } from 'vyogodesk-frappe';
import { myExtension } from './extension';

void createFrappeApp({
  extensions: [myExtension],
  // Optional compile-time override (runtime /config.json is loaded first if omitted)
  // config: { backendUrl: 'https://erp.acme.com', lockBackendUrl: true },
});
```

### Boot sequence (`bootstrapFrappeApp`)

1. Applies `options.config` via `setRuntimeConfig(...)` if provided.
2. Fetches `/config.json` (`loadRuntimeConfig()`), falling back to `VITE_BACKEND_URL` / `VITE_LOCK_BACKEND_URL`.
3. Initializes `FrappeAPI` and `FrappeClient` with `config.backendUrl` and `{ persist: !config.lockBackendUrl }`.
4. Initializes core registries and default field renderers (`initializeFramework()`).
5. Installs bundled `options.extensions` via `installBundledExtensions(...)` (`allowShell: true`) **before** mounting `<FrappeApp />`.

---

## Defining an Extension (`defineExtension`)

Every extension exports a definition created with `defineExtension`:

```ts
import { defineExtension, type ExtensionHost } from 'vyogodesk-frappe/sdk';

export const myExtension = defineExtension({
  name: 'my-extension',
  apiVersion: '1.0',
  setup(host: ExtensionHost) {
    // Register customizations on `host`
  },
});
```

- `apiVersion` is checked against the host's supported major version (`1.x`). A mismatch logs a clear error and skips installing that extension without crashing the rest of the app.
- Errors thrown inside `setup(host)` are caught and isolated so the core UI continues rendering.

---

## `ExtensionHost` (`host.*`) API Reference

### `host.doctypes`
Customize DocType views or default access mode:
- `registerForm(doctype, Component)` — Replace `SmartForm` for `doctype`. Props: `{ doctype, name?, onClose? }`.
- `registerList(doctype, Component)` — Replace `SmartList` for `doctype`. Props: `{ doctype }`.
- `registerPrint(doctype, Component)` — Replace `PrintPreview` for `doctype`. Props: `{ doctype, name }`.
- `setDefaultView(doctype, mode)` — Set `'default' | 'readonly' | 'hidden'` for a DocType (`readonly` locks forms from editing; `hidden` hides the DocType from built-in navigation/views). Returns an unsubscribe function.

### `host.fields`
Register or override field renderers (`FieldRenderer<T>`):
- `register(fieldType, renderer)` — Register a renderer for a Frappe fieldtype (or custom type).
- `registerOverride(doctype, fieldname, renderer)` — Override a single field on a specific DocType.

### `host.nav`
Inject links/slots or replace navigation panes (overrides resolve most-specific-first: `panelFor(workspace) -> panel -> built-in`):
- `addItem(item)` — Add a `NavItem` (`{ label, route, icon?, workspace?, section?, roles? }`). Returns an unsubscribe function.
- `addSlot(slot, node)` — Inject a React node into `'rail-top' | 'rail-bottom' | 'panel-header' | 'panel-footer'`.
- `registerRail(Component)` — Replace the left `WorkspaceRail`.
- `registerPanel(Component)` — Replace the sidebar panel globally.
- `registerPanelFor(workspace, Component)` — Replace the sidebar panel for a single workspace.

### `host.routes`
- `add({ path, element })` — Register a React Router route wrapped in `ExtensionErrorBoundary`. If `path` matches a built-in route (for example `/files` or `/dashboard`), the extension route replaces the built-in route. All other extension routes match before the catch-all `*` route. Returns an unsubscribe function.

### `host.reports`
Replace Frappe report views at `/reports/:reportName` with layered precedence (`register(reportName)` -> `registerDefault()` -> built-in `ReportRunner`):
- `register(reportName, Component)` — Replace a specific Frappe Report (for example `'General Ledger'`). Props: `{ reportName }`. Returns an unsubscribe function.
- `registerDefault(Component)` — Replace the fallback report view for every report without a per-report override. Override components can compose `<ReportRunner reportName={reportName} />` from `vyogodesk-frappe/ui` without recursion. Returns an unsubscribe function.

### `host.pages`
Register custom views for named Frappe `Page` links (`/page/:pageName`) or replace built-in pages:
- `register(pageName, Component)` — Register a view for a Frappe `Page` name (for example `'point-of-sale'`). Props: `{ pageName, params }`. Registered pages activate matching `link_type: "Page"` items in sidebars, workspace cards, shortcuts, and desktop icons. Returns an unsubscribe function.
- `registerDefault(Component)` — Register a fallback view for any `/page/:pageName` route without a specific registration. Returns an unsubscribe function.
- `registerBuiltIn(pageId, Component)` — Replace a built-in page (`'desktop' | 'my-day' | 'dashboard' | 'workspace' | 'files' | 'not-found'`) inside `ExtensionErrorBoundary`. Props: `{ pageName, params }`. Returns an unsubscribe function.

### `host.forms`
- `addButton(doctype, { label, onClick, group?, condition? })` — Add an action button to `SmartForm`'s toolbar.
- `addSlot(doctype, slot, content)` — Inject custom UI into `'before-fields' | 'after-fields' | 'sidebar' | 'tab:<name>'`.
- `registerAttachments(Component)` / `registerAttachmentsFor(doctype, Component)` — Replace the built-in `DocumentAttachments` panel globally or for a single DocType (layered precedence: `for(doctype) -> global -> built-in`).
- `registerSidebar(Component)` / `registerSidebarFor(doctype, Component)` — Replace the built-in `DocInfoSidebar` (Activity & Attachments) globally or for a single DocType.
- `setVisibleFields(doctype, fieldnames)` — Define an explicit allowlist of fieldnames to display on `SmartForm` (also available as `<SmartForm visibleFields={...} />`). Optional fields outside the list are skipped and empty sections/tabs are pruned, while effectively mandatory fields (`reqd` or dynamic `mandatory_depends_on`) are always preserved so saves are never blocked. Returns an unsubscribe function.
- `configureWizard(doctype, config)` — Enable or customize multi-step `FormWizard` mode for a DocType (also available as `<SmartForm wizard={...} />`). Supports `mode: 'new-only' | 'always' | 'never'`, auto-splitting by Frappe Tabs or Sections (`autoSplitBy: 'tabs' | 'sections'`), explicit `steps` (`{ id, title, description?, fields?, tabs?, condition?, nextLabel? }`), per-step validation (`validateOnNext`), `allowSwitchToFullForm`, and `unassignedMandatory: 'last-step' | 'extra-step'` safety net. Returns an unsubscribe function.

### `host.lists`
- `addBulkAction(doctype, { label, onClick, condition? })` — Add a bulk action for selected row names in `SmartList`.
- `addRowAction(doctype, { label, onClick })` — Add a per-row action in `SmartList`.
- `setVisibleColumns(doctype, columns)` — Define an explicit allowlist and column order for `SmartList` (also available as `<SmartList columns={...} />`). Restricts both rendered columns and `frappe.desk.reportview.get` fetched fields while respecting `permlevel` rules. Returns an unsubscribe function.
- Built-in `SmartList` also provides a List / Kanban / Calendar / Sheet / Gantt view switcher, shared server-side field & date-range filters (`DateRangePicker` + filter popover), and `All` / `Drafts` / `Submitted` / `Cancelled` tabs for submittable DocTypes.

### `host.commands`
- `add({ label, onRun, group?, icon?, shortcut? })` — Add an entry to the `⌘K` Command Palette.

### `host.widgets`
- `register(type, Component)` — Register a custom Workspace dashboard widget type.

### `host.scripts`
- `on(doctype, hooks)` — Register typed Frappe-style client script hooks (`onload`, `refresh`, `validate`, `before_save`, `after_save`, and field-change handlers).

### `host.shell` *(bundled extensions only)*
Configure app-shell branding, layout, login UI, header/user menu slots, and CSS tokens:

```ts
host.shell.configure({
  brand: { name: 'Acme Ops', subtitle: 'Operations', logo: <MyLogo /> },
  homeRoute: '/app/overview',
  rail: 'hidden', // 'workspaces' | 'hidden'
  aiChatBar: false,
  showWorkspaceExtras: false,
  LoginComponent: MyCustomLogin,
  headerActions: [<HelpButton key="help" />],
  userMenuItems: [{ label: 'Settings', onClick: () => {} }],
  theme: {
    cssVars: { '--primary': '221 83% 53%', '--primary-foreground': '0 0% 100%' },
    darkCssVars: { '--primary': '217 91% 60%' },
    fontFamily: 'Inter, sans-serif',
    density: 'compact', // 'comfortable' (default) | 'compact'
    radius: '0.375rem',
  },
  formWizard: {
    enabled: true, // auto-enable multi-step wizard on large forms app-wide
    mode: 'new-only', // 'new-only' | 'always'
    minSteps: 3, // minimum tabs/sections required before activating
    autoSplitBy: 'tabs', // 'tabs' (falls back to sections) | 'sections'
    allowSwitchToFullForm: true,
    validateOnNext: true,
  },
});
```

See [theming.md](./theming.md) for the full token reference, presets, and dark mode.

---

## Security Boundary: `allowShell` (Bundled vs. Runtime Extensions)

`vyogodesk-frappe` supports two extension trust levels:

1. **Bundled extensions** (`createFrappeApp({ extensions })` / `installBundledExtensions`) are compiled into your deployment bundle and installed with `allowShell: true`. They may call `host.shell.configure(...)` to customize branding, theme variables, navigation layout, and `LoginComponent`.
2. **Runtime extensions** (`discoverAndInstallExtensions` / `installExtension` loaded dynamically from Frappe bench assets after login) are installed with `allowShell: false` (default). Calls to `host.shell.configure(...)` from runtime extensions are ignored with a console warning so untrusted or dynamic bench apps cannot hijack the login screen, branding, or theme.

---

## Custom Login Flows & `AuthContext.establishSession`

When supplying a custom `LoginComponent` via `host.shell.configure({ LoginComponent })`, standard username/password logins can call `useAuth().login(username, password, backendUrl?)`.

For OAuth/OIDC, OTP, magic-link, or custom token-exchange backends that set the Frappe `sid` session cookie via a custom endpoint, use `establishSession(exchange)`:

```tsx
import { useAuth, getFrappeClient } from 'vyogodesk-frappe/sdk';

export function CustomOAuthLogin() {
  const { establishSession } = useAuth();

  const handleOtpVerify = async (code: string) => {
    await establishSession(async () => {
      await getFrappeClient().call('my_app.auth.verify_otp', { code });
    });
  };
  // ...
}
```

`establishSession` executes your `exchange` callback, synchronizes the active backend URL, and calls `checkAuth({ force: true })` to verify the authenticated Frappe user and trigger runtime extension discovery.

---

## Runtime Configuration (`backendUrl` & `lockBackendUrl`)

Runtime configuration is resolved in the following order (later wins):

1. Build-time Vite defaults: `VITE_BACKEND_URL` and `VITE_LOCK_BACKEND_URL`
2. Runtime `/config.json` fetched at boot with `cache: 'no-store'`:
   ```json
   {
     "backendUrl": "https://erp.acme.com",
     "lockBackendUrl": true
   }
   ```
3. Programmatic override passed to `createFrappeApp({ config })` / `setRuntimeConfig(...)`

When `lockBackendUrl: true`:
- `LoginForm` hides the **Instance URL** input.
- `AuthProvider` ignores any previously saved `localStorage` URL (`frappe_canvas_erpnext_url`).

### Same-Origin Deployment Behind Kong / Reverse Proxy

When the UI and Frappe backend are served under the **same origin** (for example, behind Kong, Nginx, or Traefik routing `/api`, `/assets`, `/files`, and `/socket.io` to Frappe and `/` to the `vyogodesk-frappe` container):

- Set `BACKEND_URL=""` (empty string)
- Set `LOCK_BACKEND_URL=true`

All API requests issue relative paths (`/api/method/...`), inheriting the browser origin and sharing first-party session/CSRF cookies with zero CORS configuration.

---

## Container Builds with Podman

Always use `podman` (never `docker`).

### Base Desk Containerfile

From the `vyogodesk-frappe` repository root:

```sh
podman build -f Containerfile -t vyogodesk-frappe:latest .
podman run --rm -p 8080:8080 \
  -e BACKEND_URL="https://erp.acme.com" \
  -e LOCK_BACKEND_URL="true" \
  vyogodesk-frappe:latest
```

### Downstream Extension Starter Containerfile

From `examples/extension-starter/` (or your downstream repo):

```sh
podman build -f Containerfile -t acme-ops-ui:latest .
podman run --rm -p 8080:8080 \
  -e BACKEND_URL="" \
  -e LOCK_BACKEND_URL="true" \
  acme-ops-ui:latest
```

Both images run rootless on unprivileged nginx port `8080` and generate `/usr/share/nginx/html/config.json` at container startup via `/docker-entrypoint.d/40-frappe-config.sh`.
