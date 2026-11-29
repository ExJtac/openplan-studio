import { cpSync, mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { ensureArtifacts } from "./artifacts.cjs";
const artifacts = ensureArtifacts();
const require = createRequire(import.meta.url);
const root = path.dirname(require.resolve("pdfjs-dist/package.json"));
// Refresh generated assets so removed or upgraded source files cannot linger.
rmSync(artifacts.public, { recursive: true, force: true });
cpSync("public", artifacts.public, {
  recursive: true,
  filter: (source) =>
    path.relative("public", source).split(path.sep)[0] !== "pdfjs",
});
mkdirSync(path.join(artifacts.public, "pdfjs"), { recursive: true });
for (const dir of ["cmaps", "standard_fonts", "wasm", "iccs"])
  cpSync(path.join(root, dir), path.join(artifacts.public, "pdfjs", dir), {
    recursive: true,
  });
