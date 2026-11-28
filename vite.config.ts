import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
const metadata = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url), "utf8"),
);
export default defineConfig({
  base: "./",
  define: { __APP_VERSION__: JSON.stringify(metadata.version) },
  plugins: [react()],
  build: { chunkSizeWarningLimit: 1800 },
  server: { port: 5187, strictPort: true },
});
