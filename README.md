# Vyogo Desk for Frappe (`vyogodesk-frappe`)

A modern, metadata-driven **React + shadcn/ui replacement for Frappe Desk** — usable both standalone and as an extensible library platform for vertical Frappe / ERPNext applications.

Unlike simple API wrappers, `vyogodesk-frappe` implements an **SMVC (Smart Model-View-Controller)** architecture on the frontend, dynamically reading Frappe DocType metadata, Frappe v16 Sidebars & Desktop Icons, Dashboards, Script Reports, and Client Scripts — while letting downstream apps override individual DocTypes, navigation, branding, login flows, and design tokens without forking core code.

<p align="center">
  <img src="docs/screenshots/vyogo-desk-demo.gif" alt="Vyogo Desk for Frappe live walkthrough" width="100%" />
</p>

> Prefer HD video? See [`docs/screenshots/vyogo-desk-demo.mp4`](docs/screenshots/vyogo-desk-demo.mp4).

---

## Screenshots

### My Day, Dashboards & Live Charts (Light & Dark Mode)

| My Day Personal Dashboard (`/my-day`) | Accounts Dashboard (Light) |
| :---: | :---: |
| ![My Day Personal Dashboard](docs/screenshots/15-my-day.png) | ![Accounts Dashboard Light](docs/screenshots/01-dashboard-accounts-light.png) |

| Accounts Dashboard (Dark) | Monthly Trends & Ageing Donuts |
| :---: | :---: |
| ![Accounts Dashboard Dark](docs/screenshots/03-dashboard-accounts-dark.png) | ![Accounts Charts & Ageing Donuts](docs/screenshots/02-dashboard-accounts-charts.png) |

| Project Summary Stacked Bars | Accounting Workspace & Sidebar |
| :---: | :---: |
| ![Project Dashboard](docs/screenshots/04-dashboard-project.png) | ![Accounting Workspace](docs/screenshots/05-workspace-accounting.png) |

### Workspaces, Desktop Apps & Views

| Desktop App Launcher (`/desktop`) | List View (shadcn DataTable) |
| :---: | :---: |
| ![Desktop App Launcher](docs/screenshots/06-desktop-apps.png) | ![Sales Invoice List](docs/screenshots/07-list-sales-invoice.png) |

| Form View & Desk-Parity Header | Task Kanban Board |
| :---: | :---: |
| ![Sales Invoice Form & Desk Header](docs/screenshots/08-form-sales-invoice.png) | ![Task Kanban Board](docs/screenshots/09-kanban-tasks.png) |

| Card Layout View (`CardView` + `DocumentCard`, `?view=cards`) |
| :---: |
| ![SmartList Card Layout View](docs/screenshots/21-card-view.png) |

| Script Reports (Compact Filter Bar) | System Health Report |
| :---: | :---: |
| ![General Ledger Report](docs/screenshots/10-report-general-ledger.png) | ![System Health Report](docs/screenshots/11-system-health-report.png) |

### Multi-Step Form Wizards, Sheet & Gantt Views, and Field Permissions

| Multi-Step Form Wizard (Auto from Tabs / Custom Steps) | Field Allowlists, `permlevel` & v16 Masking |
| :---: | :---: |
| ![Multi-Step Form Wizard](docs/screenshots/16-form-wizard.png) | ![Field Allowlists and Permission Enforcement](docs/screenshots/19-form-allowlist-permissions.png) |

| Spreadsheet-Grade Sheet View (`EditableGrid`) | Interactive Gantt View (`GanttChart` + CPM) |
| :---: | :---: |
| ![SmartList Sheet View](docs/screenshots/17-sheet-view.png) | ![SmartList Gantt View](docs/screenshots/18-gantt-view.png) |

### Diagnostics, Keyboard Navigation & AI

| Command Palette (`⌘K`) | Dockable AI Assistant (`⌘J`) |
| :---: | :---: |
| ![Command Palette](docs/screenshots/12-command-palette.png) | ![AI Assistant Panel](docs/screenshots/13-ai-assistant.png) |

| A2UI Generative UI & Live Form Prefill (`FrappeDraftPreview`, Page Context & Model Selector) |
| :---: |
| ![A2UI AI Assistant and Live Form Prefill](docs/screenshots/22-a2ui-ai-assistant.png) |

