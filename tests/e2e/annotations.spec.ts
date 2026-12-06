import { isTextMarkupKind } from "../../src/text-markup";
import { redBounds } from "../fixtures/image";
import { test, expect, type Page } from "@playwright/test";
import {
  PDFDocument,
  PDFDict,
  PDFName,
  PDFArray,
  PDFStream,
  PDFHexString,
  PDFNumber,
  degrees,
} from "pdf-lib";
import fs from "node:fs/promises";
import { PNG } from "pngjs";
import {
  emptyProject,
  isRadialMeasurementKind,
  kinds as markupKinds,
  ratioScale,
  type Markup,
} from "../../src/model";
import { saveProject } from "../../src/project";
async function exportFile(page: Page, path: string, mode = "annotations") {
  await page.getByLabel("PDF export mode").selectOption(mode);
  const event = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export PDF", exact: true }).click();
  await (await event).saveAs(path);
  return new Uint8Array(await fs.readFile(path));
}
function coloredPixels(bytes: Buffer) {
  const img = PNG.sync.read(bytes);
  let count = 0;
  for (let i = 0; i < img.data.length; i += 4)
    if (
      img.data[i] > 125 &&
      img.data[i] > img.data[i + 1] * 1.25 &&
      img.data[i] > img.data[i + 2] * 1.25
    )
      count++;
  return count;
}

const kinds = markupKinds.filter((kind) => kind !== "image");

