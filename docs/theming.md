# Theming `vyogodesk-frappe`

Every screen (the Desk fallback views, forms, lists, widgets, and the shell) takes its colours, density, radius and font from **CSS design tokens**. You re-skin the app by overriding tokens. Component code stays as it is.

There are three ways to set tokens. They stack in this order, and later ones win:

1. **Defaults** come from `vyogodesk-frappe/styles.css`.
2. **Presets** are optional CSS files: `vyogodesk-frappe/themes/*.css`.
3. **Runtime** values come from `host.shell.configure({ theme })`, which only bundled extensions can call.

---

## Token reference

Colour tokens are HSL triplets without `hsl()`, for example `221 83% 53%`. That format lets Tailwind opacity modifiers work: `bg-success/10`, `border-indicator-red/30`.

### Base (shadcn)

The token names match shadcn/ui exactly, so any theme from [ui.shadcn.com/themes](https://ui.shadcn.com/themes) can be pasted in as-is.

| Token | Tailwind utility |
| --- | --- |
| `--background` / `--foreground` | `bg-background`, `text-foreground` |
| `--primary` / `--primary-foreground` | `bg-primary`, `text-primary-foreground` |
| `--secondary`, `--muted`, `--accent`, `--popover`, `--card` (each with `-foreground`) | `bg-muted`, `text-muted-foreground`, … |
| `--destructive` / `--destructive-foreground` | `bg-destructive`, `text-destructive` |
| `--border`, `--input`, `--ring` | `border-border`, `ring-ring` |
| `--radius` | `rounded-lg` / `rounded-md` / `rounded-sm` |
| `--sidebar-*` | `bg-sidebar`, `text-sidebar-foreground`, … |
| `--chart-1` … `--chart-5` | chart series |

### Status tones

| Token | Light | Dark | Used for |
| --- | --- | --- | --- |
| `--success` / `--success-foreground` | `142 71% 35%` / `0 0% 100%` | `142 60% 45%` / `0 0% 100%` | Paid, Completed, import OK |
| `--warning` / `--warning-foreground` | `38 92% 45%` / `0 0% 100%` | `38 90% 55%` / `0 0% 10%` | Unsaved changes, Single DocType notice, ratings |
| `--info` / `--info-foreground` | `217 91% 50%` / `0 0% 100%` | `217 91% 60%` / `0 0% 100%` | Submitted, informational |

The danger tone is `--destructive` and the neutral tone is `--muted` / `--muted-foreground`. For tints, use opacity (`bg-warning/10`) rather than separate "subtle" tokens.

### Frappe indicator palette

`--indicator-red | orange | yellow | green | blue | cyan | purple | pink | gray`, used as `text-indicator-green`, `bg-indicator-green/10`, and so on.

These mirror the Desk `indicator` colours that DocType `states` and list indicators use. By default they point at the status tones: red → `--destructive`, orange/yellow → `--warning`, green → `--success`, blue → `--info`, gray → `--muted-foreground`. So if you only re-tone the status colours, the indicators follow. Cyan, purple and pink have their own values.

Desk spellings are normalised for you: `grey` / `darkgrey` / `black` → gray, `light-blue` → cyan, and `amber` → yellow.

### Density

| Token | `comfortable` (default) | `compact` | Utility |
| --- | --- | --- | --- |
| `--control-height` | `2.5rem` | `2rem` | `h-control` (Button, Input, Select trigger) |
| `--table-cell-py` | `0.75rem` | `0.375rem` | `py-cell` (TableCell, SmartList rows) |
| `--section-gap` | `1.5rem` | `1rem` | `gap-section` |

To turn on compact density, set `<html data-density="compact">`, use `theme.density: 'compact'`, or import `themes/compact.css`. Button `sm` and `lg` sizes stay one step (0.25rem) below and above `--control-height`.

### Typography

`--font-sans` defaults to `Inter, ui-sans-serif, system-ui, sans-serif`. Tailwind's `font-sans`, and therefore the page's base font, read this token.

---

## Runtime theme (`shell.theme`)

```ts
host.shell.configure({
  theme: {
    cssVars:     { primary: '221 83% 53%', ring: '221 83% 53%', success: '152 60% 36%' },
    darkCssVars: { primary: '217 91% 60%' },
    fontFamily:  '"IBM Plex Sans", system-ui, sans-serif', // → --font-sans
    density:     'compact',                               // → <html data-density="compact">
    radius:      '0.375rem',                              // → --radius (wins over cssVars.radius)
  },
});
```

- The leading `--` on token names is optional.
- Each `configure` call merges `cssVars` and `darkCssVars` key by key. `density`, `radius` and `fontFamily` are replaced by the latest value.
- Overrides are written to a single `<style id="frappe-shell-theme">` element. Setting `density: 'comfortable'` removes `data-density`.

Common recipes:

```ts
// Brand colour only
host.shell.configure({ theme: { cssVars: { primary: '262 83% 58%', ring: '262 83% 58%' } } });

// Compact density only
host.shell.configure({ theme: { density: 'compact' } });

// Custom font (load the webfont yourself, e.g. in index.html)
host.shell.configure({ theme: { fontFamily: '"Plus Jakarta Sans", sans-serif' } });
```

---

## Presets

```ts
import 'vyogodesk-frappe/styles.css';
import 'vyogodesk-frappe/themes/blue.css';    // blue primary + matching ring and sidebar (light + dark)
import 'vyogodesk-frappe/themes/compact.css'; // compact density, always on
```

Presets are plain CSS that only override declared tokens. Import them after `styles.css`. If users need to switch density at runtime, use `shell.theme.density` instead of `compact.css`.

## Pasting a shadcn theme

Copy the `:root { … }` and `.dark { … }` blocks from ui.shadcn.com/themes into your app's own CSS, after `styles.css`. The shadcn variable names are identical. Status, indicator and density tokens keep their defaults unless you override them too.

## Dark mode

The `.dark` class on `<html>` (managed by the built-in ThemeProvider) switches every colour token to its dark value. To override dark values, use `darkCssVars` at runtime or a `.dark { … }` block in CSS. Because the indicator tokens point at the status tones, the dark status values carry over to them too.

---

## Writing theme-friendly components

- Use token utilities (`bg-primary`, `text-muted-foreground`, `text-success`, `bg-warning/10`), not Tailwind palette classes (`bg-blue-600`, `text-gray-500`).
- For statuses, use `StatusBadge` from `vyogodesk-frappe/ui`:

  ```tsx
  import { StatusBadge, docstatusTone } from 'vyogodesk-frappe/ui';

  <StatusBadge tone="success">Paid</StatusBadge>
  <StatusBadge indicator={state.color}>{doc.status}</StatusBadge>   // Frappe colour name
  <StatusBadge tone={docstatusTone(doc.docstatus)}>Submitted</StatusBadge>
  ```

- `npm run lint:colors` (run in CI) fails if palette classes appear in `src/`. It skips the shadcn-generated `src/components/ui/**` files and allowlists the paper colours in `PrintPreview.tsx`.
