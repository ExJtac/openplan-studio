import { test, expect } from "@playwright/test";
import { PDFDocument, PDFDict, PDFName, PDFNumber, degrees } from "pdf-lib";
import fs from "node:fs/promises";
import {
  setAnnotationMetadata,
  inspectAnnotations,
} from "../../src/annotation-data";
import { saveProject, loadProject } from "../../src/project";
import type { Markup } from "../../src/model";

test("reorder, exclude, undo, restore and extract keep source sheets, measurements and annotations associated", async ({
  page,
}, info) => {
  const pdf = await PDFDocument.create();
  for (let i = 0; i < 3; i++) {
    const sheet = pdf.addPage([500 + i * 50, 400 + i * 40]);
    sheet.drawText(`SOURCE SHEET ${i + 1}`, { x: 70, y: 300, size: 18 });
  }
  pdf.getPage(2).setCropBox(30, 40, 400, 350);
  pdf.getPage(2).setRotation(degrees(90));
  pdf.getPage(2).node.set(PDFName.of("UserUnit"), PDFNumber.of(1.5));
  const measured: Markup = {
    id: "native-measure",
    page: 2,
    kind: "length",
    points: [
      { x: 100, y: 150 },
      { x: 200, y: 150 },
    ],
    color: "#d94841",
    width: 2,
    text: "Source three dimension",
    author: "Reviewer",
    status: "Open",
    layer: "General",
    created: "2026-11-28",
    depthMeters: 0,
  };
  const native = pdf.context.obj({
    Type: "Annot",
    Subtype: "Line",
    L: [100, 150, 200, 150],
    Rect: [95, 140, 205, 160],
    C: [1, 0, 0],
  });
  await setAnnotationMetadata(native, pdf.context, measured, {
    metersPerPoint: 0.01,
    unit: "m",
    label: "Calibrated",
  });
  pdf.getPage(2).node.addAnnot(pdf.context.register(native));
  const source = await pdf.save();
  const { project } = await inspectAnnotations(source, "sheets.pdf");
  project.markups.push(
    ...[0, 1, 2].map((sourcePage) => ({
      ...measured,
      id: `count-${sourcePage}`,
      kind: "count" as const,
      page: sourcePage,
      points: [{ x: 80, y: 250 }],
      text: `Source ${sourcePage + 1} count`,
    })),
  );
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "sheets.ops",
    mimeType: "application/zip",
    buffer: Buffer.from(await saveProject(project, source)),
  });
  await expect(page.locator("tbody tr")).toHaveCount(4);
  await page.getByLabel("PDF export mode").selectOption("annotations");
  await page
    .getByRole("button", { name: "Organize sheets", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Move source page 3 up", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Move source page 3 up", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Exclude source page 1", exact: true })
    .click();
  await expect(page.locator("tbody tr")).toHaveCount(3);
  const dimension = page
    .locator("tbody tr")
    .filter({ hasText: "Source three dimension" });
  await expect(dimension.locator("td").nth(1)).toHaveText("1");
  await expect(dimension).toContainText("1 m");
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.locator("tbody tr")).toHaveCount(4);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(page.locator("tbody tr")).toHaveCount(3);
  await page.getByRole("button", { name: "Quantities", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Quantity summary" }),
  ).toContainText("count");
  await page.getByRole("button", { name: "Close quantity summary" }).click();
  const saving = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  const file = info.outputPath("organized.ops");
  await (await saving).saveAs(file);
  const savedBytes = await fs.readFile(file);
  const saved = await loadProject(
    savedBytes.buffer.slice(
      savedBytes.byteOffset,
      savedBytes.byteOffset + savedBytes.byteLength,
    ) as ArrayBuffer,
  );
  expect(saved.project.pageOrder).toEqual([2, 1]);
  expect(saved.project.markups).toHaveLength(4);
  expect([...saved.pdf]).toEqual([...source]);
  expect(saved.project.annotationSources).toEqual(project.annotationSources);
  await page.getByRole("button", { name: "Open sample drawing" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Open", exact: true }),
  ).toBeEnabled();
  await page.getByLabel("Open PDF or project").setInputFiles(file);
  await expect(page.locator("tbody tr")).toHaveCount(3);
  await page.getByLabel("Search PDF text").fill("SOURCE SHEET");
  await page
    .getByRole("button", { name: "Search document", exact: true })
    .click();
  await expect(page.locator(".search-result")).toHaveCount(2);
  await expect(page.locator(".search-result").first()).toContainText(
    "SOURCE SHEET 3",
  );
  await page
    .getByRole("button", { name: "Organize sheets", exact: true })
    .click();
  await page.getByLabel("PDF export mode").selectOption("annotations");
  await page.getByLabel("Select source page 3").check();
  await page.getByLabel("Select source page 2").check();
  const extracting = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Extract 2 selected sheets", exact: true })
    .click();
  const extractedFile = info.outputPath("extracted.pdf");
  await (await extracting).saveAs(extractedFile);
  const exported = await PDFDocument.load(await fs.readFile(extractedFile));
  expect(exported.getPageCount()).toBe(2);
  expect(exported.getPage(0).getSize()).toEqual({ width: 600, height: 480 });
  expect(exported.getPage(0).getRotation().angle).toBe(90);
  expect(exported.getPage(0).getCropBox()).toEqual({
    x: 30,
    y: 40,
    width: 400,
    height: 350,
  });
  expect(exported.getPage(0).node.Annots()?.size()).toBe(2);
  expect(exported.getPage(1).node.Annots()?.size()).toBe(1);
  const imported = await inspectAnnotations(
    new Uint8Array(await fs.readFile(extractedFile)),
    "extracted.pdf",
  );
  expect(
    imported.project.markups.find((m) => m.id === "native-measure")?.page,
  ).toBe(0);
  expect(imported.project.scales[0].metersPerPoint).toBe(0.01);
  const a = exported.context.lookup(
    exported.getPage(0).node.Annots()!.get(0),
    PDFDict,
  );
  expect(a.has(PDFName.of("OpenPlan"))).toBe(true);
  await page
    .getByRole("button", { name: "Exclude source page 2", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Exclude source page 3", exact: true }),
  ).toBeDisabled();
  await page.locator("summary").filter({ hasText: "excluded sheets" }).click();
  await page
    .getByRole("button", { name: "Restore source page 1", exact: true })
    .click();
  await expect(page.locator("tbody tr")).toHaveCount(3);
  await page.screenshot({ path: info.outputPath("sheet-organizer.png") });
  await expect(page.getByRole("alert")).toHaveCount(0);
});
