import { defineConfig } from "vite";
import { ensureArtifacts } from "./scripts/artifacts.cjs";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
const metadata = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url), "utf8"),
);
const artifacts = ensureArtifacts();
export default defineConfig({
  publicDir: artifacts.public,
  cacheDir: artifacts.cache + "/vite",
  base: "./",
  define: { __APP_VERSION__: JSON.stringify(metadata.version) },
  plugins: [react()],
  build: {
    outDir: artifacts.dist,
    emptyOutDir: true,
    chunkSizeWarningLimit: 1800,
  },
  server: { port: 5187, strictPort: true },
});
