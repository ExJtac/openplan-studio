import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import {
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFStream,
} from "pdf-lib";
import { inspectAnnotations } from "../annotation-data";
import { resolveBoxedText } from "../callout/geometry";
import { emptyProject, type Markup } from "../model";
import { loadProject, saveProject } from "../project";
import { hasBoxRotation } from "./geometry";

async function fixture() {
  const pdf = await PDFDocument.create();
  pdf.addPage([600, 400]);
  const project = emptyProject("boxes.pdf");
  const common = {
    page: 0,
    color: "#d94841",
    width: 2,
    text: "",
    author: "Reviewer",
    status: "Open",
    layer: "Review",
    created: "",
    depthMeters: 0,
  } as const;
  const box = (id: string, kind: Markup["kind"], x: number): Markup => ({
    ...common,
    id,
    kind,
    points: [
      { x, y: 240 },
      { x: x + 80, y: 290 },
    ],
  });
  project.markups = [
    box("rectangle", "rectangle", 80),
    box("ellipse", "ellipse", 200),
    box("cloud", "cloud", 320),
    box("highlight", "highlight", 440),
    {
      ...common,
      id: "callout",
      kind: "callout",
      text: "Check slope",
      callout: { fontSize: 12, alignment: "left" },
      points: [
        { x: 150, y: 90 },
        { x: 220, y: 170 },
        { x: 340, y: 170 },
        { x: 220, y: 120 },
      ],
    },
  ];
  return { project, pdf: await pdf.save() };
}

async function download(page: Page, command: string, path: string) {
  const started = page.waitForEvent("download");
  await page.getByRole("button", { name: command, exact: true }).click();
  await (await started).saveAs(path);
  return fs.readFile(path);
}

async function saved(page: Page, path: string) {
  const b = await download(page, "Save project", path);
  return loadProject(
    b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer,
  );
}

test("boxes turn to a free angle, reopen turned and export as appearance stamps", async ({
  page,
}, info) => {
  const input = await fixture();
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "boxes.ops",
    mimeType: "application/zip",
    buffer: Buffer.from(await saveProject(input.project, input.pdf)),
  });
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  // The drawn shapes, without the unseen copies that take the pointer.
  const turnedShapes = page.locator(
    ["rect", "ellipse", "path"]
      .map(
        (shape) =>
          `[data-testid="drawing-surface"] g:not([opacity="0"]) > ${shape}[transform^="matrix("]`,
      )
      .join(", "),
  );
  await expect(turnedShapes).toHaveCount(0);
  await page
    .getByRole("button", { name: "Select sheet markups", exact: true })
    .click();
  await expect(page.locator(".selection-toolbar")).toContainText("5 selected");
  await page
    .getByRole("button", { name: "Resize / rotate", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Resize and rotate" });
  await dialog.getByLabel("Rotation (° clockwise)").fill("30");
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await dialog
    .getByRole("button", { name: "Apply size and rotation", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await page
    .getByRole("button", { name: "Clear selection", exact: true })
    .click();
  // The rectangle, ellipse, cloud and highlight each draw one turned shape.
  await expect(turnedShapes).toHaveCount(4);
  await page.getByTestId("sheet").screenshot({
    path: info.outputPath("turned-boxes.png"),
  });

  const path = info.outputPath("turned.ops");
  const turned = (await saved(page, path)).project;
  expect(turned.version).toBe(24);
  // 30° clockwise on the sheet leaves the sides 60° from PDF X.
  for (const markup of turned.markups.slice(0, 4)) {
    expect(markup.boxAngle).toBeCloseTo(60, 9);
    expect(markup.width).toBe(2);
    const [a, b] = markup.points;
    expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeCloseTo(Math.hypot(80, 50), 9);
  }
  const callout = turned.markups[4];
  expect(hasBoxRotation(callout)).toBe(true);
  const geometry = resolveBoxedText("callout", callout.points);
  if (!geometry.ok) throw new Error(geometry.message);
  expect(geometry.box.width).toBeCloseTo(120, 9);
  expect(geometry.box.height).toBeCloseTo(50, 9);
  expect(callout.callout).toEqual(input.project.markups[4].callout);
  expect(callout.text).toBe("Check slope");

  const mode = page.getByLabel("PDF export mode");
  await mode.selectOption("annotations");
  const bytes = await download(
    page,
    "Export PDF",
    info.outputPath("turned-annotated.pdf"),
  );
  const exported = await PDFDocument.load(bytes);
  const annots = exported.getPage(0).node.Annots()!;
  expect(annots.size()).toBe(5);
  const names: string[] = [];
  for (let i = 0; i < annots.size(); i++) {
    const stamp = exported.context.lookup(annots.get(i), PDFDict);
    expect(stamp.lookup(PDFName.of("Subtype"), PDFName).asString()).toBe(
      "/Stamp",
    );
    names.push(stamp.lookup(PDFName.of("Name"), PDFName).asString());
    expect(
      stamp
        .lookup(PDFName.of("AP"), PDFDict)
        .lookup(PDFName.of("N"), PDFStream)
        .getContentsSize(),
    ).toBeGreaterThan(0);
    // Nothing claims a native box that is square to the page.
    for (const key of ["RD", "BE", "IC"])
      expect(stamp.has(PDFName.of(key))).toBe(false);
    expect(
      JSON.parse(
        stamp.lookup(PDFName.of("OpenPlan"), PDFHexString).decodeText(),
      ).version,
    ).toBe(17);
  }
  expect(names).toEqual([
    "/OpenPlanTurnedBox",
    "/OpenPlanTurnedBox",
    "/OpenPlanTurnedBox",
    "/OpenPlanTurnedBox",
    "/OpenPlanCallout",
  ]);
  const imported = await inspectAnnotations(bytes, "turned.pdf");
  expect(imported.coverage.editable).toBe(5);
  imported.project.markups.forEach((markup, index) => {
    expect(markup.points).toEqual(turned.markups[index].points);
    expect(markup.boxAngle).toBe(turned.markups[index].boxAngle);
  });
  await mode.selectOption("flattened");
  const flat = await PDFDocument.load(
    await download(page, "Export PDF", info.outputPath("turned-flat.pdf")),
  );
  expect(flat.getPage(0).node.Annots()?.size() ?? 0).toBe(0);

  // One Undo step restores every box square to the sheet.
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  await undo.click();
  await expect(undo).toBeDisabled();
  await expect(turnedShapes).toHaveCount(0);
  expect(
    (await saved(page, info.outputPath("undone.ops"))).project.markups,
  ).toEqual(input.project.markups);

  // The saved project reopens with the same turned boxes.
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles(path);
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  await expect(turnedShapes).toHaveCount(4);
  expect(
    (await saved(page, info.outputPath("reopened.ops"))).project.markups,
  ).toEqual(turned.markups);
});
