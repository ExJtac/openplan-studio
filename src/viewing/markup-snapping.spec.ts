import { expect, test } from "@playwright/test";
import fs from "node:fs/promises";
import JSZip from "jszip";
import { loadProject } from "../project";
import {
  expectedSnapMarkups,
  snapMarkupsAfterReopen,
  verifyMarkupSnapping,
} from "./markup-snapping-check.mjs";

test("snaps visible markup features in CSS space and saves only the authored PDF coordinates", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 980, height: 700 });
  await page.goto("/");
  const original = await verifyMarkupSnapping(page, () =>
    page.screenshot({ path: info.outputPath("snap-guide-980x700.png") }),
  );
  const projectPath = info.outputPath("snap-verified.ops");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await (await download).saveAs(projectPath);
  const data = await fs.readFile(projectPath);
  const snapshot = await loadProject(Uint8Array.from(data).buffer);
  const archive = await JSZip.loadAsync(data);
  const raw = JSON.parse(await archive.file("project.json")!.async("string"));
  expect(raw).not.toHaveProperty("snapToMarkup");
  expect(raw).not.toHaveProperty("snapGuide");
  expect(snapshot.pdf).toEqual(original);
  expect(snapshot.project.version).toBe(23);
  expect(snapMarkupsAfterReopen(snapshot.project.markups)).toEqual(
    expectedSnapMarkups,
  );
  await page.getByLabel("Open PDF or project").setInputFiles(projectPath);
  await expect(
    page.getByText("Document opened locally", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("checkbox", { name: "Snap to Markup", exact: true }),
  ).not.toBeChecked();
  await expect(page.getByTestId("markup-snap-guide")).toHaveCount(0);
  await expect(page.locator("tbody tr")).toHaveCount(
    snapshot.project.markups.length,
  );
  await expect(
    page.getByRole("tab", { selected: true }).getByLabel("Unsaved changes"),
  ).toHaveCount(0);
});

test("calibrate from PDF endpoints and measure to a snapped midpoint, clearing the index between pages", async ({
  page,
}) => {
  const { PDFDocument } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  const sheet = pdf.addPage([400, 300]);
  sheet.drawLine({ start: { x: 80, y: 150 }, end: { x: 320, y: 150 } });
  pdf.addPage([400, 300]).drawText("No vector paths");
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "Dimension.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await pdf.save()),
  });
  const surface = page.getByTestId("drawing-surface");
  await expect(surface).toBeVisible();
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Length").click();
  await page.keyboard.press("Control+Shift+F8");
  const status = page.getByLabel("PDF snap status");
  await expect(status).toHaveText("3 PDF snap points");
  await page.getByTitle("Set page scale", { exact: true }).click();
  await button("Calibrate from two points").click();
  const at = async (x: number, dx: number, dy: number) => {
    const box = (await surface.boundingBox())!;
    await page.mouse.move(
      box.x + (x / 400) * box.width + dx,
      box.y + box.height / 2 + dy,
    );
  };
  const guide = page.getByTestId("content-snap-guide");
  await at(80, -5, 3);
  await expect(guide).toHaveAttribute("data-target-kind", "endpoint");
  await page.mouse.down();
  await page.mouse.up();
  await at(320, 5, -3);
  await page.mouse.down();
  await page.mouse.up();
  await page.getByLabel("Known distance", { exact: true }).fill("16 ft");
  await button("Apply to this page").click();
  await button("Zoom in").click();
  await button("Length").click();
  await at(80, 5, -1);
  await page.mouse.down();
  await at(200, -4, 2);
  await expect(guide).toHaveAttribute("data-target-kind", "midpoint");
  await page.mouse.up();
  await expect(page.locator(".register tbody tr")).toContainText("8 ft");
  await button("Next page").click();
  await expect(status).toHaveText("No supported PDF linework");
  await at(200, 0, 0);
  await expect(guide).toHaveCount(0);
  await button("Previous page").click();
  await expect(status).toHaveText("3 PDF snap points");
  await page.getByRole("checkbox", { name: "Snap to Content" }).uncheck();
  await expect(status).toHaveCount(0);
});

test("paper grid and full sheet crosshair align linework without editing the PDF", async ({
  page,
}, info) => {
  const { PDFDocument } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  pdf.addPage([400, 300]);
  const original = await pdf.save();
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "Grid.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(original),
  });
  const surface = page.getByTestId("drawing-surface");
  await expect(surface).toBeVisible();
  const view = page.getByRole("menuitem", { name: "View", exact: true });
  await view.click();
  await page.getByRole("menuitem", { name: "Grid Spacing…" }).click();
  const modal = page.getByRole("dialog", { name: "Grid spacing" });
  await modal.getByLabel("Paper units").selectOption("mm");
  const spacing = modal.getByRole("spinbutton");
  await expect(spacing).toHaveValue("6.35");
  await spacing.fill("0");
  await expect(modal.getByText("Apply and show grid")).toBeDisabled();
  await spacing.fill("25.4");
  await modal.getByText("Apply and show grid").click();
  await expect(page.getByTestId("paper-grid")).toHaveCount(1);
  await view.click();
  await page
    .getByRole("menuitemcheckbox", { name: "Full Sheet Crosshair" })
    .click();
  await page.getByRole("button", { name: "Line", exact: true }).click();
  await page.keyboard.press("Control+Shift+F9");
  const box = (await surface.boundingBox())!;
  const move = async (x: number, y: number) =>
    page.mouse.move(
      box.x + (x * box.width) / 400 + 3,
      box.y + (y * box.height) / 300 - 4,
    );
  await move(72, 144);
  await expect(surface.getByTestId("grid-snap-guide")).toHaveCount(1);
  await expect(surface.getByTestId("sheet-crosshair")).toHaveAttribute(
    "d",
    "M0 144 H400 M72 0 V300",
  );
  await page.mouse.down();
  await move(288, 216);
  await page.mouse.up();
  await page.keyboard.press("Shift+F9");
  await expect(page.getByTestId("paper-grid")).toHaveCount(0);
  await page.mouse.move(10, 20);
  await expect(surface.getByTestId("sheet-crosshair")).not.toHaveAttribute(
    "d",
    /.+/,
  );
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  const file = info.outputPath("grid.ops");
  await (await pending).saveAs(file);
  const saved = await loadProject(
    Uint8Array.from(await fs.readFile(file)).buffer,
  );
  expect(saved.pdf).toEqual(original);
  expect(saved.project.markups[0].points).toEqual([
    { x: 72, y: 156 },
    { x: 288, y: 84 },
  ]);
});
