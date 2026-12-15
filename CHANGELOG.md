# Changelog

All notable changes to `vyogodesk-frappe` are documented in this file.

## [0.7.2] - 2026-12-15

### Added
- **Customizable User Identity Chrome (`ShellConfig`)**: Added `showUserEmail` (default `true`) and `userSubtitle` to `host.shell.configure(...)`, plus `account_type` on `AuthContext` `User`, allowing extensions to hide user emails or display an organization/company subtitle under the user's full name in `AppSidebar`, `NavUser`, and `Header`.

### Fixed
- **Native Frappe User Profile & Avatar Hydration**: Load the authenticated user's profile via Frappe's native `GET /api/resource/User/{id}` (with `frappe.client.get` fallback), never treat gateway `"Logged In"` placeholder strings as a username, and resolve `user_image` paths (`/private/files/...`, `download_file?storage_key=...`, relative storage keys) to same-origin cookie-authenticated URLs.
- **Removed Hardcoded `'Administrator'` Fallbacks**: Eliminated hardcoded `'Administrator'` fallbacks in `AppSidebar`, `Header`, `DocInfoSidebar` comments, `scriptContext` (`currentSessionUser`), and `resetDeskRuntime()` (`boot.user.name`), ensuring unset/logged-out sessions fail closed as `'Guest'` or empty display text rather than inheriting admin identity or client-script privileges.

## [0.7.1] - 2026-12-15

### Security & Maintenance
- **Dependency CVE Remediation**: Patched 29 of 33 `npm audit` vulnerabilities (including all `critical`, `low`, and `moderate` issues):
  - Upgraded `vite` (`^8.4.3`), `@vitejs/plugin-react-swc` (`^4.3.3`), `typescript-eslint` (`^8.76.0`), `@tailwindcss/typography` (`^0.5.20`), `@a2ui/react` (`0.17.1`), `@a2ui/web_core` (`0.18.0`), and transitive packages (`axios`, `react-router-dom`, `cross-spawn`, `form-data`, `undici`, `ws`, `rollup`, `esbuild`, `js-yaml`, `brace-expansion`, `flatted`, `follow-redirects`, `vitest`, `eslint`, etc.).
  - Added targeted `overrides` for `postcss-selector-parser` (`^6.1.6`), `picomatch` (`^2.3.2` for `anymatch`/`readdirp`/`micromatch`), and `sucrase`/`glob` (`^15.0.5`).
  - Note: `zod` remains on `^3.25.76` because `@a2ui/web_core@0.18.0` currently requires Zod v3 classes at runtime.
- Updated `vite.config.ts` and `examples/extension-starter` for Vite 8 compatibility.

## [0.7.0] - 2026-12-15

### Added
- **Native Multi-Step Form Wizards (`FormWizard`)**: Auto-generate guided multi-step forms from Frappe `Tab Break` / `Section Break` metadata or configure explicit custom steps via `host.forms.configureWizard(doctype, config)`, `<SmartForm wizard={...} />`, or app-wide `host.shell.configure({ formWizard })` — including per-step mandatory validation, mandatory-field safety nets, and a **Wizard ↔ Full Form** toggle (#9).
- **Client-Defined Field & Column Allowlists**: `host.forms.setVisibleFields` / `SmartFormProps.visibleFields` (skips unrequested optional fields while always preserving static `reqd` and dynamic `mandatory_depends_on` fields) and `host.lists.setVisibleColumns` / `SmartListProps.columns` (#9).
- **Built-in `User` Profile Renderer (`UserProfileForm`)**: Modern shadcn/ui Account Settings & Profile page with Avatar upload, two-column settings nav (`Profile`, `Roles & Access` with searchable Role Matrix, `Security & API` with key generation, `Notifications`), self-service permission gating, and a **Standard Form** toggle.
- **Assigned ERPNext Tasks in My Day (`PersonalDashboard`)**: Lists assigned open ERPNext `Task` records alongside deduplicated `ToDo` items with `All | Tasks | ToDos` source switching, Project chips, status/priority badges, inline progress bars, slide-over `SmartForm` preview, and 1-click completion (#10).
- **Spreadsheet-Grade Sheet View (`EditableGrid`) & Interactive Gantt View (`GanttChart`)**: Multi-cell clipboard copy/paste, formula engine, WBS hierarchy, CPM critical path, baseline overlays, and A2UI generative UI catalog integration (#4, #5, #6, #7).
- **Report & Page Override Registries**: `host.reports.register` / `registerDefault` and `host.pages.register` / `registerDefault` / `registerBuiltIn` (#1).
- **Automated Packaging & Releases**: Publishes `@vyogotech/vyogodesk-frappe` to GitHub Packages (npm) and `ghcr.io/vyogotech/vyogodesk-frappe` OCI container images via Podman on every `v*` tag.

### Fixed
- **Field & Document Permission Enforcement**: Wired `permlevel >= 1` hiding and read-only locking across `SmartForm`, `FieldDispatcher`, `TableField`, `FormController`, `SmartList`, `ListController`, and `SheetView`, added Frappe v16 field `mask`ing support, gated toolbar actions via `docinfo.permissions`, and forwarded `ignore_user_permissions` in `LinkField` search (#8).
- **Auth & SPA Routing**: Safe post-login redirects and `/my-day` SPA fallback prefix.