test("exports PDF-native and appearance-backed markups and reopens editable without duplication", async ({
  page,
}, info) => {
  // Three exports of every markup kind include raster appearance generation.
  // CI completed the first two in 19s and 12s; the shared 45s budget left only
  // 6s for the final export. Keep every assertion with a whole-workflow budget.
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 1400 });
  const pdf = await PDFDocument.create();
  const sheet = pdf.addPage([900, 1100]);
  sheet.node.addAnnot(
    pdf.context.register(
      pdf.context.obj({
        Type: "Annot",
        Subtype: "Text",
        Rect: [10, 10, 30, 30],
        Contents: PDFHexString.fromText("Preserve this foreign note"),
      }),
    ),
  );
  const source = await pdf.save();
  const project = emptyProject("all-markups.pdf");
  project.scales[0] = ratioScale(48, "ft");
  project.markups = kinds.map((kind, i) => {
    const x = 70 + (i % 3) * 280,
      y = 1020 - Math.floor(i / 3) * 112;
    const p = { x, y };
    let points = [p, { x: x + 90, y: y - 45 }];
    if (isTextMarkupKind(kind))
      points = [
        p,
        { x: x + 90, y },
        { x, y: y - 25 },
        { x: x + 90, y: y - 25 },
      ];
    if (["text", "count"].includes(kind)) points = [p];
    if (kind === "callout")
      points = [
        p,
        { x: x + 20, y: y + 20 },
        { x: x + 125, y: y + 20 },
        { x: x + 20, y: y - 30 },
      ];
    if (kind === "text-box") points = [p, { x: x + 110, y }, { x, y: y - 52 }];
    if (["area", "volume", "perimeter", "polygon"].includes(kind))
      points = [
        p,
        { x: x + 90, y },
        { x: x + 90, y: y - 45 },
        { x, y: y - 45 },
      ];
    if (
      kind === "angle" ||
      kind === "pen" ||
      kind === "polyline" ||
      kind === "path"
    )
      points = [p, { x: x + 90, y }, { x: x + 90, y: y - 45 }];
    return {
      id: `fixture-${kind}`,
      page: 0,
      kind,
      points,
      ...(kind === "arc" && {
        segmentArcs: {
          0: { midpoint: { x: x + 45, y: y + 10 }, halfSweep: Math.PI / 2 },
        },
      }),
      ...(kind === "wall-area" && {
        wall: { heightMeters: 2.5, closed: false, openings: [] },
      }),
      ...(kind === "callout" && {
        callout: { fontSize: 12, alignment: "left" },
      }),
      ...(kind === "text-box" && {
        textBox: { fontSize: 12, alignment: "left" },
      }),
      color: "#d94841",
      width: 2,
      text: kind === "text" ? "Check Ω — café" : kind,
      author: "Reviewer Ω",
      status: "Open",
      layer: "General",
      created: "2026-11-28T00:00:00.000Z",
      depthMeters: 1,
    } satisfies Markup;
  });
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "all-markups.ops",
    mimeType: "application/zip",
    buffer: Buffer.from(await saveProject(project, source)),
  });
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  await expect(page.locator("[data-callout-ink]")).toBeVisible();
  await expect(page.locator("[data-text-box-ink]")).toBeVisible();
  const originalAppearance = await page.getByTestId("sheet").screenshot();
  const output = await exportFile(page, info.outputPath("native.pdf"));
  const exported = await PDFDocument.load(output);
  const annots = exported.getPage(0).node.Annots()!;
  expect(annots.size()).toBe(kinds.length + 1);
  const expected: Record<Exclude<Markup["kind"], "image">, string> = {
    "text-highlight": "Highlight",
    underline: "Underline",
    strikeout: "StrikeOut",
    squiggle: "Squiggly",
    line: "Line",
    arrow: "Line",
    rectangle: "Square",
    ellipse: "Circle",
    arc: "Stamp",
    cloud: "Square",
    pen: "Ink",
    highlight: "Square",
    text: "FreeText",
    callout: "Stamp",
    "text-box": "Stamp",
    length: "Line",
    polyline: "PolyLine",
    area: "Polygon",
    perimeter: "PolyLine",
    angle: "PolyLine",
    count: "Stamp",
    volume: "Polygon",
    "wall-area": "Stamp",
    polygon: "Polygon",
    path: "PolyLine",
    radius: "Line",
    diameter: "Line",
  };
  for (let i = 0; i < kinds.length; i++) {
    const dict = exported.context.lookup(annots.get(i + 1), PDFDict);
    expect(dict.lookup(PDFName.of("Subtype"), PDFName).asString()).toBe(
      "/" + expected[kinds[i]],
    );
    const ap = dict
      .lookup(PDFName.of("AP"), PDFDict)
      .lookup(PDFName.of("N"), PDFStream);
    expect(ap.getContentsSize()).toBeGreaterThan(0);
    expect(dict.lookup(PDFName.of("Rect"), PDFArray).size()).toBe(4);
    const lineDimension =
      kinds[i] === "length" || isRadialMeasurementKind(kinds[i]);
    if (lineDimension || ["polyline", "perimeter", "area"].includes(kinds[i])) {
      // Evaluate the public PDF dictionary using ISO 32000-1 Table 262:
      // convert coordinate differences through X, then format distance/area
      // in X's units (or their square). Do not read private OpenPlan metadata.
      const measure = dict.lookup(PDFName.of("Measure"), PDFDict);
      const factor = (key: string) =>
        measure
          .lookup(PDFName.of(key), PDFArray)
          .lookup(0, PDFDict)
          .lookup(PDFName.of("C"), PDFNumber)
          .asNumber();
      const raw = dict.lookup(
        PDFName.of(lineDimension ? "L" : "Vertices"),
        PDFArray,
      );
      const points = Array.from({ length: raw.size() / 2 }, (_, j) => ({
        x: raw.lookup(j * 2, PDFNumber).asNumber() * factor("X"),
        y: raw.lookup(j * 2 + 1, PDFNumber).asNumber() * factor("X"),
      }));
      let value = 0;
      if (kinds[i] === "area") {
        value =
          (Math.abs(
            points.reduce((sum, p, j) => {
              const q = points[(j + 1) % points.length];
              return sum + p.x * q.y - q.x * p.y;
            }, 0),
          ) /
            2) *
          factor("A");
      } else {
        for (let j = 1; j < points.length; j++)
          value += Math.hypot(
            points[j].x - points[j - 1].x,
            points[j].y - points[j - 1].y,
          );
        if (kinds[i] === "perimeter")
          value += Math.hypot(
            points[0].x - points.at(-1)!.x,
            points[0].y - points.at(-1)!.y,
          );
        value *= factor("D");
      }
      const expectedValues: Record<string, number> = {
        length: Math.hypot(90, 45) / 18,
        radius: Math.hypot(90, 45) / 18,
        diameter: Math.hypot(90, 45) / 18,
        polyline: 7.5,
        perimeter: 15,
        area: 12.5,
      };
      expect(value).toBeCloseTo(expectedValues[kinds[i]], 8);
    }
  }
  // Remove only the private extension to force the real PDF renderer to display native AP streams.
  for (let i = 1; i < annots.size(); i++)
    exported.context
      .lookup(annots.get(i), PDFDict)
      .delete(PDFName.of("OpenPlan"));
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "native-only.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await exported.save()),
  });
  await expect(page.locator("tbody tr")).toHaveCount(0);
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  const nativeAppearance = await page.getByTestId("sheet").screenshot();
  await fs.writeFile(
    info.outputPath("native-appearance.png"),
    nativeAppearance,
  );
  const ratio =
    coloredPixels(nativeAppearance) / coloredPixels(originalAppearance);
  expect(ratio).toBeGreaterThan(0.9);
  expect(ratio).toBeLessThan(1.1);
  await page
    .getByLabel("Open PDF or project")
    .setInputFiles(info.outputPath("native.pdf"));
  await expect(page.locator("tbody tr")).toHaveCount(kinds.length);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(
    page.locator("tbody tr").filter({ hasText: "Check Ω — café" }),
  ).toHaveCount(1);
  await page.locator("tbody tr").first().click();
  await page
    .getByRole("button", { name: "Delete markup", exact: true })
    .click();
  const next = await exportFile(page, info.outputPath("edited.pdf"));
  const edited = await PDFDocument.load(next);
  expect(edited.getPage(0).node.Annots()?.size()).toBe(kinds.length);
  page.on("dialog", (d) => d.accept());
  await page
    .getByLabel("Open PDF or project")
    .setInputFiles(info.outputPath("edited.pdf"));
  await expect(page.locator("tbody tr")).toHaveCount(kinds.length - 1);
  const flat = await PDFDocument.load(
    await exportFile(page, info.outputPath("flattened.pdf"), "flattened"),
  );
  expect(flat.getPage(0).node.Annots()?.size()).toBe(1);
  expect(
    flat.context
      .lookup(flat.getPage(0).node.Annots()!.get(0), PDFDict)
      .lookup(PDFName.of("Contents"), PDFHexString)
      .decodeText(),
  ).toBe("Preserve this foreign note");
});
test("native appearances retain orientation on rotated and cropped pages", async ({
  page,
}, info) => {
  const pdf = await PDFDocument.create();
  for (const rotation of [0, 90, 180, 270]) {
    const p = pdf.addPage([500, 400]);
    p.setCropBox(40, 60, 300, 220);
    p.setRotation(degrees(rotation));
    p.node.set(PDFName.of("UserUnit"), PDFNumber.of(1.5));
  }
  const project = emptyProject("rotations.pdf");
  project.markups = [0, 1, 2, 3].map((page) => ({
    id: `r${page}`,
    page,
    kind: "arrow",
    points: [
      { x: 80, y: 100 },
      { x: 240, y: 210 },
    ],
    color: "#d94841",
    width: 3,
    text: "Arrow",
    author: "A",
    status: "Open",
    layer: "General",
    created: "2026-11-28",
    depthMeters: 1,
  }));
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "rotations.ops",
    mimeType: "application/zip",
    buffer: Buffer.from(await saveProject(project, await pdf.save())),
  });
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  const before: number[][] = [];
  for (let i = 0; i < 4; i++) {
    await expect(page.getByTestId("drawing-surface")).toBeVisible();
    before.push(redBounds(await page.getByTestId("sheet").screenshot()));
    if (i < 3)
      await page
        .getByRole("button", { name: "Next page", exact: true })
        .click();
  }
  const bytes = await exportFile(page, info.outputPath("rotations.pdf"));
  const saved = await PDFDocument.load(bytes);
  for (const p of saved.getPages()) {
    const a = saved.context.lookup(p.node.Annots()!.get(0), PDFDict);
    a.delete(PDFName.of("OpenPlan"));
  }
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "render.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await saved.save()),
  });
  await expect(
    page.getByText("Document opened locally", { exact: true }),
  ).toBeVisible();
  for (let i = 0; i < 4; i++) {
    await expect(page.getByTestId("drawing-surface")).toBeVisible();
    const after = redBounds(await page.getByTestId("sheet").screenshot());
    for (let j = 0; j < 4; j++)
      expect(Math.abs(before[i][j] - after[j])).toBeLessThanOrEqual(2);
    if (i < 3)
      await page
        .getByRole("button", { name: "Next page", exact: true })
        .click();
  }
});

