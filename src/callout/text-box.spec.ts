import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import {
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFStream,
  degrees,
} from "pdf-lib";
import { PNG } from "pngjs";
import { inspectAnnotations } from "../annotation-data";
import { emptyProject, type Markup } from "../model";
import { loadProject, saveProject } from "../project";
import {
  boxText,
  expectTextBox,
  textBoxFixture,
  verifyTextBox,
} from "./text-box-check.mjs";

async function download(page: Page, name: string, path: string) {
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name, exact: true }).click();
  await (await pending).saveAs(path);
  return fs.readFile(path);
}

async function reopen(page: Page, filename: string, tabName: string) {
  await page.getByLabel("Open PDF or project").setInputFiles(filename);
  await expect(
    page.getByRole("tab", { name: tabName, exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByText("Document opened locally", { exact: true }),
  ).toBeVisible();
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
}

function redInk(bytes: Buffer, [left, top, right, bottom]: number[]) {
  const { data, width, height } = PNG.sync.read(bytes);
  let count = 0;
  for (
    let y = Math.ceil((top * height) / 500);
    y < (bottom * height) / 500;
    y++
  )
    for (
      let x = Math.ceil((left * width) / 440);
      x < (right * width) / 440;
      x++
    ) {
      const index = (y * width + x) * 4;
      if (data[index] - Math.max(data[index + 1], data[index + 2]) > 25)
        count++;
    }
  return count;
}

test("authors, transfers and exports a wrapped Text box with no leader", async ({
  page,
}, info) => {
  test.setTimeout(60_000);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 980, height: 700 });
  await page.goto("/");
  const original = await verifyTextBox(page, (stage) =>
    page.screenshot({ path: info.outputPath(`text-box-${stage}-980x700.png`) }),
  );
  await page.setViewportSize({ width: 1440, height: 1080 });
  const data = await download(
    page,
    "Save project",
    info.outputPath("text-box-layout.ops"),
  );
  const snapshot = await loadProject(Uint8Array.from(data).buffer);
  expect(snapshot.pdf).toEqual(original);
  expect(snapshot.project.version).toBe(23);
  const [note] = snapshot.project.markups;
  expect(note).toMatchObject({
    kind: "text-box",
    text: boxText,
    textBox: { fontSize: 12, alignment: "center" },
  });
  expect(note).not.toHaveProperty("callout");
  expect(note.points).toHaveLength(3);
  expect(note.points.slice(0, 2)).toEqual([
    { x: 33, y: 101 },
    { x: 33, y: 159 },
  ]);
  expect(note.calibration).toBeUndefined();

  const paper = page.getByTestId("sheet");
  const editor = await paper.screenshot({
    path: info.outputPath("text-box-editor.png"),
  });
  const bands = [
    [147, 32, 253, 46],
    [147, 47, 253, 64],
    [147, 83, 253, 97],
  ];
  const rows = bands.map((band) => redInk(editor, band));
  for (const count of rows) expect(count).toBeGreaterThan(25);
  const blank = [147, 66, 253, 82];
  const outside = [60, 16, 137, 137];
  expect(redInk(editor, blank)).toBe(0);
  expect(redInk(editor, outside)).toBe(0);
  const kind = page.getByLabel("PDF export mode");
  await kind.selectOption("annotations");
  const nativePath = info.outputPath("text-box-annotated.pdf");
  const nativeBytes = await download(page, "Export PDF", nativePath);
  const native = await PDFDocument.load(nativeBytes);
  const annots = native.getPage(0).node.Annots()!;
  expect(annots.size()).toBe(1);
  const dict = native.context.lookup(annots.get(0), PDFDict);
  const metadata = PDFName.of("OpenPlan");
  expect(dict.lookup(PDFName.of("Subtype"), PDFName).asString()).toBe("/Stamp");
  expect(dict.lookup(PDFName.of("Name"), PDFName).asString()).toBe(
    "/OpenPlanTextBox",
  );
  expect(dict.lookup(PDFName.of("Contents"), PDFHexString).decodeText()).toBe(
    boxText,
  );
  expect(
    dict
      .lookup(PDFName.of("AP"), PDFDict)
      .lookup(PDFName.of("N"), PDFStream)
      .getContentsSize(),
  ).toBeGreaterThan(0);
  for (const key of ["CL", "IT", "Measure", "DA", "L", "RC"])
    expect(dict.has(PDFName.of(key))).toBe(false);
  expect(
    JSON.parse(dict.lookup(metadata, PDFHexString).decodeText()),
  ).toMatchObject({
    version: 16,
    markup: {
      kind: "text-box",
      points: note.points,
      textBox: note.textBox,
      calibration: { kind: "imported", scale: null },
    },
  });
  expect(
    (await inspectAnnotations(nativeBytes, "native.pdf")).project.markups[0],
  ).toMatchObject({
    text: boxText,
    points: note.points,
    textBox: note.textBox,
  });
  dict.delete(metadata);
  const ordinary = info.outputPath("text-box-ordinary-stamp.pdf");
  await fs.writeFile(ordinary, await native.save());

  await kind.selectOption("flattened");
  const flatPath = info.outputPath("text-box-flattened.pdf");
  const flat = await PDFDocument.load(
    await download(page, "Export PDF", flatPath),
  );
  expect(flat.getPage(0).node.Annots()?.size() ?? 0).toBe(0);
  await reopen(page, nativePath, "text-box-annotated.pdf");
  await expectTextBox(page);
  await page.locator("tbody tr").filter({ hasText: "⌀48" }).click();
  await page.getByRole("button", { name: "Copy", exact: true }).click();
  await expect(
    page.getByText(/1 markup\(s\) copied to the clipboard/),
  ).toBeVisible();
  const other = await PDFDocument.create();
  const destination = other.addPage([460, 340]);
  destination.setCropBox(32, 20, 300, 260);
  destination.setRotation(degrees(180));
  destination.node.set(PDFName.of("UserUnit"), PDFNumber.of(1.5));
  const destinationPath = info.outputPath("text-box-destination.pdf");
  await fs.writeFile(destinationPath, await other.save());
  await reopen(page, destinationPath, "text-box-destination.pdf");
  await page.getByRole("button", { name: "Paste", exact: true }).click();
  await expectTextBox(page);
  const pasted = await loadProject(
    Uint8Array.from(
      await download(
        page,
        "Save project",
        info.outputPath("text-box-pasted.ops"),
      ),
    ).buffer,
  );
  const [transfer] = pasted.project.markups;
  expect(transfer).toMatchObject({
    kind: "text-box",
    text: boxText,
    textBox: note.textBox,
  });
  expect(transfer.id).not.toBe(note.id);
  expect(transfer.points).toHaveLength(3);
  const paperDistance = (
    a: (typeof note.points)[number],
    b: (typeof note.points)[number],
    unit: number,
  ) => Math.hypot(a.x - b.x, a.y - b.y) * unit;
  for (const index of [1, 2])
    expect(
      paperDistance(transfer.points[0], transfer.points[index], 1.5),
    ).toBeCloseTo(paperDistance(note.points[0], note.points[index], 2), 9);
  for (const [path, name] of [
    [ordinary, "text-box-ordinary-stamp.pdf"],
    [flatPath, "text-box-flattened.pdf"],
  ]) {
    await reopen(page, path, name);
    await expect(page.locator("tbody tr")).toHaveCount(0);
    const raster = await paper.screenshot({
      path: info.outputPath(`${name}.png`),
    });
    for (const [index, band] of bands.entries()) {
      const ratio = redInk(raster, band) / rows[index];
      expect(ratio).toBeGreaterThan(0.78);
      expect(ratio).toBeLessThan(1.22);
    }
    expect(redInk(raster, outside)).toBe(0);
    expect(redInk(raster, blank)).toBe(0);
  }
});

