import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import JSZip from "jszip";
import {
  PDFDocument,
  PDFArray,
  PDFDict,
  PDFName,
  PDFHexString,
  PDFNumber,
} from "pdf-lib";

export async function verifyDesktopNavigationEditing(
  app,
  page,
  folder,
  originalFile,
) {
  await page.getByLabel("Open PDF or project").setInputFiles(originalFile);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Bookmarks", exact: true }).click();
  const opener = page.getByRole("button", {
    name: "Edit bookmarks",
    exact: true,
  });
  await opener.click();
  const editor = page.getByRole("dialog", {
    name: "Edit PDF navigation",
    exact: true,
  });
  await editor
    .getByRole("button", { name: "Named destinations", exact: true })
    .click();
  await editor
    .getByLabel("Destination name", { exact: true })
    .fill("Native view Ω");
  await editor.getByLabel("Destination sheet").selectOption("1");
  await editor.getByLabel("Destination view").selectOption("XYZ");
  for (const [key, value] of Object.entries({ left: 80, top: 250, zoom: 2 }))
    await editor
      .getByLabel(`Destination ${key}`, { exact: true })
      .fill(String(value));
  await editor
    .getByRole("button", { name: "Apply named destination", exact: true })
    .click();
  await editor.waitFor({ state: "hidden" });
  await expect(opener).toBeFocused();
  const previousSize = await app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    const size = window.getSize();
    window.setSize(980, 700);
    return size;
  });
  try {
    await expect
      .poll(() =>
        app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0].getSize(),
        ),
      )
      .toEqual([980, 700]);
    await opener.click();
    await editor
      .getByRole("button", { name: "Named destinations", exact: true })
      .click();
    await editor
      .getByRole("button", { name: "Delete named destination…", exact: true })
      .click();
    const keep = editor.getByRole("button", {
      name: "Keep destination",
      exact: true,
    });
    await expect(keep).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(
      editor.getByRole("button", { name: "Close", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(keep).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(editor).toBeHidden();
    await expect(opener).toBeFocused();
  } finally {
    await app.evaluate(
      ({ BrowserWindow }, [width, height]) =>
        BrowserWindow.getAllWindows()[0].setSize(width, height),
      previousSize,
    );
  }
  await opener.click();
  await editor
    .getByRole("button", { name: "New bookmark", exact: true })
    .click();
  await editor.getByLabel("Bookmark title").fill("Native authored bookmark");
  await editor.getByLabel("Bold", { exact: true }).check();
  await editor.getByLabel("Italic", { exact: true }).check();
  await editor.getByLabel("Custom bookmark color").check();
  await editor.getByLabel("Bookmark color", { exact: true }).fill("#0080ff");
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
  await editor.getByLabel("Destination action").selectOption("named");
  await editor
    .getByRole("combobox", { name: "Named destination", exact: true })
    .selectOption({ label: "Native view Ω · Name tree" });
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
    assert.equal(first.lookup(PDFName.of("F"), PDFNumber).asNumber(), 3);
    const color = first.lookup(PDFName.of("C"), PDFArray);
    assert.deepEqual(
      color.asArray().map((channel) => channel.asNumber()),
      [0, 128 / 255, 1],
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
      link.lookup(PDFName.of("Dest"), PDFHexString).decodeText(),
      "Native view Ω",
    );
    const definitions = pdf.catalog
      .lookup(PDFName.of("Names"), PDFDict)
      .lookup(PDFName.of("Dests"), PDFDict)
      .lookup(PDFName.of("Names"), PDFArray);
    assert.equal(
      definitions.lookup(0, PDFHexString).decodeText(),
      "Native view Ω",
    );
    assert.equal(definitions.lookup(1, PDFArray).get(0), pdf.getPage(1).ref);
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
    "Native bookmark, named destination and link editing passed: styling, drawing, undo/redo, original preservation, native save/reopen and both PDF exports.",
  );
  await verifyExternalAutomaticLinks(app, page, folder);
}

