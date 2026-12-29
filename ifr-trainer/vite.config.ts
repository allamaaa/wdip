import { defineConfig } from "vite";

/** Relative addresses, so that the build runs from any folder of any web server. */
export default defineConfig({
  base: "./",
  build: { target: "es2024", assetsInlineLimit: 0 },
});
