import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      "server-only": path.resolve(import.meta.dirname, "tests/helpers/server-only.ts"),
    },
  },
  test: {
    projects: [
      {
        extends: true,
        test: { name: "unit", include: ["tests/unit/**/*.test.ts"], environment: "node" },
      },
      {
        extends: true,
        test: {
          name: "db",
          include: ["tests/rls/**/*.test.ts", "tests/db/**/*.test.ts"],
          environment: "node",
          testTimeout: 30_000,
          fileParallelism: false,
        },
      },
      {
        extends: true,
        test: { name: "llm", include: ["tests/llm/**/*.test.ts"], environment: "node", testTimeout: 180_000 },
      },
      {
        extends: true,
        test: { name: "eval", include: ["evals/**/*.eval.test.ts"], environment: "node", testTimeout: 600_000 },
      },
    ],
    coverage: { provider: "v8", include: ["src/**/*.ts"], exclude: ["src/lib/database.types.ts"] },
  },
});
