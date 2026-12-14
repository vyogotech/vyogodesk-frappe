# Changelog

All notable changes to `vyogodesk-frappe` are documented in this file.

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
