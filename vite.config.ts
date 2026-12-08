import { defineConfig } from "vite";
import { createFrappeViteConfig } from "./vite.preset";

// https://vitejs.dev/config/
export default defineConfig(() =>
  createFrappeViteConfig({
    frappeUiRoot: import.meta.dirname,
    projectRoot: import.meta.dirname,
  })
);
