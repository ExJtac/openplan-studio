import { _electron as electron } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { PDFDocument, PDFName, PDFDict, PDFString } from "pdf-lib";
import JSZip from "jszip";
await fs.mkdir("test-results/desktop", { recursive: true });
const app = await electron.launch({
  args: process.env.OPENPLAN_EXECUTABLE ? [] : ["."],
  ...(process.env.OPENPLAN_EXECUTABLE
    ? { executablePath: process.env.OPENPLAN_EXECUTABLE }
    : {}),
});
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
  await page.getByRole("button", { name: "Count", exact: true }).click();
  await page
    .getByTestId("drawing-surface")
    .click({ position: { x: 100, y: 100 } });
  assert.equal(await page.locator("tbody tr").count(), 1);
  // Replace only the native picker in this verifier; exercise the real IPC and disk writer.
  const output = path.resolve("test-results/desktop/native.ops");
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
  }, output);
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await page.getByText("Editable project saved", { exact: true }).waitFor();
  assert.ok((await fs.stat(output)).size > 100);
  // A canceled Save As must return normally and leave the document open.
  await app.evaluate(({ dialog }) => {
    dialog.showSaveDialog = async () => ({
      canceled: true,
      filePath: undefined,
    });
  });
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await page.locator(".busy-shield").waitFor({ state: "hidden" });
  await page.getByLabel("Open PDF or project").setInputFiles(output);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await page.getByTestId("drawing-surface").waitFor();
  assert.equal(await page.locator("tbody tr").count(), 1);
  const pdfOutput = path.resolve("test-results/desktop/native.pdf");
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
  }, pdfOutput);
  await page.getByLabel("PDF export mode").selectOption("annotations");
  await page.getByRole("button", { name: "Export PDF", exact: true }).click();
  await page
    .getByText(/^PDF exported with editable annotation objects/)
    .waitFor();
  const exported = await PDFDocument.load(await fs.readFile(pdfOutput));
  const annotations = exported.getPage(0).node.Annots();
  assert.equal(annotations?.size(), 1);
  const annotation = exported.context.lookup(annotations.get(0), PDFDict);
  assert.equal(annotation.lookup(PDFName.of("Subtype")).toString(), "/Stamp");
  assert.ok(annotation.has(PDFName.of("AP")));
  await page.getByLabel("Open PDF or project").setInputFiles(pdfOutput);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await page.getByTestId("drawing-surface").waitFor();
  assert.equal(await page.locator("tbody tr").count(), 1);
  await page
    .getByRole("button", { name: "Organize sheets", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Move source page 2 up", exact: true })
    .click();
  await page.getByLabel("Select source page 1").check();
  const extractOutput = path.resolve("test-results/desktop/extracted.pdf");
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
  }, extractOutput);
  await page
    .getByRole("button", { name: "Extract 1 selected sheet", exact: true })
    .click();
  await page.locator(".busy-shield").waitFor({ state: "hidden" });
  const extracted = await PDFDocument.load(await fs.readFile(extractOutput));
  assert.equal(extracted.getPageCount(), 1);
  assert.equal(extracted.getPage(0).node.Annots()?.size(), 1);
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
  }, output);
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await page.getByText("Editable project saved", { exact: true }).waitFor();
  await page.getByLabel("Insert PDF files").setInputFiles(pdfOutput);
  await page
    .getByRole("button", { name: "Insert 2 sheets", exact: true })
    .click();
  await page.locator(".busy-shield").waitFor({ state: "hidden" });
  assert.equal(await page.locator(".page-card").count(), 4);
  assert.equal(await page.locator("tbody tr").count(), 2);
  await page.getByRole("button", { name: "Source files", exact: true }).click();
  const recovered = path.resolve("test-results/desktop/recovered-original.pdf");
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
  }, recovered);
  await page
    .locator(".source-file-row")
    .last()
    .getByRole("button", { name: "Download original" })
    .click();
  await page.locator(".busy-shield").waitFor({ state: "hidden" });
  assert.deepEqual(await fs.readFile(recovered), await fs.readFile(pdfOutput));
  await page.getByRole("button", { name: "Close source files" }).click();
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
  }, output);
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await page.getByText("Editable project saved", { exact: true }).waitFor();
  await page.getByLabel("Open PDF or project").setInputFiles(output);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  assert.equal(await page.locator(".page-card").count(), 4);
  assert.equal(await page.locator("tbody tr").count(), 2);
  await page.screenshot({ path: "test-results/desktop/app.png" });
  const navigation = await PDFDocument.create();
  navigation.addPage([400, 300]);
  const detail = navigation.addPage([400, 300]);
  detail.drawText("BOOKMARK DETAIL", { x: 40, y: 240 });
  const outline = navigation.context.obj({ Type: "Outlines" });
  const outlineRef = navigation.context.register(outline);
  const bookmarkRef = navigation.context.register(
    navigation.context.obj({
      Title: PDFString.of("Native detail"),
      Parent: outlineRef,
      Dest: [detail.ref, "Fit"],
    }),
  );
  outline.set(PDFName.of("First"), bookmarkRef);
  outline.set(PDFName.of("Last"), bookmarkRef);
  navigation.catalog.set(PDFName.of("Outlines"), outlineRef);
  const navigationFile = path.resolve("test-results/desktop/bookmarks.pdf");
  await fs.writeFile(navigationFile, await navigation.save());
  await page.getByLabel("Open PDF or project").setInputFiles(navigationFile);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Bookmarks", exact: true }).click();
  await page
    .getByRole("button", { name: "Bookmark: Native detail", exact: true })
    .click();
  assert.match(
    await page.locator(".view-controls > div").first().innerText(),
    /Page 2 \/ 2/,
  );
  await page.getByRole("button", { name: "Sheets", exact: true }).click();
  await page
    .getByRole("button", { name: "Crop current sheet", exact: true })
    .click();
  await page.getByTestId("crop-surface").waitFor();
  for (const side of ["left", "top", "right", "bottom"])
    await page.getByLabel(`Crop ${side} margin`).fill("0.5");
  await page.getByRole("button", { name: "Apply crop", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Crop sheet", exact: true })
    .waitFor({ state: "hidden" });
  const croppedOutput = path.resolve("test-results/desktop/cropped.pdf");
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
  }, croppedOutput);
  await page.getByRole("button", { name: "Export PDF", exact: true }).click();
  await page
    .getByText(/^PDF exported with editable annotation objects/)
    .waitFor();
  const cropped = await PDFDocument.load(await fs.readFile(croppedOutput));
  assert.deepEqual(cropped.getPage(1).getCropBox(), {
    x: 36,
    y: 36,
    width: 328,
    height: 228,
  });
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
  }, output);
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await page.getByText("Editable project saved", { exact: true }).waitFor();
  const archive = await JSZip.loadAsync(await fs.readFile(output));
  assert.deepEqual(
    await archive.file("document.pdf").async("uint8array"),
    new Uint8Array(await fs.readFile(navigationFile)),
  );
  assert.deepEqual(
    JSON.parse(await archive.file("project.json").async("string")).crops[1],
    { x: 36, y: 36, width: 328, height: 228 },
  );
  await page.getByLabel("Open PDF or project").setInputFiles(output);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await page
    .locator('[data-testid="drawing-surface"][data-source-page="2"]')
    .waitFor();
  assert.ok(
    Math.abs(
      (await page.getByTestId("sheet").boundingBox()).width - 328 * 0.9,
    ) < 1,
  );
  assert.deepEqual(errors, []);
  console.log(
    "Desktop smoke passed: sandboxed PDF viewing, native project save/reopen, cancellation, editable PDF export/reopen, native sheet extraction, PDF insertion, original-file recovery, bookmark navigation and non-destructive crop save/export/reopen.",
  );
} finally {
  await app.close();
}
