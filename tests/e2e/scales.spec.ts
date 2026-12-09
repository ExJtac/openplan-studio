import { test, expect, type Page } from "@playwright/test";
import {
  PDFDocument,
  PDFDict,
  PDFArray,
  PDFName,
  PDFNumber,
  PDFHexString,
  degrees,
} from "pdf-lib";
import fs from "node:fs/promises";
import { emptyProject, type Markup } from "../../src/model";
import { saveProject, loadProject } from "../../src/project";
import { inspectAnnotations } from "../../src/annotation-data";
async function drag(
  page: Page,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
) {
  const b = (await page.getByTestId("drawing-surface").boundingBox())!;
  await page.mouse.move(b.x + x1 * b.width, b.y + y1 * b.height);
  await page.mouse.down();
  await page.mouse.move(b.x + x2 * b.width, b.y + y2 * b.height, { steps: 5 });
  await page.mouse.up();
}
async function download(page: Page, button: string, path: string) {
  const event = page.waitForEvent("download");
  await page.getByRole("button", { name: button, exact: true }).click();
  await (await event).saveAs(path);
  return fs.readFile(path);
}
async function open(page: Page) {
  const pdf = await PDFDocument.create();
  pdf.addPage([600, 400]);
  const source = await pdf.save();
  const project = emptyProject("scales.pdf");
  project.scales[0] = { metersPerPoint: 0.01, unit: "m", label: "Initial" };
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "scales.ops",
    mimeType: "application/zip",
    buffer: Buffer.from(await saveProject(project, source)),
  });
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  return source;
}
async function addRegion(
  page: Page,
  name: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
) {
  await page
    .getByRole("button", { name: "Add scale region", exact: true })
    .click();
  await drag(page, x1, y1, x2, y2);
  await page.getByLabel("Region name", { exact: true }).fill(name);
}
test("region calibration, ambiguity, fixed quantities and editable/native PDF round trips", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const source = await open(page);
  const rows = page.locator(".register tbody tr");
  await page.getByRole("button", { name: "Length", exact: true }).click();
  await drag(page, 0.2, 0.8, 0.4, 0.8);
  await expect(rows.nth(0)).toContainText("1.2 m");
  await addRegion(page, "Detail A", 0.1, 0.1, 0.6, 0.7);
  await page.getByLabel("Separate horizontal and vertical scales").check();
  await page
    .getByLabel("Horizontal scale denominator", { exact: true })
    .fill("720");
  await page
    .getByLabel("Vertical scale denominator", { exact: true })
    .fill("1440");
  await page
    .getByRole("button", { name: "Apply region scale", exact: true })
    .click();
  await page.getByRole("button", { name: "Length", exact: true }).click();
  await drag(page, 0.2, 0.2, 0.4, 0.2);
  await expect(rows.nth(1)).toContainText("30.48 m");
  await drag(page, 0.2, 0.3, 0.2, 0.5);
  await expect(rows.nth(2)).toContainText("40.64 m");
  await drag(page, 0.5, 0.5, 0.8, 0.5);
  await expect(rows.nth(3)).toContainText("Choose measurement scale");
  await page.getByRole("button", { name: "Quantities", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Quantity summary" }),
  ).toContainText("1 measurement(s) excluded");
  const quantity = await download(
    page,
    "Export quantity CSV",
    info.outputPath("quantities.csv"),
  );
  expect(quantity.toString()).toContain(
    "Measurement crosses a scale-region boundary",
  );
  await page.getByRole("button", { name: "Close quantity summary" }).click();
  await page
    .getByLabel("Measurement scale source")
    .selectOption({ label: "Detail A" });
  await page
    .getByRole("button", { name: "Recalculate selected measurement" })
    .click();
  await expect(rows.nth(3)).toContainText("45.72 m");
  await page
    .getByRole("button", { name: "Set drawing scale", exact: true })
    .click();
  await page
    .getByLabel("Scale denominator (1 : …)", { exact: true })
    .fill("1440");
  await page.getByRole("button", { name: "Apply to this page" }).click();
  await expect(rows.nth(0)).toContainText("1.2 m");
  await rows.nth(0).click();
  await page.getByLabel("Measurement scale source").selectOption("page");
  await page
    .getByRole("button", { name: "Recalculate selected measurement" })
    .click();
  await expect(rows.nth(0)).toContainText("60.96 m");
  await expect(rows.nth(1)).toContainText("30.48 m");
  await page.getByLabel("Measurement display units").selectOption("mm");
  await expect(rows.nth(0)).toContainText("60,960 mm");
  await page.getByLabel("Measurement scale source").selectOption("auto");
  await addRegion(page, "Detail B", 0.3, 0.3, 0.8, 0.8);
  await page.getByRole("button", { name: "Apply region scale" }).click();
  await page.getByRole("button", { name: "Length", exact: true }).click();
  await drag(page, 0.4, 0.4, 0.5, 0.4);
  await expect(rows.nth(4)).toContainText("Choose measurement scale");
  await expect(page.locator(".measurement-calibration")).toContainText(
    "multiple scale regions",
  );
  await page
    .getByRole("button", { name: "Delete scale region Detail B", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Recalculate selected measurement" })
    .click();
  await expect(rows.nth(4)).toContainText("15.24 m");
  await page
    .getByRole("button", { name: "Delete scale region Detail A", exact: true })
    .click();
  await expect(rows.nth(1)).toContainText("30.48 m");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(
    page.getByRole("button", {
      name: "Edit scale region Detail A",
      exact: true,
    }),
  ).toBeVisible();
  const archive = await download(
    page,
    "Save project",
    info.outputPath("regions.ops"),
  );
  const reopened = await loadProject(new Uint8Array(archive).buffer);
  expect(reopened.pdf).toEqual(source);
  expect(reopened.project.scaleRegions).toHaveLength(1);
  expect(reopened.project.markups.every((m) => m.calibration)).toBe(true);
  await page
    .getByLabel("Open PDF or project")
    .setInputFiles(info.outputPath("regions.ops"));
  await expect(rows).toHaveCount(5);
  await page.getByLabel("PDF export mode").selectOption("annotations");
  const native = await download(
    page,
    "Export PDF",
    info.outputPath("regions-native.pdf"),
  );
  const pdf = await PDFDocument.load(native);
  const dict = pdf.context.lookup(
    pdf.getPage(0).node.Annots()!.get(1),
    PDFDict,
  );
  const measure = dict.lookup(PDFName.of("Measure"), PDFDict);
  const factor = (key: string) =>
    measure
      .lookup(PDFName.of(key), PDFArray)
      .lookup(0, PDFDict)
      .lookup(PDFName.of("C"), PDFNumber)
      .asNumber();
  expect(factor("X")).toBeCloseTo(0.254);
  expect(factor("Y")).toBeCloseTo(0.508);
  expect(factor("D")).toBe(1);
  expect(factor("A")).toBe(1);
  expect(measure.lookup(PDFName.of("CYX"), PDFNumber).asNumber()).toBe(1);
  expect(measure.lookup(PDFName.of("R"), PDFHexString).decodeText()).toContain(
    "Y:",
  );
  const imported = await inspectAnnotations(
    new Uint8Array(native),
    "regions-native.pdf",
  );
  expect(imported.coverage.editable).toBe(5);
  expect(imported.project.markups.map((m) => m.calibration)).toEqual(
    reopened.project.markups.map((m) => m.calibration),
  );
  expect(imported.project.scales).toEqual(reopened.project.scales);
  expect(imported.project.scaleRegions).toEqual(reopened.project.scaleRegions);
  await page
    .getByLabel("Open PDF or project")
    .setInputFiles(info.outputPath("regions-native.pdf"));
  await expect(rows.nth(0)).toContainText("60,960 mm");
  await expect(rows.nth(1)).toContainText("30.48 m");
  await expect(rows.nth(2)).toContainText("40.64 m");
  await expect(rows).toHaveCount(5);
  await page.getByLabel("PDF export mode").selectOption("flattened");
  const flat = await PDFDocument.load(
    await download(page, "Export PDF", info.outputPath("regions-flat.pdf")),
  );
  expect(flat.getPage(0).node.Annots()?.size() ?? 0).toBe(0);
  await page.screenshot({
    path: info.outputPath("scales.png"),
    fullPage: true,
  });
  expect(errors).toEqual([]);
});
test("axis calibration follows rotated display and preserves the other axis", async ({
  page,
}, info) => {
  await open(page);
  await page.getByRole("button", { name: "Rotate page", exact: true }).click();
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  await page
    .getByRole("button", { name: "Calibrate horizontal", exact: true })
    .click();
  await drag(page, 0.2, 0.2, 0.6, 0.2);
  await page.getByLabel("Known distance").fill("16");
  await page.getByRole("button", { name: "Apply to this page" }).click();
  await page.getByRole("button", { name: "Length", exact: true }).click();
  await drag(page, 0.2, 0.3, 0.6, 0.3);
  await expect(page.locator(".register tbody tr").nth(0)).toContainText("16 m");
  await page
    .getByRole("button", { name: "Calibrate vertical", exact: true })
    .click();
  await drag(page, 0.2, 0.2, 0.2, 0.6);
  await page.getByLabel("Known distance").fill("48");
  await page.getByRole("button", { name: "Apply to this page" }).click();
  await page.getByRole("button", { name: "Length", exact: true }).click();
  await drag(page, 0.3, 0.2, 0.3, 0.6);
  await expect(page.locator(".register tbody tr").nth(1)).toContainText("48 m");
  const archive = await download(
    page,
    "Save project",
    info.outputPath("axes.ops"),
  );
  const { project } = await loadProject(new Uint8Array(archive).buffer);
  expect(project.scales[0].metersPerPoint).toBeCloseTo(0.2, 2);
  expect(project.scales[0].metersPerPointY).toBeCloseTo(0.1, 2);
  await page
    .getByRole("button", { name: "Set drawing scale", exact: true })
    .click();
  await page.getByLabel("Display units", { exact: true }).selectOption("mm");
  await page.getByRole("button", { name: "Apply to this page" }).click();
  await expect(page.locator(".register tbody tr").nth(0)).toContainText("16 m");
  await expect(page.locator(".register tbody tr").nth(1)).toContainText("48 m");
});

test("batch assignment respects source-sheet transforms, exclusions, fixed quantities and reusable presets", async ({
  page,
}, info) => {
  const pdf = await PDFDocument.create();
  for (const [i, userUnit] of [1, 2, 0.5].entries()) {
    const p = pdf.addPage([600, 400]);
    p.setRotation(degrees(i * 90));
    p.node.set(PDFName.of("UserUnit"), PDFNumber.of(userUnit));
  }
  const source = await pdf.save(),
    project = emptyProject("batch.pdf");
  project.pageOrder = [1, 0];
  project.markups = [0, 1, 2].map(
    (i) =>
      ({
        id: `page-${i}`,
        page: i,
        kind: "length",
        points: [
          { x: 100, y: 100 },
          { x: 200, y: 100 },
        ],
        color: "#d94841",
        width: 2,
        text: `Source ${i + 1}`,
        author: "Reviewer",
        status: "Open",
        layer: "General",
        created: "2026-11-28",
        depthMeters: 1,
      }) satisfies Markup,
  );
  for (const i of [0, 1, 2])
    project.scales[i] = { metersPerPoint: 0.01, unit: "m", label: "Initial" };
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "batch.ops",
    mimeType: "application/zip",
    buffer: Buffer.from(await saveProject(project, source)),
  });
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  const rows = page.locator(".register tbody tr");
  await expect(rows).toHaveCount(2);
  await page
    .getByRole("button", { name: "Set drawing scale", exact: true })
    .click();
  await page.getByLabel("Separate horizontal and vertical scales").check();
  await page
    .getByLabel("Horizontal scale denominator", { exact: true })
    .fill("720");
  await page
    .getByLabel("Vertical scale denominator", { exact: true })
    .fill("1440");
  await page.getByText("Scale presets", { exact: true }).click();
  await page.getByLabel("Preset name", { exact: true }).fill("Batch detail");
  await page
    .getByRole("button", { name: "Save current scale as preset" })
    .click();
  await expect(
    page.getByLabel("Scale preset", { exact: true }).locator("option:checked"),
  ).toHaveText("Batch detail");
  await page
    .getByText("Apply to other sheets (1 selected)", { exact: true })
    .click();
  await expect(page.getByLabel(/Apply scale to Sheet/)).toHaveCount(2);
  await page
    .getByRole("button", { name: "Select all included sheets" })
    .click();
  await page
    .getByRole("button", { name: "Apply to 2 sheets", exact: true })
    .click();
  await expect(rows.nth(0)).toContainText("1 m");
  await expect(rows.nth(1)).toContainText("1 m");
  const first = await loadProject(
    new Uint8Array(
      await download(page, "Save project", info.outputPath("batch-fixed.ops")),
    ).buffer,
  );
  expect(first.project.scales[0].metersPerPoint).toBeCloseTo(0.254);
  expect(first.project.scales[0].metersPerPointY).toBeCloseTo(0.508);
  expect(first.project.scales[1].metersPerPoint).toBeCloseTo(1.016);
  expect(first.project.scales[1].metersPerPointY).toBeCloseTo(0.508);
  expect(first.project.scales[2]).toEqual(project.scales[2]);
  await page
    .getByRole("button", { name: "Set drawing scale", exact: true })
    .click();
  await page
    .getByLabel("Recalculate measurements using the page scale")
    .check();
  await page
    .getByText("Apply to other sheets (1 selected)", { exact: true })
    .click();
  await page
    .getByRole("button", { name: "Select all included sheets" })
    .click();
  await page
    .getByRole("button", { name: "Apply to 2 sheets", exact: true })
    .click();
  await expect(rows.nth(0)).toContainText("25.4 m");
  await expect(rows.nth(1)).toContainText("101.6 m");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(rows.nth(0)).toContainText("1 m");
  await expect(rows.nth(1)).toContainText("1 m");
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(rows.nth(1)).toContainText("101.6 m");
  await download(page, "Save project", info.outputPath("batch-applied.ops"));
  await page.reload();
  await open(page);
  await page
    .getByRole("button", { name: "Set drawing scale", exact: true })
    .click();
  await page.getByText("Scale presets", { exact: true }).click();
  await page
    .getByLabel("Scale preset", { exact: true })
    .selectOption({ label: "Batch detail" });
  await expect(
    page.getByLabel("Horizontal scale denominator", { exact: true }),
  ).toHaveValue("720");
  await expect(
    page.getByLabel("Vertical scale denominator", { exact: true }),
  ).toHaveValue("1440");
  await page.getByRole("button", { name: "Delete selected preset" }).click();
  await expect(
    page.getByLabel("Scale preset", { exact: true }).locator("option"),
  ).not.toContainText(["Batch detail"]);
  await page
    .getByLabel("Scale preset", { exact: true })
    .selectOption("arch-48");
  await expect(
    page.getByLabel("Scale denominator (1 : …)", { exact: true }),
  ).toHaveValue("48");
  await expect(page.getByLabel("Display units", { exact: true })).toHaveValue(
    "ft",
  );
  await page
    .getByRole("dialog", { name: "Page scale", exact: true })
    .screenshot({ path: info.outputPath("presets.png") });
  await page.getByRole("button", { name: "Apply to this page" }).click();
  const final = await loadProject(
    new Uint8Array(
      await download(
        page,
        "Save project",
        info.outputPath("preset-applied.ops"),
      ),
    ).buffer,
  );
  expect(final.project.scales[0].metersPerPoint).toBeCloseTo(
    (0.0254 * 48) / 72,
  );
});

