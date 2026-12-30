import { defineConfig } from "vitest/config";

/** Relative addresses, so that the build runs from any folder of any web server. */
export default defineConfig({
  base: "./",
  build: { target: "es2024", assetsInlineLimit: 0, rolldownOptions: { input: ["index.html", "instructor.html"] } },
  // Some tests fly for many minutes of simulated time. The limit only stops a test that hangs: it says nothing about the flight.
  test: { testTimeout: 60_000 },
});
