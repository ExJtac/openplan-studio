import { defineConfig } from "@playwright/test";
import { ensureArtifacts } from "./scripts/artifacts.cjs";
export default defineConfig({
  testDir: ".",
  testMatch: ["**/tests/e2e/**/*.spec.ts", "**/src/**/*.spec.ts"],
  outputDir: ensureArtifacts().tests + "/browser",
  fullyParallel: false,
  workers: 1,
  timeout: 45_000,
  use: {
    baseURL: "http://127.0.0.1:5187",
    viewport: { width: 1440, height: 1050 },
    trace: "retain-on-failure",
  },
  webServer: {
    command: "npm run dev",
    url: "http://127.0.0.1:5187",
    reuseExistingServer: false,
  },
});