test("region boundary redraw keeps identity and measurements through cancel, apply, undo and reopening", async ({
  page,
}, info) => {
  const source = await open(page);
  await addRegion(page, "Movable detail", 0.1, 0.1, 0.5, 0.6);
  await page
    .getByLabel("Scale denominator (1 : …)", { exact: true })
    .fill("720");
  await page.getByRole("button", { name: "Apply region scale" }).click();
  await page.getByRole("button", { name: "Length", exact: true }).click();
  await drag(page, 0.2, 0.2, 0.4, 0.2);
  const rows = page.locator(".register tbody tr");
  await expect(rows.nth(0)).toContainText("30.48 m");
  const original = await loadProject(
    new Uint8Array(
      await download(
        page,
        "Save project",
        info.outputPath("region-before.ops"),
      ),
    ).buffer,
  );
  const redraw = page.getByRole("button", {
    name: "Redraw boundary of Movable detail",
    exact: true,
  });
  await redraw.click();
  await drag(page, 0.6, 0.6, 0.9, 0.9);
  await page.getByRole("button", { name: "Close scale dialog" }).click();
  const canceled = await loadProject(
    new Uint8Array(
      await download(
        page,
        "Save project",
        info.outputPath("region-cancel.ops"),
      ),
    ).buffer,
  );
  expect(canceled.project.scaleRegions).toEqual(original.project.scaleRegions);
  await redraw.click();
  await drag(page, 0.6, 0.6, 0.9, 0.9);
  await page.getByRole("button", { name: "Apply region scale" }).click();
  await expect(rows.nth(0)).toContainText("30.48 m");
  await page.getByRole("button", { name: "Length", exact: true }).click();
  await drag(page, 0.2, 0.3, 0.4, 0.3);
  await expect(rows.nth(1)).toContainText("1.2 m");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  const undone = await loadProject(
    new Uint8Array(
      await download(page, "Save project", info.outputPath("region-undo.ops")),
    ).buffer,
  );
  expect(undone.project.scaleRegions).toEqual(original.project.scaleRegions);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  const moved = await loadProject(
    new Uint8Array(
      await download(page, "Save project", info.outputPath("region-moved.ops")),
    ).buffer,
  );
  expect(moved.project.scaleRegions).toHaveLength(1);
  expect(moved.project.scaleRegions[0].id).toBe(
    original.project.scaleRegions[0].id,
  );
  expect(moved.project.scaleRegions[0].bounds.x).toBeCloseTo(360, 0);
  expect(moved.project.scaleRegions[0].bounds.y).toBeCloseTo(40, 0);
  expect(moved.project.markups).toEqual(original.project.markups);
  expect(moved.pdf).toEqual(source);
  await page
    .getByLabel("Open PDF or project")
    .setInputFiles(info.outputPath("region-moved.ops"));
  await expect(rows.nth(0)).toContainText("30.48 m");
  await expect(page.getByTestId("scale-region-overlay")).toHaveCount(1);
});

