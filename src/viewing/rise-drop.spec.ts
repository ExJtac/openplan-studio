import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import { PDFDict, PDFDocument, PDFHexString, PDFName } from "pdf-lib";
import { redBounds } from "../../tests/fixtures/image";
import { emptyProject, measurement } from "../model";
import { convertNativeAnnotations } from "../native-import";
import { loadProject, saveProject } from "../project";
import { expectRiseDropCaptions, verifyRiseDrop } from "./rise-drop-check.mjs";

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

function annotation(pdf: PDFDocument, index: number) {
  return pdf.context.lookup(pdf.getPage(0).node.Annots()!.get(index), PDFDict);
}

function contents(dict: PDFDict) {
  return dict.lookup(PDFName.of("Contents"), PDFHexString).decodeText();
}

test("polylength adds vertical travel in the workspace, reports, and PDF exports", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 980, height: 700 });
  await page.goto("/");
  const original = await verifyRiseDrop(
    page,
    info.outputPath("rise-drop-editor-980x700.png"),
  );
  await page.setViewportSize({ width: 1440, height: 1050 });
  const projectPath = info.outputPath("conduit.ops");
  const archive = await download(page, "Save project", projectPath);
  const snapshot = await loadProject(Uint8Array.from(archive).buffer);
  expect(snapshot.pdf).toEqual(original);
  expect(snapshot.project.version).toBe(20);
  const [mark] = snapshot.project.markups;
  expect(mark.riseDropMeters).toBe(6 * 0.3048);
  expect(measurement(mark)?.value).toBeCloseTo(13);
  const [first, bend, last] = mark.points;
  // The intrinsic quarter-turn and UserUnit put viewport x along PDF y
  // and viewport y along PDF x, each at two physical points per user unit.
  expect(bend.x - first.x).toBeCloseTo(0, 4);
  expect(bend.y - first.y).toBeCloseTo(13.5, 4);
  expect(last.x - bend.x).toBeCloseTo(9, 4);
  expect(last.y - bend.y).toBeCloseTo(0, 4);
  const csv = await download(page, "CSV", info.outputPath("conduit.csv"));
  expect(
    Number(
      csv
        .toString()
        .match(/"1","polyline","Conduit through riser","([^"]+)","ft"/)?.[1],
    ),
  ).toBeCloseTo(13);
  await page.getByRole("button", { name: "Quantities", exact: true }).click();
  const summary = page.getByRole("dialog", { name: "Quantity summary" });
  await expect(summary.getByRole("cell", { name: "13 ft" })).toBeVisible();
  await page.getByRole("button", { name: "Close quantity summary" }).click();

  await reopen(page, projectPath);
  await expectRiseDropCaptions(page);
  await page.getByRole("button", { name: "Rotate page", exact: true }).click();
  await expectRiseDropCaptions(page);
  const paper = page.getByTestId("sheet");
  const before = redBounds(
    await paper.screenshot({ path: info.outputPath("editor.png") }),
  );
  await page.getByLabel("PDF export mode").selectOption("annotations");
  const nativePath = info.outputPath("conduit-annotated.pdf");
  const native = await PDFDocument.load(
    await download(page, "Export PDF", nativePath),
  );
  expect(native.getPage(0).getRotation().angle).toBe(180);
  expect(native.getPage(0).node.Annots()?.size()).toBe(1);
  const dict = annotation(native, 0);
  expect(dict.lookup(PDFName.of("Subtype"), PDFName).asString()).toBe(
    "/PolyLine",
  );
  expect(dict.has(PDFName.of("IT"))).toBe(false);
  expect(dict.has(PDFName.of("Measure"))).toBe(false);
  expect(dict.has(PDFName.of("AP"))).toBe(true);
  expect(contents(dict)).toBe(
    "Plan length 7'-0\"\nRise/drop 6'-0\"\nTotal 13'-0\"\nConduit through riser",
  );
  const data = JSON.parse(
    dict.lookup(PDFName.of("OpenPlan"), PDFHexString).decodeText(),
  );
  expect(data).toMatchObject({
    version: 13,
    markup: { riseDropMeters: 6 * 0.3048 },
  });

  dict.delete(PDFName.of("OpenPlan"));
  const unboundPath = info.outputPath("conduit-ordinary-polyline.pdf");
  const unbound = await native.save();
  await fs.writeFile(unboundPath, unbound);
  const foreign = await convertNativeAnnotations(
    unbound,
    emptyProject("conduit.pdf"),
  );
  expect(foreign.converted).toBe(1);
  expect(foreign.project.markups[0].kind).toBe("path");
  expect(foreign.project.markups[0]).not.toHaveProperty("riseDropMeters");
  expect(measurement(foreign.project.markups[0])).toBeNull();

  await page.getByLabel("PDF export mode").selectOption("flattened");
  const flatPath = info.outputPath("conduit-flattened.pdf");
  const flat = await PDFDocument.load(
    await download(page, "Export PDF", flatPath),
  );
  expect(flat.getPage(0).node.Annots()?.size() ?? 0).toBe(0);
  await reopen(page, nativePath);
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expectRiseDropCaptions(page);
  for (const path of [unboundPath, flatPath]) {
    await reopen(page, path);
    await expect(page.locator("tbody tr")).toHaveCount(0);
    const rendered = redBounds(await paper.screenshot());
    for (const [edge, expected] of before.entries())
      expect(Math.abs(rendered[edge] - expected)).toBeLessThanOrEqual(3);
  }

  const variantsPath = info.outputPath("polylength-variants.ops");
  await fs.writeFile(
    variantsPath,
    await saveProject(
      {
        ...snapshot.project,
        markups: [
          { ...mark, id: "zero", riseDropMeters: 0 },
          {
            ...mark,
            id: "unresolved",
            showCaption: false,
            points: mark.points.map(({ x, y }) => ({ x: x + 30, y })),
            calibration: {
              kind: "unresolved",
              reason: "crossing",
              regionIds: [],
            },
          },
        ],
      },
      snapshot.pdf,
    ),
  );
  await reopen(page, variantsPath);
  const rows = page.locator("tbody tr");
  await expect(rows).toHaveCount(2);
  const unknown = rows.filter({ hasText: "Choose measurement scale" });
  await unknown.click();
  await expect(
    page.getByRole("group", { name: "Rise/drop" }).locator("dd"),
  ).toHaveText([
    "Choose measurement scale",
    "1.8288 m",
    "Choose measurement scale",
  ]);
  await page.getByLabel("PDF export mode").selectOption("annotations");
  const variants = await PDFDocument.load(
    await download(
      page,
      "Export PDF",
      info.outputPath("polylength-variants.pdf"),
    ),
  );
  const zero = annotation(variants, 0);
  expect(zero.lookup(PDFName.of("IT"), PDFName).asString()).toBe(
    "/PolyLineDimension",
  );
  expect(zero.has(PDFName.of("Measure"))).toBe(true);
  const unresolved = annotation(variants, 1);
  expect(unresolved.has(PDFName.of("IT"))).toBe(false);
  expect(unresolved.has(PDFName.of("Measure"))).toBe(false);
  expect(contents(unresolved)).toBe(
    "Plan length Choose measurement scale\nRise/drop 1.8288 m\nTotal Choose measurement scale\nConduit through riser",
  );

  await page
    .getByRole("button", { name: "Crop current sheet", exact: true })
    .click();
  await expect(page.getByTestId("crop-surface")).toBeVisible();
  await page.getByLabel("Crop right margin").fill("1");
  await page.getByRole("button", { name: "Apply crop", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Crop sheet" })).toHaveCount(0);
  await page.locator(".busy-shield").waitFor({ state: "hidden" });
  await rows.filter({ hasText: "7'-0\"" }).click();
  await page
    .getByRole("button", { name: "Edit rise/drop", exact: true })
    .click();
  await page
    .getByRole("spinbutton", { name: "Total vertical travel" })
    .fill("6");
  const apply = page.getByRole("button", {
    name: "Apply rise/drop",
    exact: true,
  });
  // Activate Undo from the focused button and submit in the same turn, before
  // the PDF for the previous crop has rendered and the busy UI has committed.
  await apply.evaluate((button: HTMLButtonElement) => {
    button.focus();
    button.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "z",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    button.form!.requestSubmit();
  });
  await expect(
    page.getByRole("button", { name: "Redo", exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "Undo", exact: true }),
  ).toBeDisabled();
  await expect(rows.filter({ hasText: "7'-0\"" })).toHaveCount(1);
});
