import type { Config } from 'tailwindcss';
import { frappeTailwindPreset } from 'vyogodesk-frappe/tailwind-preset';

export default {
  presets: [frappeTailwindPreset],
  content: [
    './index.html',
    './src/**/*.{ts,tsx}',
    './node_modules/vyogodesk-frappe/src/**/*.{ts,tsx}',
  ],
} satisfies Config;
