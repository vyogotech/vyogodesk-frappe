# frappe-react-ui

A modern, metadata-driven **React replacement for Frappe Desk** — usable both standalone and as an extensible library platform for vertical Frappe applications.

Unlike simple API wrappers, `frappe-react-ui` implements an **SMVC (Smart Model-View-Controller)** architecture on the frontend, dynamically reading Frappe DocType metadata to render forms, lists, Single DocTypes, reports, print previews, and workspace dashboards — while letting downstream apps override individual DocTypes, navigation, branding, login flows, and design tokens without forking core code.

---

## Core Capabilities

- **Metadata-Driven Desk Views:** `SmartForm`, `SmartList` (with List / `KanbanView` / `CalendarView` switcher, `/doctype/:doctype/{kanban,calendar}` routes, shared server-side field & date-range filters, and submittable status tabs), `SingleDocType`, `ReportRunner`, `PrintPreview`, and `WorkspaceDashboard` render dynamically from Frappe metadata, with real `reportview.get`, `getdoc`, `savedocs`, `search_link`, and Data Import/Export support.
- **Reusable Date & View Primitives:** Exports `DatePicker`, `DateTimePicker`, `DateRangePicker`, `Calendar`, `Popover`, `CalendarView`, and `KanbanView` from `frappe-react-ui/ui`, plus view-config and filter helpers from `frappe-react-ui/sdk`.
- **Reactive Extension Platform (`ExtensionHost`):** Override DocType Forms/Lists/Prints, set per-DocType default view policies (`default` / `readonly` / `hidden`), register custom field renderers, routes, form buttons & slots, list bulk/row actions, `⌘K` commands, workspace widgets, client script hooks, and shell branding/login/theme.
- **Library Consumption:** Consumed directly by downstream Vite + Tailwind repos via package exports (`frappe-react-ui`, `/sdk`, `/ui`, `/styles.css`, `/themes/*.css`, `/tailwind-preset`, `/vite`). See [`examples/extension-starter/`](examples/extension-starter/).
- **Design Tokens & Theming:** Full CSS variable token system (shadcn base palette, status tones, Frappe Desk indicator palette, comfortable/compact density, `--font-sans`) with optional presets (`themes/blue.css`, `themes/compact.css`) and a CI check (`npm run lint:colors`) blocking hardcoded palette classes outside `components/ui`.
- **Flexible Deployment & Auth:** Supports runtime `/config.json` (`backendUrl`, `lockBackendUrl`), same-origin reverse-proxy/Kong deployments, cookie-first sessions (`AuthContext.establishSession` for social/SSO/custom auth), and rootless Podman `Containerfile` builds.

---

## Tech Stack

- **React 19** + **TypeScript 5** (strict mode) + **Vite 5**
- **shadcn/ui** + **Radix UI** primitives + **Tailwind CSS 3** + **Lucide React**
- **TanStack Query** & **TanStack Table**, **Zustand**, **Recharts**, **cmdk**
- **Vitest** + **Testing Library** + **MSW** (unit/integration) and **Playwright** (live-bench E2E)

---

## Documentation

- [**Extending `frappe-react-ui`**](docs/extensions.md) — `createFrappeApp`, `defineExtension`, every `host.*` API, `allowShell` security boundary, `establishSession`, runtime config, and Podman builds.
- [**Theming & Design Tokens**](docs/theming.md) — Complete CSS token reference, `shell.theme` (`cssVars`, `darkCssVars`, `density`, `radius`, `fontFamily`), presets, shadcn themes, and dark mode.
- [**Running Against a Live Bench**](docs/agent-rules/run-against-bench.md) — Booting an SNE Frappe container and verifying CORS/CSRF/E2E locally.
- [**Frappe API Notes**](docs/agent-rules/frappe-api.md) — Verified Frappe RPC shapes, CSRF handling, and error parsing.
- [**Baselines**](docs/BASELINE.md) — Recorded typecheck, lint-ratchet, test, and E2E milestones.
- [**Extension Starter Template**](examples/extension-starter/) — Minimal downstream app consuming `frappe-react-ui` with its own `Containerfile`.

---

## Getting Started (Standalone Desk)

### Prerequisites

- **Node.js 22+** (`jsdom` v30 / `undici` v8 require Node 22.22+ or 24+)
- A running Frappe instance (see [Running Against a Live Bench](docs/agent-rules/run-against-bench.md))

### Install & Run

```bash
git clone https://github.com/vyogotech/frappe-react-ui.git
cd frappe-react-ui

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

### Container Build (Podman)

```bash
podman build -f Containerfile -t frappe-react-ui:latest .
podman run --rm -p 8080:8080 \
  -e BACKEND_URL="" \
  -e LOCK_BACKEND_URL="true" \
  frappe-react-ui:latest
```

---

## Building a Branded App on Top of `frappe-react-ui`

Create a downstream repo (see [`examples/extension-starter/`](examples/extension-starter/)) that depends on `frappe-react-ui` and passes your bundled extension(s) to `createFrappeApp`:

```tsx
// src/extension.tsx
import { defineExtension } from 'frappe-react-ui/sdk';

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
    });

    host.doctypes.registerList('Sales Invoice', MyInvoiceList);
    host.doctypes.registerForm('Sales Invoice', MyInvoiceForm);
  },
});
```

```ts
// src/main.tsx
import 'frappe-react-ui/styles.css';
import { createFrappeApp } from 'frappe-react-ui';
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
├── components/              # App shell, WorkspaceDashboard, PrintPreview, ReportRunner, StatusBadge, shadcn/ui
├── contexts/                # AuthContext (establishSession, cookie-first auth), CommandContext
├── hooks/                   # useRegistry, useShellConfig, useNavRegistry, useWorkspaces, controllers
└── lib/                     # FrappeClient, runtime config, TanStack Query hooks, indicator/theme helpers
```

---

## Contributing & License

PRs are welcome! Please run `npm run typecheck`, `npm run lint:any-ratchet`, `npm run lint:colors`, `npm test`, and `npm run build` before opening a pull request.

MIT © [Vyogo Technologies](https://github.com/vyogotech)
