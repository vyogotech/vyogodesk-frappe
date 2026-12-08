import type { Config } from "tailwindcss";
import { frappeTailwindPreset } from "./tailwind.preset";

export default {
  presets: [frappeTailwindPreset],
  content: [
    "./pages/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./app/**/*.{ts,tsx}",
    "./src/**/*.{ts,tsx}",
  ],
} satisfies Config;
