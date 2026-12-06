import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import {
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFStream,
} from "pdf-lib";
import { PNG } from "pngjs";
import { redBounds } from "../../tests/fixtures/image";
import { emptyProject, measurement } from "../model";
import { convertNativeAnnotations } from "../native-import";
import { loadProject, saveProject } from "../project";
import {
  expectArcMarkup,
  expectedArcGeometry,
  verifyArcMarkup,
} from "./arc-markup-check.mjs";

async function download(page: Page, command: string, filename: string) {
  const event = page.waitForEvent("download");
  await page.getByRole("button", { name: command, exact: true }).click();
  await (await event).saveAs(filename);
  return fs.readFile(filename);
}

async function reopen(page: Page, path: string) {
  await page.getByLabel("Open PDF or project").setInputFiles(path);
  await expect(
    page.getByText("Document opened locally", { exact: true }),
  ).toBeVisible();
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
}

function colors(bytes: Buffer) {
  const { width, height, data } = PNG.sync.read(bytes);
  const pixel = (x: number, y: number) => {
    const index = (y * width + x) * 4;
    return [...data.subarray(index, index + 3)];
  };
  const sample = (x: number, y: number, radius = 0) => {
    const column = Math.round((x * width) / 440);
    const row = Math.round((y * height) / 500);
    let strongest = pixel(column, row);
    const redChroma = ([r, g, b]: number[]) => r - Math.max(g, b);
    // Pick the best-covered ink pixel when the same subpixel stroke is rasterized differently.
    for (let dy = -radius; dy <= radius; dy++)
      for (let dx = -radius; dx <= radius; dx++) {
        const rgb = pixel(column + dx, row + dy);
        if (redChroma(rgb) > redChroma(strongest)) strongest = rgb;
      }
    return strongest;
  };
  return {
    stroke: sample(164, 200, 1),
    center: sample(164, 160),
    chord: sample(144, 140),
    stripeCross: sample(204, 160, 1),
    stripe: sample(191, 160),
  };
}

