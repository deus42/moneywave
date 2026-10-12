import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    // Explicit opt-in for complete checks on a busy Mac; assertions and the normal 5 s limit stay unchanged.
    testTimeout: process.env.MONEYWAVE_SLOW_HOST === "1" ? 20_000 : undefined,
    include: ["tests/**/*.test.ts"],
    coverage: {
      reporter: ["text", "json-summary"],
    },
  },
});