test("a typed sheet range selects working-order sheets for batch scale assignment", async ({
  page,
}, info) => {
  const pdf = await PDFDocument.create();
  for (let i = 0; i < 5; i++) pdf.addPage([600, 400]);
  const source = await pdf.save(),
    project = emptyProject("range.pdf");
  // Working order reverses the source and leaves source page 1 excluded.
  project.pageOrder = [4, 3, 2, 1];
  for (let i = 0; i < 5; i++)
    project.scales[i] = { metersPerPoint: 0.01, unit: "m", label: "Initial" };
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "range.ops",
    mimeType: "application/zip",
    buffer: Buffer.from(await saveProject(project, source)),
  });
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  await page
    .getByRole("button", { name: "Set drawing scale", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Page scale", exact: true });
  await dialog
    .getByLabel("Scale denominator (1 : …)", { exact: true })
    .fill("100");
  await dialog.getByLabel("Display units", { exact: true }).selectOption("m");
  await dialog
    .getByText("Apply to other sheets (1 selected)", { exact: true })
    .click();
  const range = dialog.getByLabel("Sheet range", { exact: true }),
    boxes = dialog.getByLabel(/Apply scale to Sheet/);
  await expect(boxes).toHaveCount(4);
  await expect(range).toHaveValue("1");

  // Invalid input explains itself and leaves both the selection and dialog alone.
  await range.fill("2-9");
  await range.press("Enter");
  await expect(dialog.getByRole("alert")).toContainText(
    "outside the 4 included sheets",
  );
  await expect(range).toHaveAttribute("aria-invalid", "true");
  await expect(
    dialog.getByText("Apply to other sheets (1 selected)", { exact: true }),
  ).toBeVisible();

  await range.fill("4, 1-2");
  await range.press("Enter");
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await expect(range).toHaveValue("1-2, 4");
  await expect(
    dialog.getByText("Apply to other sheets (3 selected)", { exact: true }),
  ).toBeVisible();
  for (const [index, checked] of [true, true, false, true].entries())
    await expect(boxes.nth(index)).toBeChecked({ checked });

  // Checkboxes and the range field describe the same selection.
  await boxes.nth(2).check();
  await expect(range).toHaveValue("1-4");
  await boxes.nth(2).uncheck();
  await expect(range).toHaveValue("1-2, 4");
  await range.fill("3");
  await dialog.getByRole("button", { name: "Select range" }).click();
  await expect(boxes.nth(2)).toBeChecked();
  await expect(boxes.nth(0)).not.toBeChecked();
  await range.fill("1-2, 4");
  await dialog.getByRole("button", { name: "Select range" }).click();

  await dialog
    .getByRole("button", { name: "Apply to 3 sheets", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  const saved = await loadProject(
    new Uint8Array(
      await download(page, "Save project", info.outputPath("range.ops")),
    ).buffer,
  );
  const applied = (100 * 0.0254) / 72;
  // Working sheets 1, 2 and 4 are source pages 5, 4 and 2.
  for (const sourcePage of [4, 3, 1])
    expect(saved.project.scales[sourcePage].metersPerPoint).toBeCloseTo(
      applied,
      9,
    );
  expect(saved.project.scales[2]).toEqual(project.scales[2]);
  expect(saved.project.scales[0]).toEqual(project.scales[0]);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  const undone = await loadProject(
    new Uint8Array(
      await download(page, "Save project", info.outputPath("range-undo.ops")),
    ).buffer,
  );
  expect(undone.project.scales).toEqual(project.scales);
});
