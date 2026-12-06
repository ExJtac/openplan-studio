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
import { measurement } from "../model";
import { loadProject, saveProject } from "../project";
import { expectWallArea, verifyWallArea } from "./wall-area-check.mjs";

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

test("wall runs, opening deductions and unavailable totals survive editing, reporting and export", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 980, height: 700 });
  await page.goto("/");
  const original = await verifyWallArea(page, {
    capture: (stage) =>
      page.screenshot({ path: info.outputPath(`wall-${stage}-980x700.png`) }),
    inspectExcluded: async () => {
      const register = await download(
        page,
        "CSV",
        info.outputPath("recalculated-register.csv"),
      );
      expect(register.toString()).toMatch(
        /"wall-area","West wall takeoff","","".*"Openings exceed gross wall area/,
      );
      const quantities = page.getByRole("button", {
        name: "Quantities",
        exact: true,
      });
      await quantities.click();
      const report = await download(
        page,
        "Export quantity CSV",
        info.outputPath("recalculated-quantity.csv"),
      );
      expect(report.toString()).toMatch(
        /"wall-area","General","","","1","[^"]+","Openings exceed gross wall area/,
      );
      await page
        .getByRole("button", { name: "Close quantity summary" })
        .click();
    },
  });
  await page.setViewportSize({ width: 1440, height: 1050 });
  const projectPath = info.outputPath("west-walls.ops");
  const archive = await download(page, "Save project", projectPath);
  const { project, pdf } = await loadProject(Uint8Array.from(archive).buffer);
  expect(pdf).toEqual(original);
  expect(project.version).toBe(22);
  const [mark] = project.markups;
  expect(mark.wall?.closed).toBe(true);
  expect(mark.wall?.heightMeters).toBe(8 * 0.3048);
  expect(mark.wall?.openings).toEqual([
    {
      id: expect.any(String),
      name: "Doors",
      widthMeters: 1.5 * 0.3048,
      heightMeters: 2 * 0.3048,
      count: 8,
    },
    {
      id: expect.any(String),
      name: "Windows",
      widthMeters: 0.5 * 0.3048,
      heightMeters: 0.3048,
      count: 2,
    },
  ]);
  expect(mark.wall!.openings[0].id).not.toBe(mark.wall!.openings[1].id);
  expect(mark.captionPlacements?.segments?.[2]).toBeDefined();
  const [first, bend, last] = mark.points;
  expect(bend.x - first.x).toBeCloseTo(0, 4);
  expect(bend.y - first.y).toBeCloseTo(27, 4);
  expect(last.x - bend.x).toBeCloseTo(18, 4);
  expect(last.y - bend.y).toBeCloseTo(0, 4);
  expect(measurement(mark)?.value).toBeCloseTo(71);
  const register = await download(
    page,
    "CSV",
    info.outputPath("west-walls.csv"),
  );
  expect(
    Number(
      register
        .toString()
        .match(/"wall-area","West wall takeoff","([^"]+)","ft²"/)?.[1],
    ),
  ).toBeCloseTo(71);

  await reopen(page, projectPath);
  await expectWallArea(page);
  const paper = page.getByTestId("sheet");
  // PDF.js blends thin stamp glyphs with white. Use red chroma so lighter
  // antialiased edges still contribute to the same geometric bounds.
  const redChroma = 35;
  const before = redBounds(
    await paper.screenshot({ path: info.outputPath("wall-editor-paper.png") }),
    redChroma,
  );
  await page.getByLabel("PDF export mode").selectOption("annotations");
  const nativePath = info.outputPath("west-walls-annotated.pdf");
  const native = await PDFDocument.load(
    await download(page, "Export PDF", nativePath),
  );
  const sheet = native.getPage(0);
  expect(sheet.getRotation().angle).toBe(90);
  expect(sheet.getCropBox()).toEqual({ x: 20, y: 30, width: 250, height: 220 });
  expect(sheet.node.lookup(PDFName.of("UserUnit"), PDFNumber).asNumber()).toBe(
    2,
  );
  expect(sheet.node.Annots()?.size()).toBe(1);
  const stamp = native.context.lookup(sheet.node.Annots()!.get(0), PDFDict);
  expect(stamp.lookup(PDFName.of("Subtype"), PDFName).asString()).toBe(
    "/Stamp",
  );
  expect(stamp.has(PDFName.of("AP"))).toBe(true);
  for (const name of ["IT", "Measure", "Vertices", "IC", "BS"])
    expect(stamp.has(PDFName.of(name))).toBe(false);
  expect(stamp.lookup(PDFName.of("Contents"), PDFHexString).decodeText()).toBe(
    [
      "Plan run 12'-0\"",
      "Wall height 8'-0\"",
      "Gross wall area 96 ft²",
      "Opening deductions 25 ft²",
      "Doors: 1'-6\" × 2'-0\" × 8",
      "Windows: 0'-6\" × 1'-0\" × 2",
      "Net wall area 71 ft²",
      "West wall takeoff",
    ].join("\n"),
  );
  const key = PDFName.of("OpenPlan");
  const data = JSON.parse(stamp.lookup(key, PDFHexString).decodeText());
  expect(data).toMatchObject({
    version: 15,
    markup: { wall: mark.wall, captionPlacements: mark.captionPlacements },
  });
  stamp.delete(key);
  const ordinaryPath = info.outputPath("west-walls-ordinary-stamp.pdf");
  await fs.writeFile(ordinaryPath, await native.save());

  await page.getByLabel("PDF export mode").selectOption("flattened");
  const flatPath = info.outputPath("west-walls-flattened.pdf");
  const flat = await PDFDocument.load(
    await download(page, "Export PDF", flatPath),
  );
  expect(flat.getPage(0).node.Annots()?.size() ?? 0).toBe(0);
  await reopen(page, nativePath);
  await expectWallArea(page);
  const exports: { mode: string; bounds: number[] }[] = [];
  for (const [mode, path] of [
    ["stamp", ordinaryPath],
    ["flattened", flatPath],
  ]) {
    await reopen(page, path);
    await expect(page.locator("tbody tr")).toHaveCount(0);
    exports.push({
      mode,
      bounds: redBounds(
        await paper.screenshot({
          path: info.outputPath(`wall-${mode}-paper.png`),
        }),
        redChroma,
      ),
    });
  }

  const batchPath = info.outputPath("many-wall-exclusions.ops");
  await fs.writeFile(
    batchPath,
    await saveProject(
      {
        ...project,
        markups: Array.from({ length: 12 }, (_, i) => ({
          ...mark,
          id: `invalid-wall-${i}`,
          wall: {
            ...mark.wall!,
            openings: [
              {
                ...mark.wall!.openings[0],
                name: `LongWallOpeningName${"X".repeat(90)}${i + 1}`,
                heightMeters: 10,
              },
            ],
          },
        })),
      },
      pdf,
    ),
  );
  await page.setViewportSize({ width: 980, height: 700 });
  await reopen(page, batchPath);
  await page.getByRole("button", { name: "Quantities", exact: true }).click();
  const summary = page.getByRole("dialog", { name: "Quantity summary" });
  await expect(summary).toContainText(
    "12 measurement(s) excluded from totals.",
  );
  const reasons = summary.getByRole("list");
  await expect(reasons.getByRole("listitem")).toHaveCount(12);
  const bounds = await reasons.evaluate((element) => ({
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
    gap: element.scrollWidth - element.clientWidth,
  }));
  expect(bounds.scrollHeight).toBeGreaterThan(bounds.clientHeight);
  expect(bounds.gap).toBeLessThanOrEqual(1);
  await expect(
    summary.getByRole("button", { name: "Export quantity CSV" }),
  ).toBeInViewport();
  for (const { mode, bounds } of exports)
    for (const [index, edge] of before.entries())
      expect(
        Math.abs(edge - bounds[index]),
        `${mode} bounds ${bounds} versus editor ${before}`,
      ).toBeLessThanOrEqual(3);
});
