import path from "node:path";

import { defineConfig } from "vitest/config";

/**
 * Live provider verification config.
 *
 * These suites make real network calls to Supabase, Groq and NVIDIA using the
 * credentials in the local `.env`. They are intentionally excluded from the
 * default `vitest.config.ts` run so CI stays deterministic.
 */
export default defineConfig({
  test: {
    environment: "node",
    globals: true,
    include: ["scripts/**/*.live.test.ts"],
    testTimeout: 120_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
  resolve: {
    alias: { "@": path.resolve(__dirname, "./src") },
  },
});
