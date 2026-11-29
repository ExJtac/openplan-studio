import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import JSZip from "jszip";
import { PDFDocument, PDFArray, PDFDict, PDFName, PDFHexString } from "pdf-lib";

export async function verifyDesktopNavigationEditing(
  app,
  page,
  folder,
  originalFile,
) {
  await page.getByLabel("Open PDF or project").setInputFiles(originalFile);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Bookmarks", exact: true }).click();
  await page
    .getByRole("button", { name: "Edit bookmarks", exact: true })
    .click();
  const editor = page.getByRole("dialog", {
    name: "Edit PDF navigation",
    exact: true,
  });
  await editor
    .getByRole("button", { name: "New bookmark", exact: true })
    .click();
  await editor.getByLabel("Bookmark title").fill("Native authored bookmark");
  await editor.getByLabel("Sibling position").fill("1");
  await editor.getByLabel("Destination sheet").selectOption("1");
  await editor.getByLabel("Destination view").selectOption("Fit");
  await editor
    .getByRole("button", { name: "Apply bookmark", exact: true })
    .click();
  await editor.waitFor({ state: "hidden" });
  await page
    .getByRole("button", {
      name: "Bookmark: Native authored bookmark",
      exact: true,
    })
    .waitFor();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await page
    .getByRole("button", {
      name: "Bookmark: Native authored bookmark",
      exact: true,
    })
    .waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await page
    .getByRole("button", {
      name: "Bookmark: Native authored bookmark",
      exact: true,
    })
    .waitFor();
  await page
    .getByRole("button", { name: "Draw PDF link", exact: true })
    .click();
  const box = await page.getByLabel("Draw PDF link rectangle").boundingBox();
  assert.ok(box);
  await page.mouse.move(box.x + 30, box.y + 30);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + 70, { steps: 3 });
  await page.mouse.up();
  await editor.waitFor();
  await editor.getByLabel("Link label").fill("Native authored link");
  await editor.getByLabel("Destination sheet").selectOption("1");
  await editor.getByLabel("Destination view").selectOption("XYZ");
  for (const [key, value] of Object.entries({ left: 80, top: 250, zoom: 2 }))
    await editor
      .getByLabel(`Destination ${key}`, { exact: true })
      .fill(String(value));
  await editor.getByRole("button", { name: "Apply link", exact: true }).click();
  await editor.waitFor({ state: "hidden" });
  const saved = path.join(folder, "navigation-edited.ops");
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
  }, saved);
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await page.getByText("Editable project saved", { exact: true }).waitFor();
  const zip = await JSZip.loadAsync(await fs.readFile(saved));
  const project = JSON.parse(await zip.file("project.json").async("string"));
  assert.equal(project.sourceDocuments.length, 1);
  assert.deepEqual(
    await zip
      .file(`sources/${project.sourceDocuments[0].id}.pdf`)
      .async("nodebuffer"),
    await fs.readFile(originalFile),
  );
  const verify = async (bytes) => {
    const pdf = await PDFDocument.load(bytes);
    const root = pdf.catalog.lookup(PDFName.of("Outlines"), PDFDict);
    const first = root.lookup(PDFName.of("First"), PDFDict);
    assert.equal(
      first.lookup(PDFName.of("Title"), PDFHexString).decodeText(),
      "Native authored bookmark",
    );
    assert.equal(
      first.lookup(PDFName.of("Dest"), PDFArray).get(0).toString(),
      pdf.getPage(1).ref.toString(),
    );
    const links = pdf
      .getPage(0)
      .node.Annots()
      .asArray()
      .map((ref) => pdf.context.lookup(ref, PDFDict));
    const link = links.find(
      (dict) =>
        dict.lookup(PDFName.of("Contents"))?.decodeText() ===
        "Native authored link",
    );
    assert.ok(link);
    assert.equal(
      link.lookup(PDFName.of("Dest"), PDFArray).get(0).toString(),
      pdf.getPage(1).ref.toString(),
    );
  };
  await verify(await zip.file("document.pdf").async("uint8array"));
  for (const mode of ["annotations", "flattened"]) {
    const file = path.join(folder, `navigation-edited-${mode}.pdf`);
    await app.evaluate(({ dialog }, target) => {
      dialog.showSaveDialog = async () => ({
        canceled: false,
        filePath: target,
      });
    }, file);
    await page.getByLabel("PDF export mode").selectOption(mode);
    await page.getByRole("button", { name: "Export PDF", exact: true }).click();
    await page.locator(".busy-shield").waitFor({ state: "hidden" });
    await verify(await fs.readFile(file));
  }
  await page.getByLabel("Open PDF or project").setInputFiles(saved);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await page
    .getByRole("link", { name: "PDF link: Native authored link", exact: true })
    .click();
  await page
    .locator(".view-controls")
    .getByText("200%", { exact: true })
    .waitFor();
  await page
    .locator('[data-testid="drawing-surface"][data-source-page="2"]')
    .waitFor();
  console.log(
    "Native bookmark/link editing passed: drawing, create, undo/redo, original preservation, native save/reopen and both PDF exports.",
  );
}
