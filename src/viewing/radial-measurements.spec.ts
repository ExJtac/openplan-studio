import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
} from "pdf-lib";
import { redBounds } from "../../tests/fixtures/image";
import { measurement } from "../model";
import { loadProject } from "../project";
import {
  expectRadialCaptions,
  verifyRadialMeasurements,
} from "./radial-measurement-check.mjs";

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

test("radius and diameter draw, edit and export exact directional quantities on a rotated cropped UserUnit sheet", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1008, height: 655 });
  await page.goto("/");
  const original = await verifyRadialMeasurements(page);
  await page.setViewportSize({ width: 1440, height: 1050 });
  const filename = info.outputPath("directional-dimensions.ops");
  const archive = await download(page, "Save project", filename);
  const { project, pdf } = await loadProject(Uint8Array.from(archive).buffer);
  expect(pdf).toEqual(original);
  expect(project.version).toBe(21);
  const [radius, diameter] = project.markups;
  expect(radius.kind).toBe("radius");
  expect(diameter.kind).toBe("diameter");
  // The 90° native frame places viewport x along PDF y and y along PDF x.
  expect(radius.points[0].x).toBeCloseTo(65, 4);
  expect(radius.points[0].y).toBeCloseTo(70, 4);
  expect(radius.points[1].x - radius.points[0].x).toBeCloseTo(13.5, 4);
  expect(radius.points[1].y - radius.points[0].y).toBeCloseTo(36, 4);
  expect(measurement(radius)?.value).toBeCloseTo(10);
  expect(measurement(diameter)?.value).toBeCloseTo(20);
  expect(radius.captionPlacements?.total?.rotation).toBeCloseTo(59);

  const csv = await download(page, "CSV", info.outputPath("dimensions.csv"));
  const rows = Array.from(
    csv.toString().matchAll(/"1","(radius|diameter)","[^"]*","([^"]+)","ft"/g),
  );
  expect(rows.map((row) => row[1])).toEqual(["radius", "diameter"]);
  expect(Number(rows[0][2])).toBeCloseTo(10);
  expect(Number(rows[1][2])).toBeCloseTo(20);
  await reopen(page, filename);
  await expectRadialCaptions(page);
  await page.getByRole("button", { name: "Rotate page", exact: true }).click();
  await expectRadialCaptions(page);
  const before = redBounds(
    await page
      .getByTestId("sheet")
      .screenshot({ path: info.outputPath("editor.png") }),
  );

  await page.getByLabel("PDF export mode").selectOption("annotations");
  const nativePath = info.outputPath("directional-annotations.pdf");
  const native = await PDFDocument.load(
    await download(page, "Export PDF", nativePath),
  );
  const nativeSheet = native.getPage(0);
  expect(nativeSheet.getRotation().angle).toBe(180);
  expect(nativeSheet.getCropBox()).toEqual({
    x: 20,
    y: 30,
    width: 250,
    height: 220,
  });
  const annots = nativeSheet.node.Annots()!;
  expect(annots.size()).toBe(2);
  for (const [index, mark] of project.markups.entries()) {
    const dict = native.context.lookup(annots.get(index), PDFDict);
    expect(dict.lookup(PDFName.of("Subtype"), PDFName).asString()).toBe(
      "/Line",
    );
    expect(dict.lookup(PDFName.of("IT"), PDFName).asString()).toBe(
      "/LineDimension",
    );
    expect(dict.has(PDFName.of("AP"))).toBe(true);
    const data = JSON.parse(
      dict.lookup(PDFName.of("OpenPlan"), PDFHexString).decodeText(),
    );
    expect(data.version).toBe(14);
    expect(data.markup.kind).toBe(mark.kind);
    const coords = dict.lookup(PDFName.of("L"), PDFArray);
    expect(
      Array.from({ length: coords.size() }, (_, i) =>
        coords.lookup(i, PDFNumber).asNumber(),
      ),
    ).toEqual(mark.points.flatMap(({ x, y }) => [x, y]));
    const scale = dict.lookup(PDFName.of("Measure"), PDFDict);
    const factor = (axis: string) =>
      scale
        .lookup(PDFName.of(axis), PDFArray)
        .lookup(0, PDFDict)
        .lookup(PDFName.of("C"), PDFNumber)
        .asNumber();
    expect(factor("X")).toBeCloseTo(4 / 9);
    expect(factor("Y")).toBeCloseTo(2 / 9);
    expect(
      Math.hypot(
        (coords.lookup(2, PDFNumber).asNumber() -
          coords.lookup(0, PDFNumber).asNumber()) *
          factor("X"),
        (coords.lookup(3, PDFNumber).asNumber() -
          coords.lookup(1, PDFNumber).asNumber()) *
          factor("Y"),
      ) * factor("D"),
    ).toBeCloseTo(index === 0 ? 10 : 20);
    dict.delete(PDFName.of("OpenPlan"));
  }
  const appearancePath = info.outputPath("sans-private-metadata.pdf");
  await fs.writeFile(appearancePath, await native.save());
  await page.getByLabel("PDF export mode").selectOption("flattened");
  const flattenedPath = info.outputPath("directional-flattened.pdf");
  const flattened = await PDFDocument.load(
    await download(page, "Export PDF", flattenedPath),
  );
  expect(flattened.getPage(0).node.Annots()?.size() ?? 0).toBe(0);

  await reopen(page, nativePath);
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await expectRadialCaptions(page);
  for (const path of [appearancePath, flattenedPath]) {
    await reopen(page, path);
    await expect(page.locator("tbody tr")).toHaveCount(0);
    const rendered = redBounds(await page.getByTestId("sheet").screenshot());
    for (const [edge, expected] of before.entries())
      expect(Math.abs(rendered[edge] - expected)).toBeLessThanOrEqual(3);
  }
});
