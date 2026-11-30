import { test, expect, type Page, type TestInfo } from "@playwright/test";
import {
  PDFDocument,
  PDFName,
  PDFDict,
  PDFArray,
  PDFRawStream,
  decodePDFRawStream,
  degrees,
  PDFNumber,
  PDFString,
  PDFHexString,
  rgb,
} from "pdf-lib";
import fs from "node:fs/promises";
import { inspectAnnotations } from "../annotation-data";
import { emptyProject } from "../model";
import { saveProject, loadProject } from "../project";

async function drawings(transformed = false) {
  const inputs = [];
  for (let revision = 0; revision < 2; revision++) {
    const pdf = await PDFDocument.create();
    for (let i = 0; i < (transformed ? 4 : 1); i++) {
      const page = pdf.addPage([600, 400]);
      if (transformed) {
        page.setCropBox(50, 40, 500, 320);
        page.setRotation(degrees(i * 90));
        page.node.set(PDFName.of("UserUnit"), PDFNumber.of(1.5));
      }
      page.drawRectangle({ x: 80, y: 300, width: 180, height: 12 });
      if (!transformed || revision)
        page.drawRectangle({
          x: 80,
          y: revision ? 160 : 230,
          width: 180,
          height: 12,
        });
      if (!transformed)
        page.drawRectangle({
          x: 360,
          y: 160,
          width: 35,
          height: 25,
          color: revision ? rgb(0, 76 / 255, 0) : rgb(1, 0, 0),
        });
    }
    inputs.push({
      name: revision ? "Revised.pdf" : "Previous.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from(await pdf.save()),
    });
  }
  return inputs;
}
async function open(page: Page, inputs: Awaited<ReturnType<typeof drawings>>) {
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
    page.getByRole("button", { name: "Compare differences", exact: true }),
  ).toBeEnabled();
}
async function compare(page: Page, count: number) {
  await page
    .getByRole("button", { name: "Compare differences", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Find differences", exact: true })
    .click();
  await expect(
    page.getByRole("status", { name: "Difference summary" }),
  ).toContainText(`${count} candidate`, { timeout: 15_000 });
}
async function download(
  page: Page,
  info: TestInfo,
  button: string,
  name: string,
) {
  const event = page.waitForEvent("download");
  await page.getByRole("button", { name: button, exact: true }).click();
  const path = info.outputPath(name);
  await (await event).saveAs(path);
  return { path, bytes: await fs.readFile(path) };
}
async function report(bytes: Uint8Array) {
  const pdf = await PDFDocument.load(bytes);
  const files = pdf.catalog
    .lookup(PDFName.of("Names"), PDFDict)
    .lookup(PDFName.of("EmbeddedFiles"), PDFDict)
    .lookup(PDFName.of("Names"), PDFArray);
  for (let i = 0; i < files.size(); i += 2) {
    const name = files.lookup(i);
    if (
      !(name instanceof PDFString || name instanceof PDFHexString) ||
      name.decodeText() !== "difference-report.json"
    )
      continue;
    const stream = files
      .lookup(i + 1, PDFDict)
      .lookup(PDFName.of("EF"), PDFDict)
      .lookup(PDFName.of("F"));
    if (!(stream instanceof PDFRawStream))
      throw new Error("Invalid report stream");
    return JSON.parse(
      new TextDecoder().decode(decodePDFRawStream(stream).decode()),
    );
  }
  throw new Error("Difference report attachment missing");
}
test("finds color and geometry changes, reviews and exports editable clouds, then reopens and preserves originals", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const inputs = await drawings();
  await open(page, inputs);
  // Cosmetic overlay controls do not change the underlying detection evidence.
  await page.getByLabel("Overlay layer opacity").fill("0");
  await page.getByLabel("Show drawing", { exact: true }).uncheck();
  await compare(page, 3);
  await expect(
    page.getByLabel("Difference clouds").locator("path"),
  ).toHaveCount(3);
  await page.getByLabel("Difference review status").selectOption("Accepted");
  await page
    .getByLabel("Difference review note")
    .fill('Verified revision Ω 雪, "duct"');
  await page
    .getByRole("button", { name: "Next difference", exact: true })
    .click();
  await expect(page.getByLabel("Go to difference")).toHaveValue("2");
  await page.getByLabel("Include this cloud").uncheck();
  const csv = await download(
    page,
    info,
    "Export differences CSV",
    "differences.csv",
  );
  expect(csv.bytes.toString()).toContain('"Accepted"');
  expect(csv.bytes.toString()).toContain('"false"');
  expect(csv.bytes.toString()).toContain(
    '"Previous.pdf","1","Revised.pdf","1"',
  );
  expect(csv.bytes.toString()).toContain('Verified revision Ω 雪, ""duct""');
  await page.getByLabel("Difference view zoom").selectOption("1");
  await page.setViewportSize({ width: 980, height: 700 });
  await expect
    .poll(async () => {
      const box = await page.getByTestId("overlay-canvas").boundingBox(),
        host = await page.getByLabel("Overlay drawing viewport").boundingBox();
      return (
        !!box &&
        !!host &&
        box.width <= host.width - 47 &&
        box.height <= host.height - 47
      );
    })
    .toBe(true);
  await page.screenshot({ path: info.outputPath("difference-review.png") });
  const out = await download(
    page,
    info,
    "Export difference PDF",
    "reviewed-differences.pdf",
  );
  const metadata = await report(out.bytes);
  expect(metadata.regions).toHaveLength(3);
  expect(metadata.regions[1].include).toBe(false);
  expect(
    metadata.drawings.every(
      (d: { visible: boolean; opacity: number }) =>
        d.visible && d.opacity === 1,
    ),
  ).toBe(true);
  const inspection = await inspectAnnotations(
    out.bytes,
    "reviewed-differences.pdf",
  );
  expect(inspection.coverage.editable).toBe(2);
  expect(inspection.project.markups.map((m) => m.kind)).toEqual([
    "cloud",
    "cloud",
  ]);
  expect(inspection.project.markups[0]).toMatchObject({
    status: "Accepted",
    subject: "Drawing difference 1",
    calibration: { kind: "imported", scale: null },
  });
  expect(inspection.project.markups[0].text).toContain(
    'Verified revision Ω 雪, "duct"',
  );
  expect(inspection.project.scales).toEqual({});
  await page.getByLabel("Color tolerance (0–255)").fill("25");
  await expect(
    page.getByRole("button", { name: "Export difference PDF", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByText(
      "Settings changed. Run Find differences again; previous results cannot be exported.",
    ),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("dialog", { name: "Drawing overlays", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByLabel("Show drawing", { exact: true }),
  ).not.toBeChecked();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  const original = await download(page, info, "Save project", "original.ops");
  const saved = await loadProject(Uint8Array.from(original.bytes).buffer);
  expect(saved.pdf).toEqual(new Uint8Array(inputs[0].buffer));
  expect(saved.project.markups).toHaveLength(0);
  await page.getByLabel("Open PDF or project").setInputFiles(out.path);
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await page.locator("tbody tr").first().click();
  await page
    .getByRole("textbox", { name: "Label / comment", exact: true })
    .fill("Edited after reopening");
  const edited = await download(
    page,
    info,
    "Save project",
    "edited-differences.ops",
  );
  const archive = await loadProject(Uint8Array.from(edited.bytes).buffer);
  expect(
    archive.project.markups.some((m) => m.text === "Edited after reopening"),
  ).toBe(true);
  expect(errors).toEqual([]);
});

test("difference clouds retain crop, rotation and UserUnit geometry at all four orientations", async ({
  page,
}, info) => {
  test.setTimeout(90_000);
  const inputs = await drawings(true);
  await open(page, inputs);
  for (let i = 0; i < 4; i++) {
    if (i) {
      await page.getByLabel("Close drawing differences").click();
      await page
        .getByRole("button", {
          name: "1. Previous.pdf · Reference",
          exact: true,
        })
        .click();
      await page.getByLabel("Overlay layer sheet").selectOption(String(i));
      await page
        .getByRole("button", { name: "2. Revised.pdf", exact: true })
        .click();
      await page.getByLabel("Overlay layer sheet").selectOption(String(i));
      await expect(
        page.getByRole("button", { name: "Compare differences", exact: true }),
      ).toBeEnabled();
    }
    await compare(page, 1);
    const out = await download(
      page,
      info,
      "Export difference PDF",
      `rotated-difference-${i}.pdf`,
    );
    const pdf = await PDFDocument.load(out.bytes),
      metadata = await report(out.bytes);
    expect(pdf.getPage(0).getSize()).toEqual(
      i % 2 ? { width: 480, height: 750 } : { width: 750, height: 480 },
    );
    expect(metadata.drawings[1].sourceView).toEqual({
      viewBox: [50, 40, 550, 360],
      rotation: i * 90,
      userUnit: 1.5,
    });
    const parsed = await inspectAnnotations(out.bytes, "comparison.pdf");
    expect(parsed.coverage.editable).toBe(1);
    const [mark] = parsed.project.markups;
    const region = metadata.regions[0];
    const left = Math.min(...mark.points.map((p) => p.x)),
      top = metadata.bounds.height - Math.max(...mark.points.map((p) => p.y));
    expect(left).toBeCloseTo(region.x - 3, 4);
    expect(top).toBeCloseTo(region.y - 3, 4);
    expect(region.area).toBeGreaterThan(500);
  }
});

test("markup inclusion, tolerances and margins distinguish no candidates from no analyzed area", async ({
  page,
}, info) => {
  const pdf = await PDFDocument.create();
  pdf.addPage([300, 200]);
  const bytes = await pdf.save();
  const project = emptyProject("Edited.ops");
  project.markups.push({
    id: "review-note",
    page: 0,
    kind: "rectangle",
    points: [
      { x: 80, y: 80 },
      { x: 120, y: 120 },
    ],
    color: "#000000",
    width: 3,
    text: "Retain this markup",
    author: "Test",
    status: "Open",
    layer: "General",
    created: "2026-11-29",
    depthMeters: 0,
  });
  const archive = await saveProject(project, bytes);
  await open(page, [
    {
      name: "Original.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from(bytes),
    },
    {
      name: "Edited.ops",
      mimeType: "application/zip",
      buffer: Buffer.from(archive),
    },
  ]);
  await compare(page, 1);
  await page.getByLabel("Color tolerance (0–255)").fill("255");
  await page
    .getByRole("button", { name: "Find differences", exact: true })
    .click();
  await expect(
    page.getByRole("status", { name: "Difference summary" }),
  ).toContainText("0 candidate");
  await page.getByLabel("Ignore outer margin (mm)").fill("1000");
  await page
    .getByRole("button", { name: "Find differences", exact: true })
    .click();
  await expect(
    page.getByText("No area was analyzed. Reduce the ignored margin.", {
      exact: true,
    }),
  ).toBeVisible();
  await page.getByLabel("Close drawing differences").click();
  await page.getByLabel("Include editable markups", { exact: true }).uncheck();
  await expect(
    page.getByRole("button", { name: "Compare differences", exact: true }),
  ).toBeEnabled();
  await compare(page, 0);
  const out = await download(
    page,
    info,
    "Export difference PDF",
    "no-differences.pdf",
  );
  expect(
    (await inspectAnnotations(out.bytes, "empty.pdf")).coverage.editable,
  ).toBe(0);
  expect((await report(out.bytes)).drawings[1].source.markups).toBe(false);
});

test("canceling real worker startup and native saves preserves review state and guards pending writes", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await open(page, await drawings());
  await page
    .getByRole("button", { name: "Compare differences", exact: true })
    .click();
  let release!: () => void;
  let requests = 0;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/difference\.worker\.ts/, async (route) => {
    requests++;
    await gate;
    await route.continue();
  });
  await page
    .getByRole("button", { name: "Find differences", exact: true })
    .click();
  await expect.poll(() => requests).toBe(1);
  await page
    .getByRole("button", { name: "Cancel analysis", exact: true })
    .click();
  await expect(
    page.getByRole("status", { name: "Difference status" }),
  ).toContainText("Analysis canceled");
  await page
    .getByRole("button", { name: "Find differences", exact: true })
    .click();
  await expect.poll(() => requests).toBe(2);
  await page.getByLabel("Close drawing differences").click();
  await expect(
    page.getByRole("dialog", { name: "Drawing overlays", exact: true }),
  ).toBeVisible();
  release();
  await page.unrouteAll({ behavior: "wait" });
  await page
    .getByRole("button", { name: "Compare differences", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Find differences", exact: true })
    .click();
  await expect(
    page.getByRole("status", { name: "Difference summary" }),
  ).toContainText("3 candidate");
  await page.getByLabel("Difference review note").fill("Keep this review note");
  await page.evaluate(() => {
    window.desktop = {
      openExternal: async () => false,
      openFiles: async () => [],
      onDocumentCommand: () => () => {},
      onEditCommand: () => () => {},
      editText: async () => {},
      writeTextClipboard: async () => {},
      writeMarkupClipboard: async () => {},
      readMarkupClipboard: async () => "",
      saveFile: async () => false,
    };
  });
  await page
    .getByRole("button", { name: "Export difference PDF", exact: true })
    .click();
  await expect(
    page.getByRole("status", { name: "Difference status" }),
  ).toContainText("Save canceled");
  await page.evaluate(() => {
    window.desktop!.saveFile = async () => {
      throw new Error("Difference write failed");
    };
  });
  await page
    .getByRole("button", { name: "Export differences CSV", exact: true })
    .click();
  await expect(page.getByRole("alert")).toHaveText("Difference write failed");
  await page.evaluate(() => {
    window.desktop!.saveFile = () =>
      new Promise<boolean>((resolve) => {
        (
          window as unknown as { finishWrite: (v: boolean) => void }
        ).finishWrite = resolve;
      });
  });
  await page
    .getByRole("button", { name: "Export differences CSV", exact: true })
    .click();
  await expect(page.getByLabel("Close drawing differences")).toBeDisabled();
  expect(
    await page.evaluate(() => {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    }),
  ).toBe(true);
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("dialog", { name: "Drawing differences", exact: true }),
  ).toBeVisible();
  await page.evaluate(() =>
    (window as unknown as { finishWrite: (v: boolean) => void }).finishWrite(
      false,
    ),
  );
  await expect(page.getByLabel("Close drawing differences")).toBeEnabled();
  await expect(page.getByLabel("Difference review note")).toHaveValue(
    "Keep this review note",
  );
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("dialog", { name: "Drawing overlays", exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("large drawing analysis reports reduced resolution and exports regions beyond the visible result window", async ({
  page,
}, info) => {
  // A 36-by-24-inch pair exercises the real worker's four-million-pixel grid,
  // result paging, and one hundred separately editable exported appearances.
  test.setTimeout(90_000);
  const inputs = [];
  for (let revision = 0; revision < 2; revision++) {
    const pdf = await PDFDocument.create(),
      p = pdf.addPage([2592, 1728]);
    if (revision)
      for (let y = 0; y < 10; y++)
        for (let x = 0; x < 10; x++)
          p.drawRectangle({
            x: 120 + x * 200,
            y: 120 + y * 130,
            width: 30,
            height: 30,
          });
    inputs.push({
      name: revision ? "Large revised.pdf" : "Large original.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from(await pdf.save()),
    });
  }
  await open(page, inputs);
  await compare(page, 100);
  await expect(
    page.getByLabel("Difference clouds").locator("path"),
  ).toHaveCount(50);
  await page.getByLabel("Go to difference").fill("51");
  await expect(
    page.getByText(
      "Showing clouds 51–100 of 100. PDF export includes all enabled clouds.",
      { exact: true },
    ),
  ).toBeVisible();
  await page.getByLabel("Difference review note").fill("Second result window");
  await page.getByLabel("Difference review status").selectOption("Resolved");
  const out = await download(
    page,
    info,
    "Export difference PDF",
    "large-differences.pdf",
  );
  const metadata = await report(out.bytes);
  expect(
    metadata.resolution.width * metadata.resolution.height,
  ).toBeLessThanOrEqual(4_000_000);
  expect(metadata.resolution.dpi).toBeGreaterThan(60);
  expect(metadata.resolution.dpi).toBeLessThan(72);
  expect(metadata.regions).toHaveLength(100);
  expect(metadata.regions[50]).toMatchObject({
    note: "Second result window",
    status: "Resolved",
  });
  const inspected = await inspectAnnotations(
    out.bytes,
    "large-differences.pdf",
  );
  expect(inspected.coverage.editable).toBe(100);
  expect(inspected.project.markups[50].text).toContain("Second result window");
  expect((await PDFDocument.load(out.bytes)).getPage(0).getSize()).toEqual({
    width: 2592,
    height: 1728,
  });
});
