import { clsx, type ClassValue } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"

/**
 * tailwind-merge taught the preset's density tokens (`h-control`, `py-cell`, `gap-section`), so a
 * caller's `className="h-8"` still overrides a primitive's `h-control` instead of both surviving.
 */
const twMerge = extendTailwindMerge({
  extend: { theme: { spacing: ["control", "cell", "section"] } },
})

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
