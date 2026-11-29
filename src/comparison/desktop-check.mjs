import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { expect } from "@playwright/test";
import { PDFDocument, PDFName, PDFDict, PDFArray } from "pdf-lib";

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
