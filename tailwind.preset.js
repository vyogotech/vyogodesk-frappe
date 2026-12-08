// Shared Tailwind CSS preset for vyogodesk-frappe and downstream extension apps.
// Plain ESM JavaScript (types in tailwind.preset.d.ts) so it loads from node_modules without a
// TypeScript loader. Includes shadcn CSS-variable colour tokens, sidebar palette, radius scale,
// accordion animations, and tailwindcss-animate. Design tokens (status tones, Frappe indicator
// palette, density, font) are declared in src/index.css — see docs/theming.md.

import tailwindcssAnimate from 'tailwindcss-animate';

/** @param {string} name CSS variable name without the leading `--`. */
const hslVar = (name) => `hsl(var(--${name}))`;

/** @param {string} name Status token name with a matching `-foreground` variable. */
const tone = (name) => ({ DEFAULT: hslVar(name), foreground: hslVar(`${name}-foreground`) });

/** Frappe Desk indicator colour names, each backed by `--indicator-<name>`. */
const INDICATOR_NAMES = ['red', 'orange', 'yellow', 'green', 'blue', 'cyan', 'purple', 'pink', 'gray'];

/** @type {Partial<import('tailwindcss').Config>} */
export const frappeTailwindPreset = {
  darkMode: ['class'],
  prefix: '',
  theme: {
    container: {
      center: true,
      padding: '2rem',
      screens: { '2xl': '1400px' },
    },
    extend: {
      fontFamily: {
        sans: ['var(--font-sans)'],
      },
      height: {
        control: 'var(--control-height)',
      },
      spacing: {
        cell: 'var(--table-cell-py)',
      },
      gap: {
        section: 'var(--section-gap)',
      },
      colors: {
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        primary: { DEFAULT: 'hsl(var(--primary))', foreground: 'hsl(var(--primary-foreground))' },
        secondary: { DEFAULT: 'hsl(var(--secondary))', foreground: 'hsl(var(--secondary-foreground))' },
        destructive: { DEFAULT: 'hsl(var(--destructive))', foreground: 'hsl(var(--destructive-foreground))' },
        muted: { DEFAULT: 'hsl(var(--muted))', foreground: 'hsl(var(--muted-foreground))' },
        accent: { DEFAULT: 'hsl(var(--accent))', foreground: 'hsl(var(--accent-foreground))' },
        popover: { DEFAULT: 'hsl(var(--popover))', foreground: 'hsl(var(--popover-foreground))' },
        card: { DEFAULT: 'hsl(var(--card))', foreground: 'hsl(var(--card-foreground))' },
        success: tone('success'),
        warning: tone('warning'),
        info: tone('info'),
        indicator: Object.fromEntries(INDICATOR_NAMES.map((n) => [n, hslVar(`indicator-${n}`)])),
        sidebar: {
          DEFAULT: 'hsl(var(--sidebar-background))',
          foreground: 'hsl(var(--sidebar-foreground))',
          primary: 'hsl(var(--sidebar-primary))',
          'primary-foreground': 'hsl(var(--sidebar-primary-foreground))',
          accent: 'hsl(var(--sidebar-accent))',
          'accent-foreground': 'hsl(var(--sidebar-accent-foreground))',
          border: 'hsl(var(--sidebar-border))',
          ring: 'hsl(var(--sidebar-ring))',
        },
      },
      borderRadius: {
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
      },
      keyframes: {
        'accordion-down': {
          from: { height: '0' },
          to: { height: 'var(--radix-accordion-content-height)' },
        },
        'accordion-up': {
          from: { height: 'var(--radix-accordion-content-height)' },
          to: { height: '0' },
        },
      },
      animation: {
        'accordion-down': 'accordion-down 0.2s ease-out',
        'accordion-up': 'accordion-up 0.2s ease-out',
      },
    },
  },
  plugins: [tailwindcssAnimate],
};

export default frappeTailwindPreset;
