import { test, expect, type Page, type TestInfo } from "@playwright/test";
import {
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFDict,
  PDFArray,
  PDFRawStream,
  PDFHexString,
  PDFString,
  decodePDFRawStream,
  concatTransformationMatrix,
  degrees,
} from "pdf-lib";
import fs from "node:fs/promises";
import { adjustment, pdfPlacement, transform, type Matrix } from "./geometry";
import { loadProject } from "../project";

async function fixture(mode: "deskew" | "quarter" | "crop" = "deskew") {
  const expected: Matrix =
    mode === "quarter"
      ? [0, 1, -1, 0, 600, 0]
      : mode === "crop"
        ? [1, 0, 0, 1, 13.5, -21]
        : adjustment(16, -12, 2.7, 1.035);
  const inputs = [];
  for (let revision = 0; revision < 2; revision++) {
    const pdf = await PDFDocument.create(),
      paper =
        revision && mode === "quarter"
          ? { width: 400, height: 600 }
          : { width: 600, height: 400 };
    const page = pdf.addPage([paper.width, paper.height]);
    if (mode === "crop") {
      page.setCropBox(50, 40, 500, 320);
      page.setRotation(degrees(90));
      page.node.set(PDFName.of("UserUnit"), PDFNumber.of(1.5));
      if (revision)
        page.pushOperators(concatTransformationMatrix(1, 0, 0, 1, 14, -9));
    } else if (revision) {
      const [a, b, c, d, e, f] = expected,
        det = a * d - b * c;
      const inverse: Matrix = [
        d / det,
        -b / det,
        -c / det,
        a / det,
        (c * f - d * e) / det,
        (b * e - a * f) / det,
      ];
      page.pushOperators(
        concatTransformationMatrix(
          ...pdfPlacement(
            inverse,
            { width: 600, height: 400 },
            { ...paper, x: 0, y: 0 },
          ),
        ),
      );
    }
    for (const [x, y, width, height] of [
      [80, 80, 400, 3],
      [80, 80, 3, 230],
      [477, 80, 3, 230],
      [80, 307, 400, 3],
      [190, 80, 3, 150],
      [80, 210, 250, 3],
      [330, 140, 3, 170],
      [245, 250, 55, 28],
      [115, 120, 24, 36],
      [390, 150, 30, 60],
    ])
      page.drawRectangle({ x, y, width, height });
    inputs.push({
      name: revision ? "Revised.pdf" : "Reference.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from(await pdf.save()),
    });
  }
  return { inputs, expected };
}
async function open(
  page: Page,
  inputs: Awaited<ReturnType<typeof fixture>>["inputs"],
) {
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles(inputs);
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  await page
    .getByRole("button", { name: "Review side by side", exact: true })
    .click();
  await expect(page.getByTestId("review-surface-right")).toBeVisible();
  await page
    .getByRole("button", { name: "Overlay drawings", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Auto-align drawing", exact: true }),
  ).toBeEnabled();
}
async function find(page: Page) {
  await page
    .getByRole("button", { name: "Find alignment", exact: true })
    .click();
  await expect(
    page.getByRole("region", { name: "Alignment proposal" }),
  ).toBeVisible({ timeout: 20_000 });
}
async function download(
  page: Page,
  info: TestInfo,
  button: string,
  name: string,
) {
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: button, exact: true }).click();
  const path = info.outputPath(name);
  await (await pending).saveAs(path);
  return { path, bytes: await fs.readFile(path) };
}
async function attachment(bytes: Uint8Array, name: string) {
  const pdf = await PDFDocument.load(bytes),
    files = pdf.catalog
      .lookup(PDFName.of("Names"), PDFDict)
      .lookup(PDFName.of("EmbeddedFiles"), PDFDict)
      .lookup(PDFName.of("Names"), PDFArray);
  for (let i = 0; i < files.size(); i += 2) {
    const key = files.lookup(i);
    if (
      !(key instanceof PDFString || key instanceof PDFHexString) ||
      key.decodeText() !== name
    )
      continue;
    const stream = files
      .lookup(i + 1, PDFDict)
      .lookup(PDFName.of("EF"), PDFDict)
      .lookup(PDFName.of("F"));
    if (!(stream instanceof PDFRawStream))
      throw new Error("Missing attachment stream");
    return JSON.parse(
      new TextDecoder().decode(decodePDFRawStream(stream).decode()),
    );
  }
  throw new Error("Attachment not found: " + name);
}
function placement(actual: Matrix, expected: Matrix, tolerance = 1) {
  for (const point of [
    { x: 100, y: 100 },
    { x: 380, y: 100 },
    { x: 240, y: 300 },
  ]) {
    const a = transform(actual, point),
      e = transform(expected, point);
    expect(Math.hypot(a.x - e.x, a.y - e.y)).toBeLessThan(tolerance);
  }
}
test("proposes and applies automatic deskew/scale, records evidence, improves difference detection and preserves source projects", async ({
  page,
}, info) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const { inputs, expected } = await fixture();
  await open(page, inputs);
  await page
    .getByRole("button", { name: "Compare differences", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Find differences", exact: true })
    .click();
  await expect(
    page.getByRole("status", { name: "Difference summary" }),
  ).toContainText("candidate");
  const before = await download(
    page,
    info,
    "Export difference PDF",
    "before-alignment.pdf",
  );
  const beforeReport = await attachment(before.bytes, "difference-report.json");
  await page.getByLabel("Close drawing differences").click();
  await page
    .getByRole("button", { name: "Auto-align drawing", exact: true })
    .click();
  await find(page);
  await page
    .getByLabel("Preview proposed alignment", { exact: true })
    .uncheck();
  await page.getByLabel("Preview proposed alignment", { exact: true }).check();
  await page.setViewportSize({ width: 980, height: 700 });
  await expect
    .poll(async () => {
      const a = await page.getByTestId("overlay-canvas").boundingBox(),
        b = await page.getByLabel("Overlay drawing viewport").boundingBox();
      return !!a && !!b && a.width <= b.width - 47 && a.height <= b.height - 47;
    })
    .toBe(true);
  await page.screenshot({ path: info.outputPath("alignment-proposal.png") });
  await page
    .getByRole("button", { name: "Apply proposed alignment", exact: true })
    .click();
  await expect(
    page.getByRole("status", { name: "Overlay status" }),
  ).toContainText("Automatic alignment applied");
  const overlay = await download(
    page,
    info,
    "Export layered PDF",
    "auto-aligned.pdf",
  );
  const recipe = await attachment(overlay.bytes, "overlay-recipe.json");
  placement(recipe.layers[1].matrix, expected);
  expect(recipe.layers[1].automaticAlignment.score).toBeGreaterThan(0.85);
  expect(recipe.layers[1].automaticAlignment.matrix).toEqual(
    recipe.layers[1].matrix,
  );
  await page
    .getByRole("button", { name: "Compare differences", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Find differences", exact: true })
    .click();
  await expect(
    page.getByRole("status", { name: "Difference summary" }),
  ).toContainText("candidate");
  const after = await download(
    page,
    info,
    "Export difference PDF",
    "after-alignment.pdf",
  );
  const afterReport = await attachment(after.bytes, "difference-report.json");
  expect(afterReport.drawings[1].automaticAlignment.matrix).toEqual(
    recipe.layers[1].matrix,
  );
  await page.keyboard.press("Escape");
  await page.getByLabel("Include editable markups", { exact: true }).uncheck();
  await expect(
    page.getByRole("button", { name: "Export layered PDF", exact: true }),
  ).toBeEnabled();
  const changedSource = await download(
    page,
    info,
    "Export layered PDF",
    "changed-source.pdf",
  );
  const changedRecipe = await attachment(
    changedSource.bytes,
    "overlay-recipe.json",
  );
  expect(changedRecipe.layers[1].matrix).toEqual(recipe.layers[1].matrix);
  expect(changedRecipe.layers[1].automaticAlignment).toBeUndefined();
  await page.getByLabel("Include editable markups", { exact: true }).check();
  await expect(
    page.getByRole("button", { name: "Export layered PDF", exact: true }),
  ).toBeEnabled();
  await page.getByLabel("Horizontal offset (mm)").fill("1");
  const adjusted = await download(
    page,
    info,
    "Export layered PDF",
    "manually-adjusted.pdf",
  );
  expect(
    (await attachment(adjusted.bytes, "overlay-recipe.json")).layers[1]
      .automaticAlignment,
  ).toBeUndefined();
  await page
    .getByRole("button", { name: "Reset alignment", exact: true })
    .click();
  await page
    .getByLabel("Horizontal offset (mm)")
    .fill(String((16 * 25.4) / 72));
  await page.getByLabel("Vertical offset (mm)").fill(String((-12 * 25.4) / 72));
  await page.getByLabel("Rotation adjustment (°)").fill("2.7");
  await page.getByLabel("Scale adjustment (%)").fill("103.5");
  await page
    .getByRole("button", { name: "Compare differences", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Find differences", exact: true })
    .click();
  await expect(
    page.getByRole("status", { name: "Difference summary" }),
  ).toContainText("candidate");
  const exact = await download(
    page,
    info,
    "Export difference PDF",
    "exact-alignment.pdf",
  );
  // Exact placement controls for PDF rasterization/resampling residuals.
  const exactReport = await attachment(exact.bytes, "difference-report.json");
  console.log("Alignment residuals", {
    before: beforeReport.changedPixels,
    automatic: afterReport.changedPixels,
    exact: exactReport.changedPixels,
  });
  expect(afterReport.changedPixels).toBeLessThan(
    beforeReport.changedPixels * 0.15,
  );
  expect(afterReport.changedPixels).toBeLessThan(
    exactReport.changedPixels * 1.25,
  );
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  const saved = await download(page, info, "Save project", "original.ops");
  const archive = await loadProject(Uint8Array.from(saved.bytes).buffer);
  expect(Buffer.from(archive.pdf)).toEqual(inputs[0].buffer);
  expect(archive.project.markups).toEqual([]);
  expect(archive.project.scales).toEqual({});
  expect(errors).toEqual([]);
});

test("automatic alignment handles quarter-turns and cropped native rotations with UserUnit", async ({
  page,
}, info) => {
  test.setTimeout(90_000);
  for (const mode of ["quarter", "crop"] as const) {
    const { inputs, expected } = await fixture(mode);
    await open(page, inputs);
    await page
      .getByRole("button", { name: "Auto-align drawing", exact: true })
      .click();
    if (mode === "quarter")
      await page
        .getByLabel("Also search quarter-turns", { exact: true })
        .check();
    else {
      await page.getByLabel("Alignment rotation range").fill("0");
      await page.getByLabel("Alignment minimum scale").fill("100");
      await page.getByLabel("Alignment maximum scale").fill("100");
    }
    await find(page);
    await page
      .getByRole("button", { name: "Apply proposed alignment", exact: true })
      .click();
    const out = await download(
      page,
      info,
      "Export layered PDF",
      `${mode}-auto-aligned.pdf`,
    );
    const recipe = await attachment(out.bytes, "overlay-recipe.json");
    placement(recipe.layers[1].matrix, expected, 1);
    if (mode === "crop")
      expect(recipe.layers[1].sourceView).toEqual({
        viewBox: [50, 40, 550, 360],
        rotation: 90,
        userUnit: 1.5,
      });
  }
});

test("canceled proposals, stale settings, blank inputs and worker shutdown preserve existing placement", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await open(page, (await fixture()).inputs);
  await page.getByLabel("Horizontal offset (mm)").fill("12.7");
  await page
    .getByRole("button", { name: "Auto-align drawing", exact: true })
    .click();
  await find(page);
  await page.getByLabel("Alignment rotation range").fill("6");
  await expect(
    page.getByRole("button", { name: "Apply proposed alignment", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("status", { name: "Alignment status" }),
  ).not.toContainText("proposal ready");
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Horizontal offset (mm)")).toHaveValue("12.7");
  const unchanged = await download(
    page,
    info,
    "Export layered PDF",
    "canceled-alignment.pdf",
  );
  expect(
    (await attachment(unchanged.bytes, "overlay-recipe.json")).layers[1].matrix,
  ).toEqual([1, 0, 0, 1, 36, 0]);
  await page
    .getByRole("button", { name: "Auto-align drawing", exact: true })
    .click();
  let release!: () => void,
    requests = 0;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  await page.route(/registration\.worker\.ts/, async (route) => {
    requests++;
    await gate;
    await route.continue();
  });
  await page
    .getByRole("button", { name: "Find alignment", exact: true })
    .click();
  await expect.poll(() => requests).toBe(1);
  await page
    .getByRole("button", { name: "Cancel search", exact: true })
    .click();
  await expect(
    page.getByRole("status", { name: "Alignment status" }),
  ).toContainText("search canceled");
  await page
    .getByRole("button", { name: "Find alignment", exact: true })
    .click();
  await expect.poll(() => requests).toBe(2);
  await page.getByLabel("Close automatic alignment").click();
  release();
  await page.unrouteAll({ behavior: "wait" });
  await expect(page.getByLabel("Horizontal offset (mm)")).toHaveValue("12.7");
  const pdf = await PDFDocument.create();
  pdf.addPage([300, 200]);
  const buffer = Buffer.from(await pdf.save());
  await open(page, [
    { name: "Blank A.pdf", mimeType: "application/pdf", buffer },
    { name: "Blank B.pdf", mimeType: "application/pdf", buffer },
  ]);
  await page
    .getByRole("button", { name: "Auto-align drawing", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Find alignment", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText("blank or uniform");
  await expect(
    page.getByRole("button", { name: "Apply proposed alignment", exact: true }),
  ).toBeDisabled();
  expect(errors).toEqual([]);
});
