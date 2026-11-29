import { defineConfig } from "vitest/config";
import { ensureArtifacts } from "./scripts/artifacts.cjs";
export default defineConfig({
  cacheDir: ensureArtifacts().cache + "/vitest",
  test: {
    include: ["tests/**/*.test.{ts,js}", "scripts/**/*.test.js"],
    maxWorkers: 1,
  },
});