test("native conversion supports undo, project reopen, and preserved source bytes", async ({
  page,
}, info) => {
  const pdf = await PDFDocument.create();
  const p = pdf.addPage([500, 400]);
  p.node.addAnnot(
    pdf.context.register(
      pdf.context.obj({
        Type: "Annot",
        Subtype: "Square",
        Rect: [70, 90, 220, 200],
        C: [1, 0, 0],
        IC: [0, 0, 1],
        CA: 0.5,
        BS: { W: 2, S: "D", D: [3, 2] },
        Contents: PDFHexString.fromText("External box"),
        T: PDFHexString.fromText("Original author"),
      }),
    ),
  );
  p.node.addAnnot(
    pdf.context.register(
      pdf.context.obj({
        Type: "Annot",
        Subtype: "Text",
        Rect: [20, 20, 40, 40],
        Contents: PDFHexString.fromText("Keep native note"),
      }),
    ),
  );
  const source = await pdf.save();
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "external.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(source),
  });
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  await page
    .getByRole("button", { name: "Convert supported markups", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Convert supported annotations", exact: true })
    .click();
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(page.locator("tbody tr")).toContainText("Original author");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.locator("tbody tr")).toHaveCount(0);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(page.getByRole("alert")).toHaveCount(0);
  const save = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  const archive = await save;
  const file = info.outputPath("converted.ops");
  await archive.saveAs(file);
  const { loadProject } = await import("../../src/project");
  const archiveBytes = await fs.readFile(file);
  const saved = await loadProject(
    archiveBytes.buffer.slice(
      archiveBytes.byteOffset,
      archiveBytes.byteOffset + archiveBytes.byteLength,
    ) as ArrayBuffer,
  );
  expect([...saved.pdf]).toEqual([...source]);
  expect(saved.project.markups[0]).toMatchObject({
    fillColor: "#0000ff",
    opacity: 0.5,
    dash: [3, 2],
  });
  await page.getByRole("button", { name: "Open sample drawing" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Open", exact: true }),
  ).toBeEnabled();
  await page.getByLabel("Open PDF or project").setInputFiles(file);
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(
    page.getByRole("button", {
      name: "Convert supported markups",
      exact: true,
    }),
  ).toBeVisible();
  await page.locator("tbody tr").click();
  await page
    .getByRole("button", { name: "Delete markup", exact: true })
    .click();
  const bytes = await exportFile(page, info.outputPath("native-deleted.pdf"));
  expect((await PDFDocument.load(bytes)).getPage(0).node.Annots()?.size()).toBe(
    1,
  );
});
