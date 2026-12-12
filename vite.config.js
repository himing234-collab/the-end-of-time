import { defineConfig } from "vite";

export default defineConfig({
  // GitHub Pages serves the site under /<repo>/; local dev uses "/".
  base: process.env.BASE_PATH || "/",
  build: {
    chunkSizeWarningLimit: 900,
  },
});
