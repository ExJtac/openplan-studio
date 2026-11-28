import { _electron as electron } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
await fs.mkdir("test-results/desktop", { recursive: true });
const app = await electron.launch({ args: ["."] });
try {
  const page = await app.firstWindow();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.getByRole("button", { name: "Open sample drawing" }).click();
  await page.getByTestId("drawing-surface").waitFor();
  assert.equal(await page.title(), "OpenPlan Studio");
  const isolation = await page.evaluate(() => ({
    node: typeof window.require,
    bridge: typeof window.desktop?.saveFile,
  }));
  assert.deepEqual(isolation, { node: "undefined", bridge: "function" });
  const prefs = await app.evaluate(({ BrowserWindow }) => {
    const p =
      BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences();
    return {
      sandbox: p.sandbox,
      contextIsolation: p.contextIsolation,
      nodeIntegration: p.nodeIntegration,
    };
  });
  assert.deepEqual(prefs, {
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
  });
  // Replace only the native picker in this verifier; exercise the real IPC and disk writer.
  const output = path.resolve("test-results/desktop/native.ops");
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
  }, output);
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await page.getByText("Editable project saved", { exact: true }).waitFor();
  assert.ok((await fs.stat(output)).size > 100);
  await page.getByLabel("Open PDF or project").setInputFiles(output);
  await page.getByTestId("drawing-surface").waitFor();
  await page.screenshot({ path: "test-results/desktop/app.png" });
  assert.deepEqual(errors, []);
  console.log(
    "Desktop smoke passed: local PDF rendering, isolated renderer, sandbox and preload bridge.",
  );
} finally {
  await app.close();
}
