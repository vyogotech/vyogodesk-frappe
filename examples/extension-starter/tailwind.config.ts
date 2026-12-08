import type { Config } from 'tailwindcss';
import { frappeTailwindPreset } from 'frappe-react-ui/tailwind-preset';

export default {
  presets: [frappeTailwindPreset],
  content: [
    './index.html',
    './src/**/*.{ts,tsx}',
    './node_modules/frappe-react-ui/src/**/*.{ts,tsx}',
  ],
} satisfies Config;
