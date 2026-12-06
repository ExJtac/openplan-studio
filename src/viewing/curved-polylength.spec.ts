import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import {
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
} from "pdf-lib";
import { redBounds } from "../../tests/fixtures/image";
import { emptyProject, measurement } from "../model";
import { convertNativeAnnotations } from "../native-import";
import { loadProject } from "../project";
import {
  expectCurvedPolylength,
  verifyCurvedPolylength,
} from "./curved-polylength-check.mjs";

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

test("curved Polylength keeps editable calibrated legs, bounds and both PDF appearances", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 980, height: 700 });
  await page.goto("/");
  const original = await verifyCurvedPolylength(page, (stage) =>
    page.screenshot({ path: info.outputPath(`arc-${stage}-980x700.png`) }),
  );
  await page.setViewportSize({ width: 1440, height: 1050 });
  const projectPath = info.outputPath("curved-pipe.ops");
  const archive = await download(page, "Save project", projectPath);
  const snapshot = await loadProject(Uint8Array.from(archive).buffer);
  expect(snapshot.pdf).toEqual(original);
  expect(snapshot.project.version).toBe(22);
  const [mark] = snapshot.project.markups;
  expect(mark.points).toEqual([
    { x: 70, y: 65 },
    { x: 70, y: 95 },
    { x: 86, y: 95 },
  ]);
  expect(mark.riseDropMeters).toBe(2);
  const arc = mark.segmentArcs![0];
  expect(arc.midpoint.x).toBeCloseTo(55, 9);
  expect(arc.midpoint.y).toBeCloseTo(80, 9);
  expect(arc.halfSweep).toBeCloseTo(Math.PI / 2, 14);
  const quantity = measurement(mark)!;
  const physical = 1.5 * 2.422112055136919 + 1.6 + 2;
  expect(Math.abs(quantity.value - physical)).toBeLessThanOrEqual(
    quantity.curveBounds!.above,
  );
  expect(quantity.curveBounds!.above).toBe(quantity.curveBounds!.below);

  const register = (
    await download(page, "CSV", info.outputPath("curved-pipe-register.csv"))
  ).toString();
  const reportBounds = (csv: string) => {
    const match = csv.match(
      /"Approximate \(curved Polylength\)","([^"]+)","([^"]+)"/,
    );
    expect(match).not.toBeNull();
    expect(Number(match![1])).toBeCloseTo(quantity.curveBounds!.below, 12);
    expect(Number(match![2])).toBeCloseTo(quantity.curveBounds!.above, 12);
  };
  expect(
    Number(register.match(/"polyline","Curved pipe run","([^"]+)","m"/)?.[1]),
  ).toBeCloseTo(quantity.value, 12);
  reportBounds(register);
  await page.getByRole("button", { name: "Quantities", exact: true }).click();
  const summary = page.getByRole("dialog", { name: "Quantity summary" });
  await expect(summary).toContainText(/≈7\.23 m.*Curve length tolerance/);
  const report = (
    await download(
      page,
      "Export quantity CSV",
      info.outputPath("curved-pipe-quantity.csv"),
    )
  ).toString();
  expect(
    Number(report.match(/"polyline","General","([^"]+)","m","1","pipe"/)?.[1]),
  ).toBeCloseTo(quantity.value, 12);
  reportBounds(report);
  await page.getByRole("button", { name: "Close quantity summary" }).click();

  await reopen(page, projectPath);
  await expectCurvedPolylength(page);
  const paper = page.getByTestId("sheet");
  const editor = redBounds(
    await paper.screenshot({ path: info.outputPath("arc-editor-paper.png") }),
  );
  await page.getByLabel("PDF export mode").selectOption("annotations");
  const nativePath = info.outputPath("curved-pipe-annotated.pdf");
  const doc = await PDFDocument.load(
    await download(page, "Export PDF", nativePath),
  );
  const sheet = doc.getPage(0);
  expect(sheet.getRotation().angle).toBe(90);
  expect(sheet.getCropBox()).toEqual({ x: 20, y: 30, width: 250, height: 220 });
  expect(sheet.node.lookup(PDFName.of("UserUnit"), PDFNumber).asNumber()).toBe(
    2,
  );
  const annotations = sheet.node.Annots()!;
  expect(annotations.size()).toBe(1);
  const stamp = doc.context.lookup(annotations.get(0), PDFDict);
  expect(stamp.lookup(PDFName.of("Subtype"), PDFName).asString()).toBe(
    "/Stamp",
  );
  expect(stamp.has(PDFName.of("AP"))).toBe(true);
  for (const name of ["IT", "Measure", "Vertices", "IC", "BS"])
    expect(stamp.has(PDFName.of(name))).toBe(false);
  const contents = stamp
    .lookup(PDFName.of("Contents"), PDFHexString)
    .decodeText();
  expect(contents).toContain(
    "Plan length ≈5.23 m\nRise/drop 2 m\nTotal ≈7.23 m",
  );
  expect(contents).toMatch(
    /Curved Polylength tolerance ±.* m before numeric and display rounding/,
  );
  const key = PDFName.of("OpenPlan");
  const metadata = JSON.parse(stamp.lookup(key, PDFHexString).decodeText());
  expect(metadata).toMatchObject({
    version: 15,
    markup: { segmentArcs: mark.segmentArcs, riseDropMeters: 2 },
  });
  stamp.delete(key);
  const unboundPath = info.outputPath("curved-pipe-ordinary-stamp.pdf");
  const unbound = await doc.save();
  await fs.writeFile(unboundPath, unbound);
  const foreign = await convertNativeAnnotations(
    unbound,
    emptyProject("curved-pipe.pdf"),
  );
  expect(foreign.converted).toBe(0);
  expect(foreign.coverage.preserved).toBe(1);

  await page.getByLabel("PDF export mode").selectOption("flattened");
  const flatPath = info.outputPath("curved-pipe-flattened.pdf");
  const flat = await PDFDocument.load(
    await download(page, "Export PDF", flatPath),
  );
  expect(flat.getPage(0).node.Annots()?.size() ?? 0).toBe(0);
  await reopen(page, nativePath);
  await expectCurvedPolylength(page);
  for (const path of [unboundPath, flatPath]) {
    await reopen(page, path);
    await expect(page.locator("tbody tr")).toHaveCount(0);
    const rendered = redBounds(await paper.screenshot());
    for (const [edge, expected] of editor.entries())
      expect(Math.abs(rendered[edge] - expected)).toBeLessThanOrEqual(3);
  }
});