| Login (`login-04` + Social Login) | Built-in `User` Profile & Account Settings |
| :---: | :---: |
| ![Login Screen](docs/screenshots/14-login.png) | ![User Profile Renderer](docs/screenshots/20-user-profile.png) |

---

## Core Capabilities

- **Metadata-Driven Desk Views & Built-in High-Craft Renderers:** `SmartForm` (with Desk-parity child-table column & `GridView` width resolution, full Frappe Document Naming support, and optional multi-step **`FormWizard`** mode), `SmartList` (List / **`CardView`** / `KanbanView` / `CalendarView` / **`SheetView`** / **`GanttView`** switcher, shared server-side filters, date ranges, and submittable tabs), built-in **`UserProfileForm`** for the `User` DocType (shadcn Profile Hero, avatar upload, searchable Role Matrix, API Keys, self-service permission gating, and Standard Form toggle), `SingleDocType` (including read-only/virtual singles), `ReportRunner`, `PrintPreview`, `WorkspaceDashboard`, `DashboardView`, `DesktopView` (Frappe v16 Desktop App Icons), and `SystemHealthReportView`.
- **Native Multi-Step Form Wizards & Field/Column Allowlists:** Break large DocTypes into guided steps automatically from Frappe Tabs/Sections or via explicit custom steps (`host.forms.configureWizard` / base-app `host.shell.configure({ formWizard })` / `<SmartForm wizard />`), with per-step validation, mandatory-field safety nets, and a **Wizard ↔ Full Form** toggle. Clients can also define focused field/column allowlists (`host.forms.setVisibleFields`, `host.lists.setVisibleColumns`) that skip unrequested optional fields while always preserving static (`reqd`) and dynamic (`mandatory_depends_on`) mandatory fields.
- **Role, `permlevel` & Frappe v16 Mask Enforcement:** Enforces Frappe `User Permission` row isolation, `permlevel >= 1` field hiding and read-only locking across forms, child tables, lists, and sheets, Frappe v16 field masking (`DocField.mask` / `DocPerm.mask`), `docinfo.permissions` toolbar gating (`Update`, `Submit`, `Cancel`, `Amend`, `Delete`, `Print`), and `ignore_user_permissions` on Link searches.
- **Theme-Driven Charts & Dashboards:** Dedicated `/dashboard/:name` page mirroring Frappe Desk (`get_permitted_cards`, `get_permitted_charts`, Dashboard Switcher, Refresh All) powered by Recharts + shadcn CSS chart tokens (`--chart-1`..`--chart-8`) that automatically adapt between light and dark themes.
- **Frappe Client Script & Desk Compatibility:** Runs Frappe `Client Script` records (Form + List views), `frappe.ui.form.on`, `frm.set_query`, `frappe.call`, `frappe.set_route`, child-table hooks, and bundled Desk runtime APIs cleanly inside React.
- **Keyboard-First & AI-Ready:** Global `⌘K` Command Palette, retained workspace context across sidebar navigation, a switchable/dockable AI Assistant (`hidden` / `panel` / `sidebar` / `floating`, `⌘J`), Google **A2UI v1.0** generative UI surfaces (`FrappeKpiGrid`, `FrappeChartCard`, `FrappeDataTable`, `FrappeDocCard`, `FrappeDraftPreview`, `tool_confirm`), and deterministic mocked-LLM Playwright E2E tests (`e2e/a2ui-ai-chat.spec.ts` + `e2e/helpers/mockFrappeAi.ts`).
- **Reactive Extension Platform (`ExtensionHost`):** Override DocType Forms/Lists/Prints, set per-DocType default view policies (`default` / `readonly` / `hidden`), register custom field renderers, routes, form buttons & slots, list bulk/row actions, `⌘K` commands, workspace widgets, client script hooks, and shell branding/login/theme.
- **Library Consumption:** Consumed directly by downstream Vite + Tailwind repos via package exports (`vyogodesk-frappe`, `/sdk`, `/ui`, `/styles.css`, `/themes/*.css`, `/tailwind-preset`, `/vite`). See [`examples/extension-starter/`](examples/extension-starter/).
- **Design Tokens & Theming:** Full CSS variable token system (light default + dark mode, shadcn base palette, status tones, Frappe Desk indicator palette, comfortable/compact density, `--font-sans`) with optional presets (`themes/blue.css`, `themes/compact.css`) and a CI check (`npm run lint:colors`) blocking hardcoded palette classes outside `components/ui`.
- **Flexible Deployment & Auth:** Supports runtime `/config.json` (`backendUrl`, `lockBackendUrl`), same-origin reverse-proxy/Kong deployments, cookie-first sessions (`AuthContext.establishSession` for social/SSO/custom auth), and rootless Podman `Containerfile` builds.

