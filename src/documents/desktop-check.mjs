import { verifyDesktopOverlay } from "../comparison/desktop-check.mjs";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { expect } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import JSZip from "jszip";

// Called by the shared source/packaged/installed desktop verifier in its isolated
// profile. Only the save destination picker is replaced; IPC and disk writes run.
export async function verifyDesktopDocuments(app, page, directory) {
  const menu = (command) =>
    app.evaluate(
      ({ Menu }, command) =>
        Menu.getApplicationMenu()
          .getMenuItemById(`document-${command}`)
          .click(),
      command,
    );
  const modifier = process.platform === "darwin" ? "Meta" : "Control";
  const pdf = await PDFDocument.create();
  pdf.addPage([600, 400]);
  const buffer = Buffer.from(await pdf.save());
  const selected = ["Desktop A.pdf", "Desktop B.pdf"].map((name) =>
    path.join(directory, name),
  );
  for (const file of selected) await fs.writeFile(file, buffer);
  await app.evaluate(({ dialog }, filePaths) => {
    dialog.showOpenDialog = async (_window, options) => {
      globalThis.__openplanOpenOptions = options;
      return { canceled: false, filePaths };
    };
  }, selected);
  await menu("open");
  await expect(page.getByRole("tab")).toHaveCount(2);
  assert.deepEqual(
    await app.evaluate(() => globalThis.__openplanOpenOptions.properties),
    ["openFile", "multiSelections"],
  );
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  await app.evaluate(({ dialog }) => {
    dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] });
  });
  await page.keyboard.press(`${modifier}+o`);
  await expect(
    page.getByRole("status", { name: "Workspace status" }),
  ).toHaveCount(0);
  await expect(page.getByRole("tab")).toHaveCount(2);
  const count = async (x) => {
    await page.getByRole("button", { name: "Count", exact: true }).click();
    await page
      .getByTestId("drawing-surface")
      .click({ position: { x, y: 100 } });
  };
  await count(100);
  const cards = page.locator(".page-card");
  await cards.first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Copy page", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Paste pages", exact: true }),
  ).toBeEnabled();
  await page.keyboard.press(`${modifier}+n`);
  await page
    .getByLabel("Document name", { exact: true })
    .fill("Desktop takeoff");
  await expect(page.getByLabel("Drawing scale", { exact: true })).toHaveCount(
    0,
  );
  await page.getByLabel("Paper size", { exact: true }).selectOption("tabloid");
  await page.getByRole("button", { name: "Create document" }).click();
  await expect(page.getByRole("tab")).toHaveCount(3);
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  await page.getByRole("button", { name: "Hand", exact: true }).click();
  await page.keyboard.press(`${modifier}+v`);
  await expect(page.getByRole("dialog", { name: "Paste pages" })).toBeVisible();
  await page.getByRole("button", { name: "Paste 1 page", exact: true }).click();
  await expect(cards).toHaveCount(2);
  await expect(page.getByTestId("drawing-surface")).toHaveAttribute(
    "data-source-page",
    "2",
  );
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.keyboard.press(`${modifier}+z`);
  await expect(cards).toHaveCount(1);
  await page.keyboard.press(`${modifier}+Shift+z`);
  await expect(cards).toHaveCount(2);
  await cards.nth(1).click();
  await page.getByTitle("Set page scale", { exact: true }).click();
  await page.getByRole("button", { name: "Calibrate from two points" }).click();
  const drawing = page.getByTestId("drawing-surface");
  await drawing.click({ position: { x: 55, y: 100 } });
  await drawing.click({ position: { x: 235, y: 100 } });
  await page.getByLabel("Known distance", { exact: true }).fill("10′ 6″");
  await page.getByRole("button", { name: "Apply to this page" }).click();
  await expect(cards.nth(1).locator(".sheet-scale")).toContainText(
    "Calibrated",
  );
  await page.keyboard.press(`${modifier}+w`);
  await page.getByRole("button", { name: "Discard and close" }).click();
  await expect(page.getByRole("tab")).toHaveCount(2);
  console.log(
    "Paper size, thumbnail context menu, cross-tab paste, undo/redo and two-point calibration passed.",
  );
  // Closing the last tab chooses its left neighbor, the unopened B PDF.
  await expect(
    page.getByRole("tab", { name: "Desktop B.pdf" }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  await expect(page.locator("tbody tr")).toHaveCount(0);
  const prompt = await app.evaluate(
    ({ BrowserWindow, dialog }) =>
      new Promise((resolve) => {
        dialog.showMessageBoxSync = (_window, options) => {
          resolve(options);
          return 0;
        };
        BrowserWindow.getAllWindows()[0].close();
      }),
  );
  assert.match(prompt.message, /all documents/);
  assert.equal(
    await app.evaluate(
      ({ BrowserWindow }) => BrowserWindow.getAllWindows().length,
    ),
    1,
  );
  await count(100);
  await count(150);
  await page.keyboard.press(`${modifier}+z`);
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.keyboard.press("Control+Shift+Tab");
  await expect(
    page.getByRole("tab", { name: "Desktop A.pdf" }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await app.evaluate(
    ({ dialog }, destinations) => {
      dialog.showSaveDialog = async (_window, options) => ({
        canceled: false,
        filePath: destinations[options.defaultPath],
      });
    },
    Object.fromEntries(
      ["Desktop A.ops", "Desktop B.ops"].map((name) => [
        name,
        path.join(directory, name),
      ]),
    ),
  );
  await menu("save-all");
  await expect(
    page.getByRole("status", { name: "Workspace status" }),
  ).toContainText("All edited projects saved");
  const project = async (name) => {
    const archive = await JSZip.loadAsync(
      await fs.readFile(path.join(directory, name)),
    );
    return JSON.parse(await archive.file("project.json").async("string"));
  };
  assert.equal((await project("Desktop A.ops")).markups.length, 1);
  assert.equal((await project("Desktop B.ops")).markups.length, 1);
  assert.equal(
    await page.getByRole("tab").getByLabel("Unsaved changes").count(),
    0,
  );
  // Native review borrows both document sessions; browsing and view rotation
  // must not modify their markups or steal the editor's undo commands.
  await menu("review");
  await expect(page.getByTestId("review-surface-left")).toBeVisible();
  await expect(page.getByTestId("review-surface-right")).toBeVisible();
  await page.getByLabel("Left zoom percent").fill("150");
  await expect(page.getByLabel("Left zoom percent")).toHaveValue("150");
  await page.getByLabel("Left zoom percent").fill("");
  await expect(page.getByLabel("Left zoom percent")).toHaveValue("");
  await page.getByLabel("Left zoom percent").pressSequentially("150");
  await expect(page.getByLabel("Left zoom percent")).toHaveValue("150");
  await page.getByLabel("Link pan and zoom").check();
  await expect(page.getByLabel("Right zoom percent")).toHaveValue("150");
  await verifyDesktopOverlay(app, page, directory);
  await page.getByLabel("Rotate right review view").click();
  await page.getByLabel("Left drawing viewport").focus();
  await page.keyboard.press(`${modifier}+z`);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await menu("review");
  await expect(page.getByTestId("review-surface-right")).toBeVisible();
  await page
    .getByRole("region", { name: "Right drawing", exact: true })
    .getByRole("button", { name: "Edit this sheet", exact: true })
    .click();
  await expect(
    page.getByRole("tab", { name: "Desktop B.pdf" }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await menu("previous");
  await expect(
    page.getByRole("tab", { name: "Desktop A.pdf" }),
  ).toHaveAttribute("aria-selected", "true");
  await menu("next");
  await expect(
    page.getByRole("tab", { name: "Desktop B.pdf" }),
  ).toHaveAttribute("aria-selected", "true");
  await count(180);
  await menu("close");
  await expect(
    page.getByRole("dialog", { name: "Save changes before closing?" }),
  ).toBeVisible();
  await app.evaluate(({ dialog }) => {
    dialog.showSaveDialog = async () => ({ canceled: true });
  });
  await page
    .getByRole("button", { name: "Save and close", exact: true })
    .click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "Your document remains open",
  );
  await expect(page.getByRole("tab")).toHaveCount(2);
  await app.evaluate(
    ({ dialog }, filePath) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    },
    path.join(directory, "Desktop B.ops"),
  );
  await page
    .getByRole("button", { name: "Save and close", exact: true })
    .click();
  await expect(page.getByRole("tab")).toHaveCount(1);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  assert.equal((await project("Desktop B.ops")).markups.length, 2);
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await menu("close");
  await expect(page.getByRole("tab", { name: "Drawing desk" })).toBeVisible();
}
