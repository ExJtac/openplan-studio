import { test, expect, type Page } from "@playwright/test";
import { PDFDocument, PDFName, PDFArray, PDFDict, PDFNumber } from "pdf-lib";
import fs from "node:fs/promises";
import { viewportFixture } from "../fixtures/viewports";
import { loadProject } from "../../src/project";
import { inspectAnnotations } from "../../src/annotation-data";
async function draw(page: Page, a: [number, number], b: [number, number]) {
  const box = (await page.getByTestId("drawing-surface").boundingBox())!;
  const point = ([x, y]: [number, number]) => ({
    x: box.x + ((x - 30) * box.width) / 580,
    y: box.y + ((420 - y) * box.height) / 380,
  });
  const from = point(a),
    to = point(b);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
  // Starting a measurement must not reflow the toolbar and move the sheet.
  expect(await page.getByTestId("drawing-surface").boundingBox()).toEqual(box);
  await page.mouse.up();
}
async function download(page: Page, button: string, path: string) {
  const event = page.waitForEvent("download");
  await page.getByRole("button", { name: button, exact: true }).click();
  await (await event).saveAs(path);
  return new Uint8Array(await fs.readFile(path));
}
test("native viewport selection, unsupported coverage and edits survive projects, deletion and both PDF export modes", async ({
  page,
}, info) => {
  const source = await viewportFixture();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "viewports.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(source),
  });
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  await expect(page.getByTestId("scale-region-overlay")).toHaveCount(2);
  await expect(page.getByLabel("Automatic region rule")).toHaveValue("pdf");
  await expect(page.locator(".scale-panel")).toContainText("Geographic region");
  const rows = page.locator(".register tbody tr");
  await page.getByRole("button", { name: "Length", exact: true }).click();
  await draw(page, [200, 150], [100, 150]);
  await expect(rows.nth(0)).toContainText("2 m");
  await page.getByLabel("Automatic region rule").selectOption("strict");
  await draw(page, [100, 80], [500, 80]);
  await expect(rows.nth(1)).toContainText("Choose measurement scale");
  await page.getByLabel("Automatic region rule").selectOption("pdf");
  await page
    .getByRole("button", { name: "Recalculate selected measurement" })
    .click();
  await expect(rows.nth(1)).toContainText("40 ft");
  await draw(page, [450, 300], [460, 300]);
  await expect(rows.nth(2)).toContainText("Choose measurement scale");
  await expect(page.locator(".measurement-calibration")).toContainText(
    "Native viewport calibration is unavailable",
  );
  await page
    .getByLabel("Measurement scale source")
    .selectOption({ label: "Architectural detail" });
  await page
    .getByRole("button", { name: "Recalculate selected measurement" })
    .click();
  await expect(rows.nth(2)).toContainText("1 ft");
  await page
    .getByRole("button", {
      name: "Edit scale region Architectural detail",
      exact: true,
    })
    .click();
  await page.getByLabel("Region name", { exact: true }).fill("Main detail");
  await page.getByRole("button", { name: "Apply region scale" }).click();
  await page
    .getByRole("button", { name: "Set drawing scale", exact: true })
    .click();
  await page.getByRole("button", { name: "Apply to this page" }).click();
  await page
    .getByRole("button", {
      name: "Delete scale region Metric detail",
      exact: true,
    })
    .click();
  await expect(rows.nth(0)).toContainText("2 m");
  const saved = await loadProject(
    (await download(page, "Save project", info.outputPath("viewports.ops")))
      .buffer as ArrayBuffer,
  );
  expect(saved.pdf).toEqual(source);
  expect(saved.project.viewportSources[0].entries).toHaveLength(3);
  expect(saved.project.scaleRegions.filter((r) => r.page === 0)).toHaveLength(
    1,
  );
  await page
    .getByLabel("Open PDF or project")
    .setInputFiles(info.outputPath("viewports.ops"));
  await expect(rows).toHaveCount(3);
  await page.getByLabel("PDF export mode").selectOption("annotations");
  const output = await download(
    page,
    "Export PDF",
    info.outputPath("native-viewports.pdf"),
  );
  const pdf = await PDFDocument.load(output),
    vp = pdf.getPage(0).node.lookup(PDFName.of("VP"), PDFArray);
  expect(vp.size()).toBe(3);
  const metric = vp.lookup(1, PDFDict).lookup(PDFName.of("Measure"), PDFDict);
  expect(metric.lookup(PDFName.of("CYX"), PDFNumber).asNumber()).toBeCloseTo(
    1 / 12,
  );
  expect(
    vp
      .lookup(2, PDFDict)
      .lookup(PDFName.of("Measure"), PDFDict)
      .lookup(PDFName.of("Subtype"), PDFName)
      .asString(),
  ).toBe("/GEO");
  const reopened = (await inspectAnnotations(output, "native-viewports.pdf"))
    .project;
  expect(reopened.scaleRegions).toEqual(saved.project.scaleRegions);
  expect(reopened.regionSelection).toEqual(saved.project.regionSelection);
  await page
    .getByLabel("Open PDF or project")
    .setInputFiles(info.outputPath("native-viewports.pdf"));
  await expect(rows.nth(0)).toContainText("2 m");
  await expect(rows.nth(1)).toContainText("40 ft");
  await expect(rows.nth(2)).toContainText("1 ft");
  await expect(
    page.getByRole("button", {
      name: "Edit scale region Main detail",
      exact: true,
    }),
  ).toBeVisible();
  await page.getByLabel("PDF export mode").selectOption("flattened");
  const flat = await PDFDocument.load(
    await download(page, "Export PDF", info.outputPath("flat-viewports.pdf")),
  );
  expect(flat.getPage(0).node.Annots()?.size() ?? 0).toBe(0);
  expect(flat.getPage(0).node.lookup(PDFName.of("VP"), PDFArray).size()).toBe(
    3,
  );
  await page.screenshot({
    path: info.outputPath("viewports.png"),
    fullPage: true,
  });
  expect(errors).toEqual([]);
});
