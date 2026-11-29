import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { expect } from "@playwright/test";
import {
  PDFDocument,
  PDFName,
  PDFDict,
  PDFArray,
  PDFRawStream,
  decodePDFRawStream,
} from "pdf-lib";

// The surrounding document verifier already opened the native review workspace.
// Keep the actual preload/IPC/file-write path; replace only its destination picker.
export async function verifyDesktopOverlay(app, page, directory) {
  await app.evaluate(({ dialog }) => {
    globalThis.__overlayPreviousSaveDialog = dialog.showSaveDialog;
    dialog.showSaveDialog = async () => ({ canceled: true });
  });
  try {
    await page
      .getByRole("button", { name: "Overlay drawings", exact: true })
      .click();
    await expect(page.getByTestId("overlay-canvas")).toBeVisible();
    await page
      .getByRole("button", { name: "Export layered PDF", exact: true })
      .click();
    await expect(
      page.getByRole("status", { name: "Overlay status" }),
    ).toContainText("Save canceled");
    await page.getByLabel("Horizontal offset (mm)").fill("");
    await expect(page.getByLabel("Horizontal offset (mm)")).toHaveValue("");
    await page.getByLabel("Horizontal offset (mm)").pressSequentially("12.7");
    await page
      .getByRole("button", { name: "Auto-align drawing", exact: true })
      .click();
    await page.getByLabel("Alignment rotation range").fill("0");
    await page.getByLabel("Alignment minimum scale").fill("100");
    await page.getByLabel("Alignment maximum scale").fill("100");
    await page
      .getByRole("button", { name: "Find alignment", exact: true })
      .click();
    await expect(
      page.getByRole("region", { name: "Alignment proposal" }),
    ).toBeVisible({ timeout: 20_000 });
    await page
      .getByRole("button", { name: "Apply proposed alignment", exact: true })
      .click();
    await expect(
      page.getByRole("status", { name: "Overlay status" }),
    ).toContainText("Automatic alignment applied");
    await expect(page.getByLabel("Horizontal offset (mm)")).toHaveValue("0");
    const alignmentPath = path.join(
      directory,
      "native-auto-aligned-overlay.pdf",
    );
    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    }, alignmentPath);
    await page
      .getByRole("button", { name: "Export layered PDF", exact: true })
      .click();
    await expect(
      page.getByRole("status", { name: "Overlay status" }),
    ).toContainText("Overlay PDF saved");
    const aligned = await PDFDocument.load(await fs.readFile(alignmentPath));
    const files = aligned.catalog
      .lookup(PDFName.of("Names"), PDFDict)
      .lookup(PDFName.of("EmbeddedFiles"), PDFDict)
      .lookup(PDFName.of("Names"), PDFArray);
    const stream = files
      .lookup(1, PDFDict)
      .lookup(PDFName.of("EF"), PDFDict)
      .lookup(PDFName.of("F"));
    assert.ok(stream instanceof PDFRawStream);
    const recipe = JSON.parse(
      new TextDecoder().decode(decodePDFRawStream(stream).decode()),
    );
    assert.ok(recipe.layers[1].automaticAlignment.score > 0.95);
    assert.deepEqual(
      recipe.layers[1].automaticAlignment.matrix,
      recipe.layers[1].matrix,
    );
    for (let i = 0; i < 6; i++)
      assert.ok(
        Math.abs(recipe.layers[1].matrix[i] - [1, 0, 0, 1, 0, 0][i]) < 0.5,
      );
    await page.getByLabel("Horizontal offset (mm)").fill("12.7");
    await page.getByLabel("Overlay layer opacity").fill("65");
    const filePath = path.join(directory, "native-layered-overlay.pdf");
    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    }, filePath);
    await page
      .getByRole("button", { name: "Export layered PDF", exact: true })
      .click();
    await expect(
      page.getByRole("status", { name: "Overlay status" }),
    ).toContainText("Overlay PDF saved");
    const output = await PDFDocument.load(await fs.readFile(filePath));
    const optional = output.catalog.lookup(PDFName.of("OCProperties"), PDFDict);
    assert.equal(optional.lookup(PDFName.of("OCGs"), PDFArray).size(), 2);
    assert.equal(
      optional
        .lookup(PDFName.of("D"), PDFDict)
        .lookup(PDFName.of("ON"), PDFArray)
        .size(),
      2,
    );
    assert.deepEqual(output.getPages()[0].getSize(), {
      width: 636,
      height: 400,
    });
    await page
      .getByRole("button", { name: "Compare differences", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Find differences", exact: true })
      .click();
    await expect(
      page.getByRole("status", { name: "Difference summary" }),
    ).toContainText("candidate", { timeout: 15_000 });
    const summary = await page
      .getByRole("status", { name: "Difference summary" })
      .textContent();
    const candidates = Number(summary.match(/(\d+) candidate/)[1]);
    assert.ok(
      candidates > 0,
      "Aligned count markups must yield candidate differences.",
    );
    await page.getByLabel("Difference review status").selectOption("Accepted");
    await page
      .getByLabel("Difference review note")
      .fill("Verified in installed desktop workflow");
    await app.evaluate(({ dialog }) => {
      dialog.showSaveDialog = async () => ({ canceled: true });
    });
    await page
      .getByRole("button", { name: "Export difference PDF", exact: true })
      .click();
    await expect(
      page.getByRole("status", { name: "Difference status" }),
    ).toContainText("Save canceled");
    const differencePath = path.join(
      directory,
      "native-drawing-differences.pdf",
    );
    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    }, differencePath);
    await page
      .getByRole("button", { name: "Export difference PDF", exact: true })
      .click();
    await expect(
      page.getByRole("status", { name: "Difference status" }),
    ).toContainText("Difference PDF saved");
    const compared = await PDFDocument.load(await fs.readFile(differencePath));
    assert.deepEqual(compared.getPage(0).getSize(), {
      width: 636,
      height: 400,
    });
    const annotations = compared.getPage(0).node.Annots();
    assert.equal(annotations.size(), candidates);
    const first = annotations.lookup(0, PDFDict);
    assert.equal(
      first.lookup(PDFName.of("Subtype"), PDFName).toString(),
      "/Square",
    );
    assert.equal(first.lookup(PDFName.of("State")).decodeText(), "Accepted");
    assert.match(
      first.lookup(PDFName.of("Contents")).decodeText(),
      /Verified in installed desktop workflow/,
    );
    const csvPath = path.join(directory, "native-drawing-differences.csv");
    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    }, csvPath);
    await page
      .getByRole("button", { name: "Export differences CSV", exact: true })
      .click();
    await expect(
      page.getByRole("status", { name: "Difference status" }),
    ).toContainText("Difference CSV saved");
    assert.match(
      await fs.readFile(csvPath, "utf8"),
      /Verified in installed desktop workflow/,
    );
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("dialog", { name: "Drawing overlays", exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("review-surface-left")).toBeVisible();
    await expect(page.getByTestId("review-surface-right")).toBeVisible();
  } finally {
    await app.evaluate(({ dialog }) => {
      dialog.showSaveDialog = globalThis.__overlayPreviousSaveDialog;
      delete globalThis.__overlayPreviousSaveDialog;
    });
  }
}