---

## Tech Stack

- **React 19** + **TypeScript 5** (strict mode) + **Vite 8**
- **shadcn/ui** + **Radix UI** primitives + **Tailwind CSS 3** + **Lucide React**
- **TanStack Query** & **TanStack Table**, **Zustand**, **Recharts**, **cmdk**
- **Vitest** + **Testing Library** + **MSW** (unit/integration) and **Playwright** (live-bench E2E)

---

## Documentation

- [**Extending `vyogodesk-frappe`**](docs/extensions.md) — `createFrappeApp`, `defineExtension`, every `host.*` API, `allowShell` security boundary, `establishSession`, runtime config, and Podman builds.
- [**Theming & Design Tokens**](docs/theming.md) — Complete CSS token reference, `shell.theme` (`cssVars`, `darkCssVars`, `density`, `radius`, `fontFamily`), presets, shadcn themes, and dark mode.
- [**Running Against a Live Bench**](docs/agent-rules/run-against-bench.md) — Booting an SNE Frappe container and verifying CORS/CSRF/E2E locally.
- [**Frappe API Notes**](docs/agent-rules/frappe-api.md) — Verified Frappe RPC shapes, CSRF handling, and error parsing.
- [**Baselines**](docs/BASELINE.md) — Recorded typecheck, lint-ratchet, test, and E2E milestones.
- [**Extension Starter Template**](examples/extension-starter/) — Minimal downstream app consuming `vyogodesk-frappe` with its own `Containerfile`.

---

## Getting Started (Standalone Desk)

### Option A: Zero-Build Live ERPNext v16 Stack (Podman Compose)

Spin up both Frappe/ERPNext v16 (`http://localhost:8000`) and Vyogo Desk (`http://localhost:5173`) in one command:

```bash
git clone https://github.com/vyogotech/vyogodesk-frappe.git
cd vyogodesk-frappe

podman compose up
```

Then open **http://localhost:5173** and sign in with `Administrator` / `admin`.

### Option B: Local Node.js Dev Server

**Prerequisites:** Node.js 22+ and a running Frappe instance (see [Running Against a Live Bench](docs/agent-rules/run-against-bench.md)).

```bash
git clone https://github.com/vyogotech/vyogodesk-frappe.git
cd vyogodesk-frappe

npm ci
npm run dev
```

Vite serves the app at **http://localhost:5173** and proxies `/api`, `/assets`, `/files` to `VITE_BACKEND_PROXY_TARGET` (default `http://localhost:8000`) and `/socket.io` to `VITE_SOCKETIO_PROXY_TARGET` (default `http://localhost:9000`).

For production or cross-origin deployments, configure `/config.json` (or `VITE_BACKEND_URL` / `VITE_LOCK_BACKEND_URL`):

```json
{
  "backendUrl": "https://erp.acme.com",
  "lockBackendUrl": true
}
```

### Container Build & Prebuilt GHCR Image (Podman)

```bash
# Pull prebuilt image from GitHub Container Registry
podman run --rm -p 8080:8080 \
  -e BACKEND_URL="" \
  -e LOCK_BACKEND_URL="true" \
  ghcr.io/vyogotech/vyogodesk-frappe:0.7.1

# Or build locally
podman build -f Containerfile -t vyogodesk-frappe:latest .
```

### Installing as an npm Package (GitHub Packages or Git Tag)

```bash
# Option 1: GitHub Packages npm registry (add @vyogotech:registry=https://npm.pkg.github.com to .npmrc)
npm install @vyogotech/vyogodesk-frappe@^0.7.1
# Or alias as `vyogodesk-frappe` for zero import changes:
npm install vyogodesk-frappe@npm:@vyogotech/vyogodesk-frappe@^0.7.1

# Option 2: Direct git tag (no npm registry auth needed)
npm install github:vyogotech/vyogodesk-frappe#v0.7.1
```

---

