import { test, expect } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import fs from "node:fs/promises";
import { loadProject } from "../project";
import { scaleRatios } from "../model";

test("create a scaled project, copy multiple thumbnails from another tab, paste and undo", async ({
  page,
}, info) => {
  await page.goto("/");
  const source = await PDFDocument.create();
  for (let i = 1; i <= 4; i++)
    source.addPage([400 + i * 10, 300]).drawText("Source " + i);
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "Source.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await source.save()),
  });
  const surface = page.getByTestId("drawing-surface");
  await expect(surface).toBeVisible();
  await page.getByRole("menuitem", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "New Project…" }).click();
  await page.getByLabel("Document name").fill("Takeoff");
  await page
    .getByLabel("Drawing scale", { exact: true })
    .selectOption("arch-48");
  await page.getByLabel("Number of sheets").fill("2");
  await page.getByRole("button", { name: "Create document" }).click();
  await expect(page.getByRole("tab", { name: /Takeoff/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  const cards = page.locator(".page-card");
  await expect(cards).toHaveCount(2);
  await page.getByRole("tab", { name: /Source.pdf/ }).click();
  await cards.nth(1).click();
  await cards.nth(3).click({ modifiers: ["ControlOrMeta"] });
  await expect(
    page.getByRole("button", { name: "Copy pages", exact: true }),
  ).toHaveText("Copy (2)");
  await page.keyboard.press("Control+c");
  await expect(
    page.getByRole("button", { name: "Paste pages", exact: true }),
  ).toBeEnabled();
  await page.getByRole("tab", { name: /Takeoff/ }).click();
  await cards.first().click();
  await page.keyboard.press("Control+v");
  const modal = page.getByRole("dialog", { name: "Paste pages" });
  await expect(modal).toContainText("Source.pdf");
  await expect(page.getByLabel("Pasted page scales")).toHaveValue("missing");
  await page.getByRole("button", { name: "Paste 2 pages" }).click();
  await expect(modal).toHaveCount(0);
  await expect(cards).toHaveCount(4);
  await expect(cards.locator(".sheet-scale")).toHaveText(
    Array(4).fill("1/4 in = 1 ft"),
  );
  await expect(surface).toHaveAttribute("data-source-page", "3");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(cards).toHaveCount(2);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(cards).toHaveCount(4);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  const file = info.outputPath("takeoff.ops");
  await (await download).saveAs(file);
  const saved = await loadProject(
    Uint8Array.from(await fs.readFile(file)).buffer,
  );
  expect(saved.project.pageOrder).toEqual([0, 2, 3, 1]);
  for (const i of [0, 1, 2, 3])
    expect(scaleRatios(saved.project.scales[i], 1, 0).horizontal).toBeCloseTo(
      48,
    );
  const sheets = await PDFDocument.load(saved.pdf);
  expect(sheets.getPages().map((p) => p.getWidth())).toEqual([
    612, 612, 420, 440,
  ]);
  await page.getByRole("tab", { name: /Source.pdf/ }).click();
  await expect(cards).toHaveCount(4);
  await cards.first().click();
  await cards.nth(2).click({ modifiers: ["Shift"] });
  await expect(
    page.getByRole("button", { name: "Copy pages", exact: true }),
  ).toHaveText("Copy (3)");
  await page.getByRole("button", { name: "Copy pages", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Paste pages", exact: true }),
  ).toHaveText("Paste (3)");
  await page.getByRole("button", { name: "Close Source.pdf" }).click();
  await expect(page.getByRole("tab")).toHaveCount(1);
  await cards.first().click();
  await page.getByRole("button", { name: "Paste pages", exact: true }).click();
  await page.getByLabel("Insert pages", { exact: true }).selectOption("before");
  await page.getByLabel("Pasted page scales").selectOption("all");
  await page.getByRole("button", { name: "Paste 3 pages" }).click();
  await expect(cards).toHaveCount(7);
  await expect(cards.first()).toHaveAttribute("aria-current", "page");
});

test("new project keyboard command supports custom scale and cancellation", async ({
  page,
}) => {
  await page.goto("/");
  await page.keyboard.press("Control+n");
  await page
    .getByLabel("Drawing scale", { exact: true })
    .selectOption("custom");
  await page.getByLabel("Scale ratio (1 to)").fill("0");
  await expect(
    page.getByRole("button", { name: "Create document" }),
  ).toBeDisabled();
  await page.getByLabel("Scale ratio (1 to)").fill("125");
  await expect(
    page.getByRole("button", { name: "Create document" }),
  ).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("tab")).toHaveCount(1);
});
