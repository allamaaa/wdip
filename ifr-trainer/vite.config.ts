import { defineConfig } from "vite";

/**
 * Milestone 1 has no user interface, so the production build is the navigation data library plus the data files.
 * It becomes a normal application build when the first page exists (Milestone 2).
 */
export default defineConfig({
  build: {
    target: "es2024",
    lib: { entry: "src/navdata/index.ts", formats: ["es"], fileName: "navdata" },
  },
});