test("creates a three-point Arc markup and preserves its open curve in project and PDF exports", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 980, height: 700 });
  await page.goto("/");
  const original = await verifyArcMarkup(page, (stage) =>
    page.screenshot({ path: info.outputPath(`arc-${stage}-980x700.png`) }),
  );
  await page.setViewportSize({ width: 1440, height: 1050 });
  const projectPath = info.outputPath("arc-layout.ops");
  const saved = await download(page, "Save project", projectPath);
  const snapshot = await loadProject(Uint8Array.from(saved).buffer);
  expect(snapshot.pdf).toEqual(original);
  expect(snapshot.project.version).toBe(20);
  const arc = snapshot.project.markups.find((m) => m.kind === "arc")!;
  expect(arc.points).toEqual(expectedArcGeometry.points);
  const segment = arc.segmentArcs?.[0]!;
  expect(segment.midpoint.x).toBeCloseTo(expectedArcGeometry.midpoint.x, 11);
  expect(segment.midpoint.y).toBeCloseTo(expectedArcGeometry.midpoint.y, 11);
  expect(segment.halfSweep).toBeCloseTo(expectedArcGeometry.halfSweep, 12);
  expect(arc.calibration).toBeUndefined();
  expect(measurement(arc, snapshot.project.scales[0])).toBeNull();

  // Exercise the same authored Arc with non-default opacity over a source
  // stripe. A painted chord/sector or opacity lost in export changes controls.
  const appearancePath = info.outputPath("arc-appearance.ops");
  await fs.writeFile(
    appearancePath,
    await saveProject(
      {
        ...snapshot.project,
        markups: snapshot.project.markups.map((m) =>
          m.id === arc.id ? { ...m, opacity: 0.65 } : m,
        ),
      },
      snapshot.pdf,
    ),
  );
  await reopen(page, appearancePath);
  await expectArcMarkup(page);
  const paper = page.getByTestId("sheet");
  const editor = await paper.screenshot({
    path: info.outputPath("arc-editor-paper.png"),
  });
  const expectedColors = colors(editor);
  const { stroke, center, chord, stripeCross, stripe } = expectedColors;
  expect(stroke[0] - Math.max(stroke[1], stroke[2])).toBeGreaterThan(40);
  for (const control of [center, chord])
    expect(Math.min(...control)).toBeGreaterThan(240);
  expect(stripe[2] - stripe[0]).toBeGreaterThan(80);
  expect(stripeCross[0] - stripe[0]).toBeGreaterThan(40);

  await page.getByLabel("PDF export mode").selectOption("annotations");
  const nativePath = info.outputPath("arc-annotated.pdf");
  const native = await PDFDocument.load(
    await download(page, "Export PDF", nativePath),
  );
  const sheet = native.getPage(0);
  expect(sheet.getRotation().angle).toBe(90);
  expect(sheet.getCropBox()).toEqual({ x: 20, y: 30, width: 250, height: 220 });
  expect(sheet.node.lookup(PDFName.of("UserUnit"), PDFNumber).asNumber()).toBe(
    2,
  );
  const annots = sheet.node.Annots()!;
  expect(annots.size()).toBe(2);
  const stamp = native.context.lookup(annots.get(1), PDFDict);
  expect(stamp.lookup(PDFName.of("Subtype"), PDFName).asString()).toBe(
    "/Stamp",
  );
  expect(stamp.lookup(PDFName.of("Name"), PDFName).asString()).toBe(
    "/OpenPlanArc",
  );
  expect(stamp.lookup(PDFName.of("Contents"), PDFHexString).decodeText()).toBe(
    "Clearance arc",
  );
  expect(
    stamp
      .lookup(PDFName.of("AP"), PDFDict)
      .lookup(PDFName.of("N"), PDFStream)
      .getContentsSize(),
  ).toBeGreaterThan(0);
  for (const name of ["IT", "Measure", "Vertices", "L", "BS", "IC"])
    expect(stamp.has(PDFName.of(name))).toBe(false);
  const key = PDFName.of("OpenPlan");
  const metadata = JSON.parse(stamp.lookup(key, PDFHexString).decodeText());
  expect(metadata).toMatchObject({
    version: 13,
    markup: {
      kind: "arc",
      points: arc.points,
      segmentArcs: arc.segmentArcs,
      calibration: { kind: "imported", scale: null },
    },
  });
  stamp.delete(key);
  const unboundPath = info.outputPath("arc-ordinary-stamp.pdf");
  const unbound = await native.save();
  await fs.writeFile(unboundPath, unbound);
  const inspected = await convertNativeAnnotations(
    unbound,
    emptyProject("unbound.pdf"),
  );
  expect(inspected.project.markups.every((m) => m.kind !== "arc")).toBe(true);
  expect(inspected.coverage.preserved).toBeGreaterThanOrEqual(1);

  await page.getByLabel("PDF export mode").selectOption("flattened");
  const flatPath = info.outputPath("arc-flattened.pdf");
  const flat = await PDFDocument.load(
    await download(page, "Export PDF", flatPath),
  );
  expect(flat.getPage(0).node.Annots()?.size() ?? 0).toBe(0);
  await reopen(page, nativePath);
  await expectArcMarkup(page);
  const bounds = redBounds(editor, 25);
  for (const [path, rows, filename] of [
    [unboundPath, 1, "arc-unbound-paper.png"],
    [flatPath, 0, "arc-flattened-paper.png"],
  ] as const) {
    await reopen(page, path);
    await expect(page.locator("tbody tr")).toHaveCount(rows);
    const raster = await paper.screenshot({ path: info.outputPath(filename) });
    for (const [index, edge] of redBounds(raster, 25).entries())
      expect(Math.abs(edge - bounds[index])).toBeLessThanOrEqual(3);
    const exported = colors(raster);
    for (const probe of Object.keys(exported) as (keyof typeof exported)[])
      for (const [channel, value] of exported[probe].entries())
        expect(
          Math.abs(value - expectedColors[probe][channel]),
          `${filename} ${probe} channel ${channel}`,
        ).toBeLessThanOrEqual(15);
  }
});
