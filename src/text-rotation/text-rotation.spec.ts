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
import { emptyProject, type Markup } from "../model";
import { loadProject, saveProject } from "../project";

async function fixture() {
  const pdf = await PDFDocument.create();
  pdf.addPage([600, 400]);
  const project = emptyProject("notes.pdf");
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
  const markups: Markup[] = [
    {
      ...common,
      id: "note",
      kind: "text",
      text: "Verify in field",
      points: [{ x: 140, y: 260 }],
    },
    {
      ...common,
      id: "rectangle",
      kind: "rectangle",
      points: [
        { x: 320, y: 120 },
        { x: 420, y: 180 },
      ],
    },
  ];
  project.markups = markups;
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

async function annotations(bytes: Buffer) {
  const pdf = await PDFDocument.load(bytes);
  const annots = pdf.getPage(0).node.Annots()!;
  return Array.from({ length: annots.size() }, (_, i) =>
    pdf.context.lookup(annots.get(i), PDFDict),
  );
}

test("a point text note turns with the selection, keeps its lettering size and exports as a stamp", async ({
  page,
}, info) => {
  const input = await fixture();
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "notes.ops",
    mimeType: "application/zip",
    buffer: Buffer.from(await saveProject(input.project, input.pdf)),
  });
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  // The drawn note, without the unseen copy that takes the pointer.
  const note = page
    .locator('[data-testid="drawing-surface"] g:not([opacity="0"]) > text')
    .filter({ hasText: "Verify in field" });
  await expect(note).toHaveCount(1);
  await expect(note).not.toHaveAttribute("transform");
  await expect(note).toHaveAttribute("font-size", "13");
  const upright = (await note.boundingBox())!;
  expect(upright.width).toBeGreaterThan(upright.height * 3);

  // An upright note is still a native text annotation.
  const mode = page.getByLabel("PDF export mode");
  await mode.selectOption("annotations");
  const native = (
    await annotations(
      await download(page, "Export PDF", info.outputPath("upright.pdf")),
    )
  )[0];
  expect(native.lookup(PDFName.of("Subtype"), PDFName).asString()).toBe(
    "/FreeText",
  );
  expect(native.has(PDFName.of("DA"))).toBe(true);

  await page
    .getByRole("button", { name: "Select sheet markups", exact: true })
    .click();
  await expect(page.locator(".selection-toolbar")).toContainText("2 selected");
  await page
    .getByRole("button", { name: "Resize / rotate", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Resize and rotate" });
  await dialog.getByLabel("Size (%)").fill("150");
  await dialog.getByLabel("Rotation (° clockwise)").fill("90");
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await dialog
    .getByRole("button", { name: "Apply size and rotation", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await page
    .getByRole("button", { name: "Clear selection", exact: true })
    .click();
  // The note now reads down the sheet at the same lettering size.
  await expect(note).toHaveAttribute("transform", /^rotate\(90 /);
  await expect(note).toHaveAttribute("font-size", "13");
  const turnedBox = (await note.boundingBox())!;
  expect(turnedBox.height).toBeCloseTo(upright.width, 0);
  expect(turnedBox.width).toBeCloseTo(upright.height, 0);
  await page.getByTestId("sheet").screenshot({
    path: info.outputPath("turned-note.png"),
  });

  const path = info.outputPath("turned.ops");
  const turned = (await saved(page, path)).project;
  expect(turned.version).toBe(25);
  // 90° clockwise on the sheet reads along negative PDF Y.
  expect(turned.markups[0].textAngle).toBe(270);
  expect(turned.markups[0].text).toBe("Verify in field");
  expect(turned.markups[0].points[0]).not.toEqual(
    input.project.markups[0].points[0],
  );
  expect(turned.markups[1].boxAngle).toBeUndefined();

  const bytes = await download(
    page,
    "Export PDF",
    info.outputPath("turned-annotated.pdf"),
  );
  const [stamp, box] = await annotations(bytes);
  expect(stamp.lookup(PDFName.of("Subtype"), PDFName).asString()).toBe(
    "/Stamp",
  );
  expect(stamp.lookup(PDFName.of("Name"), PDFName).asString()).toBe(
    "/OpenPlanTurnedText",
  );
  // Nothing claims a native note that reads along the page.
  expect(stamp.has(PDFName.of("DA"))).toBe(false);
  expect(
    stamp
      .lookup(PDFName.of("AP"), PDFDict)
      .lookup(PDFName.of("N"), PDFStream)
      .getContentsSize(),
  ).toBeGreaterThan(0);
  // The stamp covers the turned lettering: taller than wide.
  const rect = stamp.lookup(PDFName.of("Rect")) as unknown as {
    asRectangle(): { width: number; height: number };
  };
  const { width, height } = rect.asRectangle();
  expect(height).toBeGreaterThan(width * 3);
  expect(
    JSON.parse(stamp.lookup(PDFName.of("OpenPlan"), PDFHexString).decodeText())
      .version,
  ).toBe(18);
  expect(box.lookup(PDFName.of("Subtype"), PDFName).asString()).toBe("/Square");
  const imported = await inspectAnnotations(bytes, "turned.pdf");
  expect(imported.coverage.editable).toBe(2);
  expect(imported.project.markups[0].textAngle).toBe(270);
  expect(imported.project.markups[0].points).toEqual(turned.markups[0].points);
  await mode.selectOption("flattened");
  const flat = await PDFDocument.load(
    await download(page, "Export PDF", info.outputPath("turned-flat.pdf")),
  );
  expect(flat.getPage(0).node.Annots()?.size() ?? 0).toBe(0);

  // One Undo step restores the upright note.
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  await undo.click();
  await expect(undo).toBeDisabled();
  await expect(note).not.toHaveAttribute("transform");
  expect(
    (await saved(page, info.outputPath("undone.ops"))).project.markups,
  ).toEqual(input.project.markups);

  // The saved project reopens with the same turned note.
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles(path);
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  await expect(note).toHaveAttribute("transform", /^rotate\(90 /);
  expect(
    (await saved(page, info.outputPath("reopened.ops"))).project.markups,
  ).toEqual(turned.markups);
});

test("a free turn leans the note and turning back stores no angle", async ({
  page,
}, info) => {
  const input = await fixture();
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "notes.ops",
    mimeType: "application/zip",
    buffer: Buffer.from(await saveProject(input.project, input.pdf)),
  });
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  const note = page
    .locator('[data-testid="drawing-surface"] g:not([opacity="0"]) > text')
    .filter({ hasText: "Verify in field" });
  const turn = async (degrees: string) => {
    await page
      .getByRole("button", { name: "Select sheet markups", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Resize / rotate", exact: true })
      .click();
    const dialog = page.getByRole("dialog", { name: "Resize and rotate" });
    await dialog.getByLabel("Rotation (° clockwise)").fill(degrees);
    await dialog
      .getByRole("button", { name: "Apply size and rotation", exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    await page
      .getByRole("button", { name: "Clear selection", exact: true })
      .click();
  };
  await turn("30");
  const shown = Number(
    (await note.getAttribute("transform"))!.match(/^rotate\((\S+) /)![1],
  );
  expect(shown).toBeCloseTo(30, 9);
  const leaning = (await saved(page, info.outputPath("leaning.ops"))).project;
  expect(leaning.markups[0].textAngle).toBeCloseTo(330, 9);
  expect(leaning.markups[1].boxAngle).toBeCloseTo(60, 9);

  await turn("-30");
  await expect(note).not.toHaveAttribute("transform");
  const back = (await saved(page, info.outputPath("back.ops"))).project;
  expect(back.markups[0].textAngle).toBeUndefined();
  expect(back.markups[1].boxAngle).toBeUndefined();
});