## Building a Branded App on Top of `vyogodesk-frappe`

Create a downstream repo (see [`examples/extension-starter/`](examples/extension-starter/)) that depends on `vyogodesk-frappe` and passes your bundled extension(s) to `createFrappeApp`:

```tsx
// src/extension.tsx
import { defineExtension } from 'vyogodesk-frappe/sdk';

export const myExtension = defineExtension({
  name: 'acme-ops',
  apiVersion: '1.0',
  setup(host) {
    host.shell.configure({
      brand: { name: 'Acme Ops' },
      homeRoute: '/overview',
      rail: 'hidden',
      theme: {
        cssVars: { primary: '221 83% 53%', ring: '221 83% 53%' },
        density: 'compact',
      },
      // Optional: enable guided multi-step wizards automatically on large new forms
      formWizard: {
        enabled: true,
        mode: 'new-only',
        minSteps: 3,
      },
    });

    // Focused field/column allowlists (mandatory fields are always preserved automatically)
    host.forms.setVisibleFields('Project', ['project_name', 'project_type', 'expected_start_date', 'expected_end_date']);
    host.lists.setVisibleColumns('Project', ['project_name', 'status', 'percent_complete', 'estimated_costing']);

    // Or define custom wizard steps for a specific DocType
    host.forms.configureWizard('Project', {
      mode: 'new-only',
      steps: [
        { id: 'basics', title: 'Project Basics', fields: ['project_name', 'project_type', 'company'] },
        { id: 'schedule', title: 'Schedule', tabs: ['Schedule & Dates'] },
        { id: 'costing', title: 'Costing', fields: ['estimated_costing', 'cost_center'] },
      ],
    });

    host.doctypes.registerList('Sales Invoice', MyInvoiceList);
    host.doctypes.registerForm('Sales Invoice', MyInvoiceForm);
  },
});
```

```ts
// src/main.tsx
import 'vyogodesk-frappe/styles.css';
import { createFrappeApp } from 'vyogodesk-frappe';
import { myExtension } from './extension';

void createFrappeApp({ extensions: [myExtension] });
```

Any DocType without a custom registration automatically falls back to Desk's `SmartList`, `SmartForm`, `SingleDocType`, and `PrintPreview` (unless restricted via `host.doctypes.setDefaultView(doctype, 'hidden' | 'readonly')`).

---

## Checks & Scripts

```bash
npm run typecheck         # Strict TypeScript check (tsconfig.app.json)
npm run lint              # ESLint report
npm run lint:any-ratchet  # Enforced ceiling on ESLint errors / explicit any
npm run lint:colors       # Blocks hardcoded Tailwind palette classes outside components/ui
npm test                  # Vitest unit & conformance suite
npm run build             # Production Vite bundle
npm run e2e               # Playwright live-bench E2E suite
```

---

## Architecture Overview

```text
src/
├── index.ts                 # Public library entry (createFrappeApp, FrappeApp)
├── sdk/index.ts             # Extension author SDK (defineExtension, hooks, types)
├── ui.ts                    # Exported SMVC views, StatusBadge, and shadcn primitives
├── themes/                  # Optional CSS theme presets (blue.css, compact.css)
├── core/
│   ├── registry/            # Subscribable registries (DocType, Field, Nav, Route, Form, List, Command, Widget, Script, Shell)
│   └── types/               # Strict Frappe & framework TypeScript contracts
├── controllers/             # FormController & ListController (SMVC)
├── views/                   # SmartForm, SmartList, SingleDocType, FieldRenderers
├── components/              # App shell, WorkspaceDashboard, DashboardView, DesktopView, SystemHealthReportView, PrintPreview, ReportRunner, shadcn/ui
├── contexts/                # AuthContext (establishSession, cookie-first auth), CommandContext
├── hooks/                   # useRegistry, useShellConfig, useNavRegistry, useWorkspaces, useDesktopIcons, controllers
└── lib/                     # FrappeClient, DeskRuntime, Client Scripts, runtime config, TanStack Query hooks, indicator/theme helpers
```

---

## Contributing & License

PRs are welcome! Please run `npm run typecheck`, `npm run lint:any-ratchet`, `npm run lint:colors`, `npm test`, and `npm run build` before opening a pull request.

MIT © [Vyogo Technologies](https://github.com/vyogotech)
