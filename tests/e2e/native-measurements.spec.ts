import { test, expect, type Page } from "@playwright/test";
import { PDFDocument, PDFDict, PDFName, PDFArray, PDFNumber } from "pdf-lib";
import fs from "node:fs/promises";
import { nativeMeasurementFixture } from "../fixtures/native-measurements";
import { loadProject } from "../../src/project";
import { inspectAnnotations } from "../../src/annotation-data";
import { convertNativeAnnotations } from "../../src/native-import";
import { measurement } from "../../src/model";
async function download(page: Page, button: string, path: string) {
  const event = page.waitForEvent("download");
  await page.getByRole("button", { name: button, exact: true }).click();
  await (await event).saveAs(path);
  return new Uint8Array(await fs.readFile(path));
}
test("native measurements convert with an explicit polygon choice, undo and calibrated project/PDF round trips", async ({
  page,
}, info) => {
  const source = await nativeMeasurementFixture();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "survey.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(source),
  });
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  const rows = page.locator(".register tbody tr");
  await page
    .getByRole("button", { name: "Convert supported markups", exact: true })
    .click();
  await expect(page.getByLabel("Closed polygon measurements")).toHaveValue(
    "preserve",
  );
  await page.getByRole("button", { name: "Close native conversion" }).click();
  await expect(rows).toHaveCount(0);
  await page
    .getByRole("button", { name: "Convert supported markups", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Convert supported annotations", exact: true })
    .click();
  await expect(rows).toHaveCount(8);
  await expect(rows.nth(0)).toContainText("8.54 ft");
  await expect(rows.nth(1)).toContainText("8 m");
  await expect(rows.nth(2)).toContainText("15 m");
  await expect(page.locator(".annotation-coverage")).toContainText(
    "explicit area or perimeter",
  );
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(rows).toHaveCount(0);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(rows).toHaveCount(8);
  await page
    .getByRole("button", { name: "Convert supported markups", exact: true })
    .click();
  await page.getByLabel("Closed polygon measurements").selectOption("area");
  await page
    .getByRole("button", { name: "Convert supported annotations", exact: true })
    .click();
  await expect(rows).toHaveCount(10);
  await expect(rows.filter({ hasText: "Slab quantity" }).first()).toContainText(
    "12.5 m²",
  );
  const archive = await download(
    page,
    "Save project",
    info.outputPath("measurements.ops"),
  );
  const saved = await loadProject(archive.buffer as ArrayBuffer);
  expect(saved.pdf).toEqual(source);
  expect(saved.project.markups.filter((m) => m.kind === "area")).toHaveLength(
    2,
  );
  await page
    .getByLabel("Open PDF or project")
    .setInputFiles(info.outputPath("measurements.ops"));
  await expect(rows).toHaveCount(10);
  await page.getByLabel("PDF export mode").selectOption("annotations");
  const output = await download(
    page,
    "Export PDF",
    info.outputPath("measured-native.pdf"),
  );
  const pdf = await PDFDocument.load(output);
  for (const sheet of pdf.getPages()) {
    const annots = sheet.node.Annots()!;
    expect(annots.size()).toBe(6);
    const dicts = Array.from({ length: annots.size() }, (_, i) =>
      annots.lookup(i, PDFDict),
    );
    const line = dicts.find(
      (d) =>
        d.has(PDFName.of("OpenPlan")) &&
        d.has(PDFName.of("Measure")) &&
        d.lookup(PDFName.of("Subtype"))?.toString() === "/Line",
    )!;
    const metric = line.lookup(PDFName.of("Measure"), PDFDict);
    const factor = (key: string) =>
      metric
        .lookup(PDFName.of(key), PDFArray)
        .lookup(0, PDFDict)
        .lookup(PDFName.of("C"), PDFNumber)
        .asNumber();
    expect(factor("X")).toBeCloseTo(0.1);
    expect(factor("Y")).toBeCloseTo(0.2);
    expect(factor("D")).toBe(1);
    expect(factor("A")).toBe(1);
    expect(metric.lookup(PDFName.of("CYX"), PDFNumber).asNumber()).toBe(1);
    const perimeter = dicts.find(
      (d) =>
        d.lookup(PDFName.of("Vertices")) instanceof PDFArray &&
        (d.lookup(PDFName.of("Vertices")) as PDFArray).size() === 10,
    )!;
    expect(perimeter.lookup(PDFName.of("Subtype"))?.toString()).toBe(
      "/PolyLine",
    );
    expect(perimeter.lookup(PDFName.of("IT"))?.toString()).toBe(
      "/PolyLineDimension",
    );
    for (const dict of dicts) {
      if (dict.has(PDFName.of("OpenPlan")))
        expect(dict.has(PDFName.of("IC"))).toBe(false);
      dict.delete(PDFName.of("OpenPlan"));
    }
  }
  const reopened = await inspectAnnotations(output, "measured-native.pdf");
  for (const m of reopened.project.markups) {
    const previous = saved.project.markups.find((v) => v.id === m.id)!;
    expect(m.page).toBe(previous.page);
    expect(m.calibration).toEqual(previous.calibration);
    expect(measurement(m)).toEqual(measurement(previous));
  }
  const foreign = await pdf.save(),
    inspected = await inspectAnnotations(foreign, "native-only.pdf");
  expect(inspected.project.markups).toHaveLength(0);
  const converted = await convertNativeAnnotations(foreign, inspected.project, {
    polygonMeasurement: "area",
  });
  expect(converted.converted).toBe(10);
  expect(converted.project.markups.every((m) => m.fillOpacity === 0)).toBe(
    true,
  );
  expect(converted.project.markups.map((m) => measurement(m))).toEqual(
    reopened.project.markups.map((m) => measurement(m)),
  );
  await page
    .getByLabel("Open PDF or project")
    .setInputFiles(info.outputPath("measured-native.pdf"));
  await expect(rows).toHaveCount(10);
  await page.getByLabel("PDF export mode").selectOption("flattened");
  const flat = await PDFDocument.load(
    await download(page, "Export PDF", info.outputPath("measured-flat.pdf")),
  );
  expect(flat.getPages().map((p) => p.node.Annots()?.size())).toEqual([1, 1]);
  await page.screenshot({
    path: info.outputPath("measurements.png"),
    fullPage: true,
  });
  expect(errors).toEqual([]);
});
