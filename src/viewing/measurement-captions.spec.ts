import { expect, test, type Locator, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import { PDFDict, PDFDocument, PDFName, PDFNumber, degrees } from "pdf-lib";
import { PNG } from "pngjs";
import { emptyProject, measurement, ratioScale, type Markup } from "../model";
import { loadProject, saveProject } from "../project";
import { readCaptionLayout } from "./hand-measurement-check.mjs";

const rotations = [0, 90, 180, 270];

function measurementOn(page: number): Markup {
  return {
    id: `measurement-${page}`,
    page,
    kind: "polyline",
    points: [
      { x: 80, y: 100 },
      { x: 120, y: 100 },
      { x: 120, y: 135 },
    ],
    text: "Conduit",
    color: "#d94841",
    width: 2,
    author: "OpenPlan fixture",
    status: "Open",
    layer: "General",
    created: "2026-12-04",
    depthMeters: 0,
    showSegments: true,
    showLabel: true,
    calibration: { kind: "page", scale: ratioScale(96, "ft", 1.5) },
    captionPlacements: {
      total: { offset: { x: 110, y: 92.5 }, rotation: 22, alignment: "start" },
      segments: {
        0: { offset: { x: 125, y: 50 }, rotation: -25, alignment: "middle" },
      },
    },
  };
}

async function openProject(page: Page, source: Uint8Array, name: string) {
  await page.getByLabel("Open PDF or project").setInputFiles({
    name,
    mimeType: "application/octet-stream",
    buffer: Buffer.from(source),
  });
  await sheetNumber(page, 1);
}

async function sheetNumber(page: Page, number: number) {
  await expect(page.getByTestId("drawing-surface")).toHaveAttribute(
    "data-source-page",
    String(number),
  );
}

async function saveFile(page: Page, command: string, file: string) {
  const event = page.waitForEvent("download");
  await page.getByRole("button", { name: command, exact: true }).click();
  await (await event).saveAs(file);
  return fs.readFile(file);
}

async function captionWindow(sheet: Locator, caption: Locator) {
  const origin = (await sheet.boundingBox())!;
  const bounds = (await caption.boundingBox())!;
  const left = bounds.x - origin.x;
  const top = bounds.y - origin.y;
  return [
    Math.floor(left - 5),
    Math.floor(top - 5),
    Math.ceil(left + bounds.width + 5),
    Math.ceil(top + bounds.height + 5),
  ];
}

function redInk(png: PNG, [left, top, right, bottom]: number[]) {
  let x0 = png.width,
    y0 = png.height,
    x1 = -1,
    y1 = -1,
    pixels = 0;
  for (let y = Math.max(0, top); y < Math.min(png.height, bottom); y++) {
    for (let x = Math.max(0, left); x < Math.min(png.width, right); x++) {
      const i = (y * png.width + x) * 4;
      const [r, g, b] = png.data.subarray(i, i + 3);
      // Interpolation changes brightness when PDF.js draws a raster
      // appearance. Detect the red tint so thin rotated glyphs still count.
      if (r - Math.max(g, b) < 35) continue;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
      pixels++;
    }
  }
  expect(pixels).toBeGreaterThan(20);
  return [x0, y0, x1, y1];
}

test("moved and rotated captions render at the same locations in native and flattened PDFs across crop, UserUnit, and all page turns", async ({
  page,
}, info) => {
  const pdf = await PDFDocument.create();
  const project = emptyProject("caption-appearances.pdf");
  for (const [index, rotation] of rotations.entries()) {
    const sheet = pdf.addPage([500, 400]);
    sheet.setCropBox(40, 60, 300, 220);
    sheet.setRotation(degrees(rotation));
    sheet.node.set(PDFName.of("UserUnit"), PDFNumber.of(1.5));
    project.crops[index] = { x: 42, y: 62, width: 295, height: 215 };
    project.markups.push(measurementOn(index));
  }
  // Exercise a project-owned quarter turn in addition to native /Rotate.
  project.rotations[0] = 90;
  project.rotations[1] = 270;
  await page.goto("/");
  await openProject(
    page,
    await saveProject(project, await pdf.save()),
    "caption-appearances.ops",
  );
  const sheet = page.getByTestId("sheet");
  const surface = page.getByTestId("drawing-surface");
  const expected: { windows: number[][]; ink: ReturnType<typeof redInk>[] }[] =
    [];
  const nativeBounds: number[][][] = [];
  for (const [index, turn] of [90, 0, 180, 270].entries()) {
    await sheetNumber(page, index + 1);
    const layout = await readCaptionLayout(page);
    expect(layout[2].rotation).toBeCloseTo(((turn - 22 + 180) % 360) - 180);
    const windows = await Promise.all([
      captionWindow(
        sheet,
        surface.locator('[data-measurement-caption="total"]'),
      ),
      captionWindow(
        sheet,
        surface.locator('[data-measurement-caption="segment"]').first(),
      ),
    ]);
    const png = PNG.sync.read(
      await sheet.screenshot({
        path: info.outputPath(`editor-${index}.png`),
        scale: "css",
      }),
    );
    expected.push({
      windows,
      ink: windows.map((window) => redInk(png, window)),
    });
    if (index < 3)
      await page
        .getByRole("button", { name: "Next page", exact: true })
        .click();
  }

  for (const mode of ["annotations", "flattened"]) {
    await page.getByLabel("PDF export mode").selectOption(mode);
    const bytes = await saveFile(
      page,
      "Export PDF",
      info.outputPath(`captions-${mode}.pdf`),
    );
    const exported = await PDFDocument.load(bytes);
    for (const [index, sheet] of exported.getPages().entries()) {
      expect(sheet.getCropBox()).toEqual(project.crops[index]);
      const annotations = sheet.node.Annots();
      expect(annotations?.size() ?? 0).toBe(mode === "annotations" ? 1 : 0);
      if (mode === "annotations") {
        const annotation = exported.context.lookup(
          annotations!.get(0),
          PDFDict,
        );
        expect(annotation.has(PDFName.of("AP"))).toBe(true);
        // Suppress OpenPlan's editable overlay so the browser renders the PDF appearance itself.
        annotation.delete(PDFName.of("OpenPlan"));
      }
    }
    await openProject(page, await exported.save(), `verify-${mode}.pdf`);
    await expect(surface.locator("[data-measurement-caption]")).toHaveCount(0);
    for (const [index, reference] of expected.entries()) {
      await sheetNumber(page, index + 1);
      const png = PNG.sync.read(
        await sheet.screenshot({
          path: info.outputPath(`${mode}-${index}.png`),
          scale: "css",
        }),
      );
      for (const [caption, window] of reference.windows.entries()) {
        const ink = redInk(png, window);
        for (const [edge, baseline] of reference.ink[caption].entries())
          expect(Math.abs(ink[edge] - baseline)).toBeLessThanOrEqual(4);
        if (mode === "annotations") {
          (nativeBounds[index] ??= []).push(ink);
        } else {
          for (const [edge, baseline] of nativeBounds[index][caption].entries())
            expect(Math.abs(ink[edge] - baseline)).toBeLessThanOrEqual(2);
        }
      }
      if (index < 3)
        await page
          .getByRole("button", { name: "Next page", exact: true })
          .click();
    }
    // Export both modes from the same editable project.
    if (mode === "annotations")
      await openProject(
        page,
        await saveProject(project, await pdf.save()),
        "caption-appearances.ops",
      );
  }
});

test("duplicating and pasting captions preserves their relationship to the measurement across PDF frames", async ({
  page,
  context,
}, info) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const pdf = await PDFDocument.create();
  const first = pdf.addPage([520, 420]);
  first.node.set(PDFName.of("UserUnit"), PDFNumber.of(1.5));
  const second = pdf.addPage([540, 360]);
  second.setCropBox(18, 30, 470, 295);
  second.setRotation(degrees(90));
  second.node.set(PDFName.of("UserUnit"), PDFNumber.of(2));
  const fixture = emptyProject("caption-transfer.pdf");
  const original = measurementOn(0);
  fixture.markups = [original];
  await page.goto("/");
  await openProject(
    page,
    await saveProject(fixture, await pdf.save()),
    "caption-transfer.ops",
  );
  const initial = await readCaptionLayout(page);
  const rows = page.locator("tbody tr");
  await rows.first().click();
  await page
    .getByRole("button", { name: "Duplicate markup", exact: true })
    .click();
  await expect(rows).toHaveCount(2);
  await rows.first().click();
  await page.getByRole("button", { name: "Copy", exact: true }).click();
  await expect(page.getByText("1 markup(s) copied")).toBeVisible();
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await sheetNumber(page, 2);
  await page.getByRole("button", { name: "Paste", exact: true }).click();
  await expect(rows).toHaveCount(3);
  const placed = await readCaptionLayout(page);
  expect(placed[0].rotation).toBeCloseTo(initial[0].rotation, 8);
  expect(placed[2].rotation).toBeCloseTo(initial[2].rotation, 8);
  expect(placed[2].x - placed[0].x).toBeCloseTo(initial[2].x - initial[0].x, 8);
  expect(placed[2].y - placed[0].y).toBeCloseTo(initial[2].y - initial[0].y, 8);
  const bytes = await saveFile(
    page,
    "Save project",
    info.outputPath("caption-transfer.ops"),
  );
  const { project } = await loadProject(Uint8Array.from(bytes).buffer);
  const [source, duplicate, pasted] = project.markups;
  expect(duplicate.captionPlacements).toEqual(source.captionPlacements);
  expect(duplicate.points[0].x - source.points[0].x).toBeCloseTo(8);
  expect(duplicate.points[0].y - source.points[0].y).toBeCloseTo(-8);
  expect(pasted.page).toBe(1);
  expect(pasted.captionPlacements?.total?.offset.x).toBeCloseTo(-69.375);
  expect(pasted.captionPlacements?.total?.offset.y).toBeCloseTo(82.5);
  expect(measurement(pasted)?.value).toBeCloseTo(measurement(source)!.value, 8);
});
