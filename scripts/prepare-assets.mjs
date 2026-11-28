import { cpSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
const require = createRequire(import.meta.url);
const root = path.dirname(require.resolve("pdfjs-dist/package.json"));
mkdirSync("public/pdfjs", { recursive: true });
for (const dir of ["cmaps", "standard_fonts", "wasm", "iccs"])
  cpSync(path.join(root, dir), path.join("public/pdfjs", dir), {
    recursive: true,
  });
