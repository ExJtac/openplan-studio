import fs from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { artifactPaths } from "./artifacts.cjs";
const artifacts = artifactPaths();
const pkg = JSON.parse(await fs.readFile("package.json", "utf8"));
const product = pkg.build.productName;
const folders = (
  await fs.readdir(artifacts.release, { withFileTypes: true })
).filter((e) => e.isDirectory());
const candidates = [];
for (const folder of folders) {
  const root = path.join(artifacts.release, folder.name);
  const file =
    process.platform === "darwin" && folder.name.startsWith("mac")
      ? path.join(root, product + ".app", "Contents", "MacOS", product)
      : process.platform === "win32" &&
          folder.name.startsWith("win") &&
          folder.name.endsWith("unpacked")
        ? path.join(root, product + ".exe")
        : process.platform === "linux" &&
            folder.name.startsWith("linux") &&
            folder.name.endsWith("unpacked")
          ? path.join(root, pkg.build.linux.executableName ?? pkg.name)
          : null;
  if (
    file &&
    (await fs.stat(file).then(
      (s) => s.isFile(),
      () => false,
    ))
  )
    candidates.push(file);
}
if (candidates.length !== 1)
  throw new Error(
    `Expected one packaged app executable; found ${candidates.length}. Build folders: ${folders.map((e) => e.name).join(", ")}`,
  );
console.log("Testing packaged app:", candidates[0]);
const child = spawnSync(process.execPath, ["scripts/desktop-smoke.mjs"], {
  stdio: "inherit",
  env: { ...process.env, OPENPLAN_EXECUTABLE: candidates[0] },
});
if (child.error) throw child.error;
if (child.status !== 0)
  throw new Error(
    `Packaged app smoke failed (${child.signal ?? child.status}).`,
  );