test("a cold Text box-only export awaits the outlining fonts and preserves exact source line endings", async ({
  page,
}, info) => {
  let release = () => {};
  let requested = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const seen = new Promise<void>((resolve) => {
    requested = resolve;
  });
  await page.route("**/fonts/NotoSansSymbols-Regular.ttf", async (route) => {
    requested();
    await gate;
    return route.continue();
  });
  await page.goto("/");
  const text = boxText.replaceAll("\n", "\r\n");
  const note: Markup = {
    id: "cold",
    page: 0,
    kind: "text-box",
    points: [
      { x: 39, y: 96 },
      { x: 39, y: 183 },
      { x: 98, y: 96 },
    ],
    textBox: { fontSize: 12, alignment: "right" },
    text,
    color: "#d94841",
    width: 2,
    author: "Reviewer",
    status: "Open",
    layer: "General",
    created: "",
    depthMeters: 0,
  };
  const project = { ...emptyProject("Cold Text box.pdf"), markups: [note] };
  const archive = info.outputPath("cold-box.ops");
  await fs.writeFile(
    archive,
    await saveProject(project, await textBoxFixture()),
  );
  try {
    await reopen(page, archive, "Cold Text box.pdf");
    await seen;
    await expect(page.locator("[data-text-box-ink]")).toHaveCount(0);
    await page.getByLabel("PDF export mode").selectOption("annotations");
    const pending = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export PDF", exact: true }).click();
    await expect(
      page.getByLabel("Exporting PDF…", { exact: true }),
    ).toBeVisible();
    release();
    const path = info.outputPath("cold-text-box.pdf");
    await (await pending).saveAs(path);
    const exported = await fs.readFile(path);
    const pdf = await PDFDocument.load(exported);
    expect(pdf.getPage(0).node.Annots()?.size()).toBe(1);
    const { project: roundTrip } = await inspectAnnotations(
      exported,
      "cold.pdf",
    );
    expect(roundTrip.markups[0]).toMatchObject({
      kind: "text-box",
      text,
      points: note.points,
      textBox: note.textBox,
    });
    await expectTextBox(page);
  } finally {
    release();
  }
});
