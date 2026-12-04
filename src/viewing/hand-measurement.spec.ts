import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import {
  verifyHandAndPolylength,
  verifyCaptionEditing,
  readCaptionLayout,
  expectCursorAnchor,
} from "./hand-measurement-check.mjs";
import { loadProject } from "../project";
import { measurement } from "../model";
import { PDFDocument, PDFName, PDFNumber, degrees } from "pdf-lib";
import { emptyProject, axisRatioScale } from "../model";
import { saveProject } from "../project";

test("hand and wheel navigation preserve drafts; fractional polylength captions survive project and editable PDF round trips", async ({
  page,
}, info) => {
  await page.goto("/");
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const original = await verifyHandAndPolylength(page);
  const expectedLayout = await verifyCaptionEditing(page);
  await page.getByRole("button", { name: "Polylength", exact: true }).click();
  const frame = (await page.locator(".viewport").boundingBox())!;
  await page.mouse.click(frame.x + 100, frame.y + 100);
  await page.mouse.move(frame.x + 200, frame.y + 150);
  await expect(
    page.getByLabel("Live measurement", { exact: true }),
  ).toBeInViewport();
  await page.screenshot({ path: info.outputPath("live-polylength.png") });
  await page.keyboard.press("Escape");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  const save = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  const projectFile = info.outputPath("measure.ops");
  await (await save).saveAs(projectFile);
  const snapshot = await loadProject(
    Uint8Array.from(await fs.readFile(projectFile)).buffer,
  );
  expect(snapshot.pdf).toEqual(original);
  const markup = snapshot.project.markups[0];
  expect(markup.points).toHaveLength(3);
  expect(markup.showSegments).toBe(true);
  expect(Object.keys(markup.captionPlacements?.segments ?? {})).toEqual(["0"]);
  expect(markup.captionPlacements?.total?.rotation).toBeCloseTo(-36);
  expect(
    markup.calibration?.kind === "page" &&
      markup.calibration.scale?.fractionDenominator,
  ).toBe(32);
  expect(measurement(markup)?.value).toBeCloseTo(3);
  await page.getByLabel("Open PDF or project").setInputFiles(projectFile);
  await expect(page.locator("tbody tr")).toContainText("3'-0\"");
  expect(await readCaptionLayout(page)).toEqual(expectedLayout);
  for (const mode of ["annotations", "flattened"]) {
    await page.getByLabel("PDF export mode").selectOption(mode);
    const exported = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export PDF", exact: true }).click();
    const target = info.outputPath(`${mode}.pdf`);
    await (await exported).saveAs(target);
  }
  await page
    .getByLabel("Open PDF or project")
    .setInputFiles(info.outputPath("annotations.pdf"));
  await expect(page.locator("tbody tr")).toContainText("3'-0\"");
  await expect(
    page
      .getByTestId("drawing-surface")
      .locator('[data-measurement-caption="segment"]'),
  ).toHaveCount(2);
  expect(await readCaptionLayout(page)).toEqual(expectedLayout);
  await page.screenshot({
    path: info.outputPath("polylength.png"),
    fullPage: true,
  });
  expect(errors).toEqual([]);
});

test("cursor zoom and constrained polylength honor cropped rotated sheets and PDF UserUnit", async ({
  page,
}, info) => {
  await page.goto("/");
  for (const rotation of [0, 90, 180, 270]) {
    const pdf = await PDFDocument.create(),
      sheet = pdf.addPage([1500, 1100]);
    sheet.setCropBox(20, 30, 1400, 1000);
    sheet.setRotation(degrees(rotation));
    sheet.node.set(PDFName.of("UserUnit"), PDFNumber.of(2));
    const project = emptyProject(`Rotated ${rotation}`);
    project.scales[0] = {
      ...axisRatioScale(96, 192, "ft", 2, rotation),
      lengthFormat: "feet-inches",
      fractionDenominator: 32,
    };
    const source = await saveProject(project, await pdf.save());
    await page.getByLabel("Open PDF or project").setInputFiles({
      name: `rotated-${rotation}.ops`,
      mimeType: "application/octet-stream",
      buffer: Buffer.from(source),
    });
    const surface = page.getByTestId("drawing-surface"),
      host = page.locator(".viewport");
    await expect(surface).toBeVisible();
    const frame = (await host.boundingBox())!;
    const x = frame.x + frame.width / 2,
      y = frame.y + frame.height / 2;
    await host.evaluate((e) => e.scrollTo(300, 300));
    const before = (await surface.boundingBox())!;
    await page.mouse.move(x, y);
    await page.mouse.wheel(0, -100);
    await expect
      .poll(async () => (await surface.boundingBox())!.width)
      .toBeGreaterThan(before.width * 1.2);
    const after = (await surface.boundingBox())!;
    expectCursorAnchor(before, after, { x, y });
    const pixelsPerPdfUnit = after.width / (rotation % 180 === 0 ? 1400 : 1000);
    await page.getByRole("button", { name: "Polylength", exact: true }).click();
    await page.mouse.click(x, y);
    await page.keyboard.down("Shift");
    await page.mouse.click(x + 9 * pixelsPerPdfUnit, y + pixelsPerPdfUnit);
    await page.keyboard.up("Shift");
    await page.keyboard.press("Enter");
    await expect(page.locator("tbody tr")).toHaveCount(1);
    const saved = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "Save project", exact: true })
      .click();
    const file = info.outputPath(`rotated-${rotation}.ops`);
    await (await saved).saveAs(file);
    const result = await loadProject(
      Uint8Array.from(await fs.readFile(file)).buffer,
    );
    const m = result.project.markups[0];
    expect(measurement(m)?.value).toBeCloseTo((Math.hypot(9, 1) * 2) / 9, 3);
    const [a, b] = m.points;
    expect(rotation % 180 === 0 ? a.y - b.y : a.x - b.x).toBeCloseTo(0, 8);
    // A text input owns H and Space; they must not switch tools or pan.
    await page.getByLabel("Label / comment", { exact: true }).fill("H Space");
    await expect(
      page.getByLabel("Label / comment", { exact: true }),
    ).toHaveValue("H Space");
  }
});