async function verifyExternalAutomaticLinks(app, page, folder) {
  const pdf = await PDFDocument.create();
  for (let i = 0; i < 2; i++)
    pdf
      .addPage([500, 400])
      .drawText("SEE A101 / A101", { x: 60, y: 300, size: 18 });
  const original = await pdf.save(),
    source = path.join(folder, "automatic-original.pdf");
  await fs.writeFile(source, original);
  await page.getByLabel("Open PDF or project").setInputFiles(source);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await page
    .getByRole("button", { name: "Automatic links", exact: true })
    .click();
  const auto = page.getByRole("dialog", {
    name: "Automatic PDF links",
    exact: true,
  });
  await auto.getByLabel("Reference text", { exact: true }).fill("A101");
  await auto.getByLabel("Link destination").selectOption("uri");
  const url = "https://example.com/specification.pdf#page=8";
  await auto.getByLabel("External URL", { exact: true }).fill(url);
  await auto
    .getByRole("button", { name: "Preview links", exact: true })
    .click();
  await auto
    .getByRole("button", { name: "Create 4 links", exact: true })
    .click();
  await auto.waitFor({ state: "hidden" });
  const links = page.getByRole("link", { name: "PDF link: A101", exact: true });
  await links.first().waitFor();
  assert.equal(await links.count(), 2);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await links.first().waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await links.first().waitFor();
  // Intercept only the OS browser boundary and native confirmation, retaining real IPC.
  await app.evaluate(({ shell, dialog }) => {
    globalThis.openplanExternalCheck = {
      urls: [],
      prompts: [],
      response: 0,
      open: shell.openExternal,
      message: dialog.showMessageBox,
    };
    shell.openExternal = async (url) => {
      globalThis.openplanExternalCheck.urls.push(url);
    };
    dialog.showMessageBox = async (_window, options) => {
      globalThis.openplanExternalCheck.prompts.push(options);
      return {
        response: globalThis.openplanExternalCheck.response,
        checkboxChecked: false,
      };
    };
  });
  try {
    await links.first().click();
    await page.locator(".busy-shield").waitFor({ state: "hidden" });
    assert.deepEqual(
      await app.evaluate(() => globalThis.openplanExternalCheck.urls),
      [],
    );
    await app.evaluate(() => {
      globalThis.openplanExternalCheck.response = 1;
    });
    await links.first().click();
    await page.locator(".busy-shield").waitFor({ state: "hidden" });
    assert.deepEqual(
      await app.evaluate(() => globalThis.openplanExternalCheck.urls),
      [url],
    );
    const prompts = await app.evaluate(
      () => globalThis.openplanExternalCheck.prompts,
    );
    assert.equal(prompts.length, 2);
    assert.equal(prompts[1].detail, url);
    assert.equal(prompts[1].defaultId, 0);
    assert.equal(
      await page
        .getByRole("button", { name: "Previous view", exact: true })
        .isDisabled(),
      true,
    );
    for (const invalid of [
      "file:///tmp/private.pdf",
      "javascript:alert(1)",
      "https://name:secret@example.com/",
    ])
      assert.equal(
        await page.evaluate(async (value) => {
          try {
            await window.desktop.openExternal(value);
            return false;
          } catch {
            return true;
          }
        }, invalid),
        true,
      );
    assert.deepEqual(
      await app.evaluate(() => globalThis.openplanExternalCheck.urls),
      [url],
    );
  } finally {
    await app.evaluate(({ shell, dialog }) => {
      shell.openExternal = globalThis.openplanExternalCheck.open;
      dialog.showMessageBox = globalThis.openplanExternalCheck.message;
      delete globalThis.openplanExternalCheck;
    });
  }
  const verify = async (bytes) => {
    const parsed = await PDFDocument.load(bytes);
    for (const sheet of parsed.getPages()) {
      const annots = sheet.node.Annots();
      assert.equal(annots.size(), 2);
      for (const ref of annots.asArray()) {
        const dict = parsed.context.lookup(ref, PDFDict);
        assert.equal(
          dict
            .lookup(PDFName.of("A"), PDFDict)
            .lookup(PDFName.of("URI"))
            .decodeText(),
          url,
        );
        assert.equal(dict.lookup(PDFName.of("QuadPoints"), PDFArray).size(), 8);
      }
    }
  };
  const saved = path.join(folder, "automatic-links.ops");
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
  }, saved);
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await page.getByText("Editable project saved", { exact: true }).waitFor();
  const archive = await JSZip.loadAsync(await fs.readFile(saved));
  const project = JSON.parse(
    await archive.file("project.json").async("string"),
  );
  assert.deepEqual(
    await archive
      .file(`sources/${project.sourceDocuments[0].id}.pdf`)
      .async("uint8array"),
    original,
  );
  await verify(await archive.file("document.pdf").async("uint8array"));
  for (const mode of ["annotations", "flattened"]) {
    const file = path.join(folder, `automatic-${mode}.pdf`);
    await app.evaluate(({ dialog }, file) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
    }, file);
    await page.getByLabel("PDF export mode").selectOption(mode);
    await page.getByRole("button", { name: "Export PDF", exact: true }).click();
    await page.locator(".busy-shield").waitFor({ state: "hidden" });
    await verify(await fs.readFile(file));
  }
  await page.getByLabel("Open PDF or project").setInputFiles(saved);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await page
    .getByRole("button", { name: "Automatic links", exact: true })
    .click();
  await auto.getByLabel("Reference text", { exact: true }).fill("A101");
  await auto
    .getByRole("button", { name: "Preview links", exact: true })
    .click();
  await auto
    .getByText(
      "0 candidate links · 2 sheets examined · 4 overlapping or outside-crop matches skipped.",
      { exact: true },
    )
    .waitFor();
  await auto.getByRole("button", { name: "Close", exact: true }).click();
  console.log(
    "Native external/automatic links passed: exact URL confirmation/cancel/browser handoff, unsafe protocol rejection, batch undo/redo, glyph quads, duplicate prevention, original preservation, project reopen and both PDF exports.",
  );
}
