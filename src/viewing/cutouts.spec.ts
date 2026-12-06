import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
} from "pdf-lib";
import { PNG } from "pngjs";
import { areaBreakdown, cutoutMaterial, measurement } from "../model";
import { loadProject } from "../project";
import {
  expectAdvancedCutouts,
  expectCutoutQuantities,
  expectEllipseCutouts,
  verifyAdvancedCutouts,
  verifyCutouts,
  verifyEllipseCutouts,
} from "./cutout-check.mjs";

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

function paperSampler(bytes: Buffer) {
  const image = PNG.sync.read(bytes);
  return (x: number, y: number) => {
    const px = Math.round((x * image.width) / 440);
    const py = Math.round((y * image.height) / 500);
    const i = (py * image.width + px) * 4;
    return [image.data[i], image.data[i + 1], image.data[i + 2]];
  };
}
function stripeSamples(bytes: Buffer) {
  const paper = paperSampler(bytes);
  const sample = (x: number) => paper(x, 106);
  return [
    { hole: sample(125), fill: sample(156) },
    { hole: sample(244), fill: sample(273) },
  ];
}

test("editable Area and Volume cutouts retain transparent holes, geometry, and net measurements", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 980, height: 700 });
  await page.goto("/");
  const original = await verifyCutouts(page, (name) =>
    page.screenshot({ path: info.outputPath(`cutout-${name}-980x700.png`) }),
  );
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const areaRow = page.locator("tbody tr").filter({ hasText: "Floor opening" });
  const surface = page.getByTestId("drawing-surface");
  await areaRow.click();
  await button("Add polygon cutout").press("Enter");
  await surface.click({ position: { x: 99, y: 120 } });
  await page.keyboard.press("Control+z");
  await expect(page.getByLabel("Cutout corners")).toHaveCount(0);
  await expectCutoutQuantities(page, "50 ft²", "104 ft³");
  await button("Redo").click();
  await expectCutoutQuantities(page);

  await page.setViewportSize({ width: 1440, height: 1050 });
  const projectPath = info.outputPath("floor-openings.ops");
  const archive = await download(page, "Save project", projectPath);
  const snapshot = await loadProject(Uint8Array.from(archive).buffer);
  expect(snapshot.pdf).toEqual(original);
  expect(snapshot.project.version).toBe(19);
  const [, area, volume] = snapshot.project.markups;
  expect(area.cutouts).toHaveLength(1);
  expect(areaBreakdown(area)?.deduction).toBeCloseTo(10);
  expect(measurement(area)?.value).toBeCloseTo(50);
  expect(measurement(volume)?.value).toBeCloseTo(156);
  const csv = await download(
    page,
    "CSV",
    info.outputPath("floor-openings.csv"),
  );
  expect(
    Number(csv.toString().match(/"area","Floor opening","([^"]+)","ft²"/)?.[1]),
  ).toBeCloseTo(50);
  expect(
    Number(
      csv.toString().match(/"volume","Slab opening","([^"]+)","ft³"/)?.[1],
    ),
  ).toBeCloseTo(156);

  await areaRow.click();
  const beforeMove = await surface.boundingBox();
  if (!beforeMove) throw new Error("The cutout sheet is not visible.");
  await page.mouse.move(beforeMove.x + 82, beforeMove.y + 130);
  await page.mouse.down();
  await page.mouse.move(beforeMove.x + 94, beforeMove.y + 144);
  await page.mouse.up();
  const movedArchive = await download(
    page,
    "Save project",
    info.outputPath("translated-cutouts.ops"),
  );
  const moved = (await loadProject(Uint8Array.from(movedArchive).buffer))
    .project.markups[1];
  const dx = moved.points[0].x - area.points[0].x;
  const dy = moved.points[0].y - area.points[0].y;
  expect(Math.hypot(dx, dy)).toBeGreaterThan(5);
  const movedRing = moved.cutouts?.[0];
  const savedRing = area.cutouts?.[0];
  if (!Array.isArray(movedRing) || !Array.isArray(savedRing))
    throw new Error("Expected saved polygon cutters.");
  for (const [index, point] of movedRing.entries()) {
    expect(point.x - savedRing[index].x).toBeCloseTo(dx, 8);
    expect(point.y - savedRing[index].y).toBeCloseTo(dy, 8);
  }
  expect(measurement(moved)?.value).toBeCloseTo(50);
  await button("Undo").click();
  await expectCutoutQuantities(page);

  await areaRow.click();
  await button("Add polygon cutout").click();
  await surface.click({ position: { x: 99, y: 120 } });
  const priorTab = await page
    .getByRole("tab", { selected: true })
    .getAttribute("id");
  await reopen(page, projectPath);
  await expectCutoutQuantities(page);
  await page.locator(`[id="${priorTab}"]`).click();
  await expect(page.getByLabel("Cutout corners")).toHaveCount(0);
  await areaRow.click();
  await expect(button("Add polygon cutout")).toBeVisible();
  await expectCutoutQuantities(page);
  await reopen(page, projectPath);
  await expectCutoutQuantities(page);

  const paper = page.getByTestId("sheet");
  const editor = stripeSamples(
    await paper.screenshot({ path: info.outputPath("editor-paper.png") }),
  );
  for (const { hole, fill } of editor) {
    expect(hole[2]).toBeGreaterThan(160);
    expect(hole[0]).toBeLessThan(48);
    expect(fill[0] - hole[0]).toBeGreaterThan(15);
  }

  await page.getByLabel("PDF export mode").selectOption("annotations");
  const nativePath = info.outputPath("floor-openings-annotated.pdf");
  const native = await PDFDocument.load(
    await download(page, "Export PDF", nativePath),
  );
  const sheet = native.getPage(0);
  expect(sheet.getRotation().angle).toBe(90);
  expect(sheet.getCropBox()).toEqual({ x: 20, y: 30, width: 250, height: 220 });
  expect(sheet.node.lookup(PDFName.of("UserUnit"), PDFNumber).asNumber()).toBe(
    2,
  );
  const annotations = sheet.node.Annots()!;
  expect(annotations.size()).toBe(3);
  for (const [index, mark] of [area, volume].entries()) {
    const dict = native.context.lookup(annotations.get(index + 1), PDFDict);
    expect(dict.lookup(PDFName.of("Subtype"), PDFName).asString()).toBe(
      "/Stamp",
    );
    expect(dict.has(PDFName.of("AP"))).toBe(true);
    for (const name of ["IT", "Measure", "Vertices", "IC", "BS"])
      expect(dict.has(PDFName.of(name))).toBe(false);
    const key = PDFName.of("OpenPlan");
    const metadata = JSON.parse(dict.lookup(key, PDFHexString).decodeText());
    expect(metadata).toMatchObject({
      version: 12,
      markup: { cutouts: mark.cutouts },
    });
    const components = dict
      .lookup(PDFName.of("Contents"), PDFHexString)
      .decodeText();
    expect(components).toContain(
      index === 0
        ? "Gross area 60 ft²\nTotal cutout deduction 10 ft²\nNet area 50 ft²\nFloor opening"
        : "Gross area 60 ft²\nTotal cutout deduction 8 ft²\nNet area 52 ft²\nNet volume 156 ft³\nSlab opening",
    );
    dict.delete(key);
  }
  const stampPath = info.outputPath("floor-openings-ordinary-stamps.pdf");
  await fs.writeFile(stampPath, await native.save());
  await page.getByLabel("PDF export mode").selectOption("flattened");
  const flatPath = info.outputPath("floor-openings-flattened.pdf");
  const flat = await PDFDocument.load(
    await download(page, "Export PDF", flatPath),
  );
  expect(flat.getPage(0).node.Annots()?.size() ?? 0).toBe(0);
  await reopen(page, nativePath);
  await expectCutoutQuantities(page);

  for (const [path, rows] of [
    [stampPath, 1],
    [flatPath, 0],
  ] as const) {
    await reopen(page, path);
    await expect(page.locator("tbody tr")).toHaveCount(rows);
    const appearance = stripeSamples(await paper.screenshot());
    for (const [index, expected] of editor.entries())
      for (const location of ["hole", "fill"] as const)
        for (const [channel, original] of expected[location].entries())
          expect(
            Math.abs(original - appearance[index][location][channel]),
          ).toBeLessThanOrEqual(10);
  }
});

test("Boolean cutouts keep editable cutters, separate islands and transparent fully removed measurements in PDF", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 980, height: 700 });
  await page.goto("/");
  const original = await verifyAdvancedCutouts(page);
  await page.setViewportSize({ width: 1440, height: 1050 });
  const projectPath = info.outputPath("boolean-cutouts.ops");
  const archive = await download(page, "Save project", projectPath);
  const snapshot = await loadProject(Uint8Array.from(archive).buffer);
  expect(snapshot.pdf).toEqual(original);
  expect(snapshot.project.version).toBe(19);
  const [, area, volume] = snapshot.project.markups;
  expect(area.cutouts).toEqual([
    [
      { x: 59, y: 57 },
      { x: 59, y: 93 },
      { x: 86, y: 93 },
      { x: 86, y: 57 },
    ],
    [
      { x: 68, y: 84 },
      { x: 68, y: 129 },
      { x: 77, y: 129 },
      { x: 77, y: 84 },
    ],
  ]);
  expect(cutoutMaterial(area)).toMatchObject({
    ok: true,
    remaining: [expect.any(Array), expect.any(Array)],
  });
  expect(volume.showCaption).toBe(false);
  expect(volume.cutouts).toHaveLength(1);
  expect(cutoutMaterial(volume)).toMatchObject({
    ok: true,
    remaining: [],
    netArea: 0,
  });
  const csv = await download(
    page,
    "CSV",
    info.outputPath("boolean-cutouts.csv"),
  );
  expect(
    Number(csv.toString().match(/"area","Floor opening","([^"]+)","ft²"/)?.[1]),
  ).toBeCloseTo(36, 8);
  expect(csv.toString()).toMatch(/"volume","Slab opening","0","ft³"/);

  await reopen(page, projectPath);
  await expectAdvancedCutouts(page);
  const paper = page.getByTestId("sheet");
  const samples = [
    [150, 72],
    [150, 140], // both painted islands
    [152, 106],
    [251, 106], // original blue stripe in split and fully removed material
    [115, 111],
    [62, 91], // overlapping void and outside the original outline
  ];
  const colors = (bytes: Buffer) => {
    const pixel = paperSampler(bytes);
    return samples.map(([x, y]) => pixel(x, y));
  };
  const editor = colors(
    await paper.screenshot({
      path: info.outputPath("boolean-editor-paper.png"),
    }),
  );
  for (const [red, green, blue] of editor.slice(0, 2)) {
    expect(red - Math.max(green, blue)).toBeGreaterThan(25);
  }
  for (const [red, , blue] of editor.slice(2, 4)) {
    expect(blue).toBeGreaterThan(160);
    expect(red).toBeLessThan(48);
  }
  for (const sample of editor.slice(4)) expect(sample).toEqual([255, 255, 255]);

  const nativePath = info.outputPath("boolean-cutouts-annotated.pdf");
  await page.getByLabel("PDF export mode").selectOption("annotations");
  const native = await PDFDocument.load(
    await download(page, "Export PDF", nativePath),
  );
  const sheet = native.getPage(0);
  expect(sheet.getRotation().angle).toBe(90);
  expect(sheet.getCropBox()).toEqual({ x: 20, y: 30, width: 250, height: 220 });
  expect(sheet.node.lookup(PDFName.of("UserUnit"), PDFNumber).asNumber()).toBe(
    2,
  );
  const annotations = sheet.node.Annots()!;
  expect(annotations.size()).toBe(3);
  for (const [index, mark] of [area, volume].entries()) {
    const stamp = native.context.lookup(annotations.get(index + 1), PDFDict);
    expect(stamp.lookup(PDFName.of("Subtype"), PDFName).asString()).toBe(
      "/Stamp",
    );
    expect(stamp.has(PDFName.of("AP"))).toBe(true);
    for (const name of ["IT", "Measure", "Vertices", "IC", "BS"])
      expect(stamp.has(PDFName.of(name))).toBe(false);
    const key = PDFName.of("OpenPlan");
    const data = JSON.parse(stamp.lookup(key, PDFHexString).decodeText());
    expect(data).toMatchObject({
      version: 12,
      markup: { cutouts: mark.cutouts },
    });
    const contents = stamp
      .lookup(PDFName.of("Contents"), PDFHexString)
      .decodeText();
    if (index === 0)
      expect(contents).toContain(
        "Total cutout deduction 24 ft²\nNet area 36 ft²",
      );
    else {
      expect(contents).toContain(
        "Total cutout deduction 60 ft²\nNet area 0 ft²\nNet volume 0 ft³",
      );
      expect(data.markup.showCaption).toBe(false);
      const rect = stamp.lookup(PDFName.of("Rect"), PDFArray);
      expect(
        rect.asArray().map((value) => (value as PDFNumber).asNumber()),
      ).toEqual([48, 127, 97, 185]);
    }
    stamp.delete(key);
  }
  const ordinaryPath = info.outputPath("boolean-cutouts-ordinary-stamps.pdf");
  await fs.writeFile(ordinaryPath, await native.save());

  await page.getByLabel("PDF export mode").selectOption("flattened");
  const flatPath = info.outputPath("boolean-cutouts-flattened.pdf");
  const flat = await PDFDocument.load(
    await download(page, "Export PDF", flatPath),
  );
  expect(flat.getPage(0).node.Annots()?.size() ?? 0).toBe(0);
  await reopen(page, nativePath);
  await expectAdvancedCutouts(page);
  const volumeRow = page
    .locator("tbody tr")
    .filter({ hasText: "Slab opening" });
  await volumeRow.click();
  await page
    .getByRole("combobox", { name: "Selected cutout", exact: true })
    .selectOption("0");
  await expect(page.getByTestId("selected-cutout-outline")).toBeVisible();
  await page
    .getByRole("button", { name: "Remove selected cutout", exact: true })
    .press("Enter");
  await expect(volumeRow).toContainText("120 ft³");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expectAdvancedCutouts(page);

  for (const [mode, path, rows] of [
    ["stamp", ordinaryPath, 1],
    ["flat", flatPath, 0],
  ] as const) {
    await reopen(page, path);
    await expect(page.locator("tbody tr")).toHaveCount(rows);
    const rendered = colors(
      await paper.screenshot({
        path: info.outputPath(`boolean-${mode}-paper.png`),
      }),
    );
    for (const [index, pixel] of rendered.entries())
      for (const [channel, value] of pixel.entries())
        expect(
          Math.abs(value - editor[index][channel]),
          `${mode} sample ${samples[index]}`,
        ).toBeLessThanOrEqual(10);
  }
});

test("ellipse cutouts retain editable affine geometry and bounded quantities across reports and PDF exports", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 980, height: 700 });
  await page.goto("/");
  const original = await verifyEllipseCutouts(page, (name) =>
    page.screenshot({ path: info.outputPath(`ellipse-${name}-980x700.png`) }),
  );
  await page.setViewportSize({ width: 1440, height: 1050 });
  const projectPath = info.outputPath("ellipse-cutouts.ops");
  const archive = await download(page, "Save project", projectPath);
  const snapshot = await loadProject(Uint8Array.from(archive).buffer);
  expect(snapshot.pdf).toEqual(original);
  expect(snapshot.project.version).toBe(19);
  const [, area, volume] = snapshot.project.markups;
  const areaEllipse = {
    kind: "ellipse",
    center: { x: 68, y: 84 },
    axisA: { x: 77, y: 84 },
    axisB: { x: 68, y: 93 },
  };
  expect(area.cutouts).toEqual([areaEllipse, expect.any(Array)]);
  expect(volume.cutouts).toEqual([
    {
      kind: "ellipse",
      center: { x: 68, y: 147 },
      axisA: { x: 77, y: 147 },
      axisB: { x: 68, y: 156 },
    },
  ]);
  const ellipseArea = Math.PI * 2;
  for (const [markup, gross, trueDeduction, multiplier] of [
    [area, 60, 20 + ellipseArea / 2, 1],
    [volume, 60, ellipseArea, 2],
  ] as const) {
    const result = measurement(markup)!;
    const trueValue = (gross - trueDeduction) * multiplier;
    expect(result.value).toBeGreaterThan(trueValue);
    expect(result.value - result.curveBounds!.below).toBeLessThanOrEqual(
      trueValue + 1e-12,
    );
  }

  await reopen(page, projectPath);
  await expectEllipseCutouts(page);
  const register = (
    await download(page, "CSV", info.outputPath("ellipse-register.csv"))
  ).toString();
  expect(register).toContain(
    '"Curve bound below estimate before rounding (in Unit)"',
  );
  expect(register).toContain(
    `"area","Floor opening","${measurement(area)!.value}","ft²"`,
  );
  expect(register).toContain(
    `"Approximate (ellipse cutout)","${measurement(volume)!.curveBounds!.below}","0"`,
  );
  await page.getByRole("button", { name: "Quantities", exact: true }).click();
  const report = (
    await download(
      page,
      "Export quantity CSV",
      info.outputPath("ellipse-quantity.csv"),
    )
  ).toString();
  expect(report).toContain(
    `"volume","General","${measurement(volume)!.value}","ft³","1","volume","Approximate (ellipse cutout)","${measurement(volume)!.curveBounds!.below}","0"`,
  );
  await page.getByRole("button", { name: "Close quantity summary" }).click();

  const paper = page.getByTestId("sheet");
  const sample = (image: Buffer) => {
    const pixel = paperSampler(image);
    return [118, 80, 150, 244, 273].map((x) => pixel(x, 106));
  };
  const editor = sample(
    await paper.screenshot({
      path: info.outputPath("ellipse-editor-paper.png"),
    }),
  );
  for (const [hole, fill] of [
    [0, 2],
    [1, 2],
    [3, 4],
  ]) {
    expect(editor[hole][2]).toBeGreaterThan(160);
    expect(editor[hole][0]).toBeLessThan(48);
    expect(editor[fill][0] - editor[hole][0]).toBeGreaterThan(15);
  }

  await page.getByLabel("PDF export mode").selectOption("annotations");
  const nativePath = info.outputPath("ellipse-cutouts-annotated.pdf");
  const native = await PDFDocument.load(
    await download(page, "Export PDF", nativePath),
  );
  const sheet = native.getPage(0);
  expect(sheet.getRotation().angle).toBe(90);
  expect(sheet.getCropBox()).toEqual({ x: 20, y: 30, width: 250, height: 220 });
  expect(sheet.node.lookup(PDFName.of("UserUnit"), PDFNumber).asNumber()).toBe(
    2,
  );
  const annots = sheet.node.Annots()!;
  expect(annots.size()).toBe(3);
  for (const [index, markup] of [area, volume].entries()) {
    const annotation = native.context.lookup(annots.get(index + 1), PDFDict);
    expect(annotation.lookup(PDFName.of("Subtype"), PDFName).asString()).toBe(
      "/Stamp",
    );
    expect(annotation.has(PDFName.of("AP"))).toBe(true);
    for (const name of ["IT", "Measure", "Vertices", "IC", "BS"])
      expect(annotation.has(PDFName.of(name))).toBe(false);
    const key = PDFName.of("OpenPlan");
    const metadata = JSON.parse(
      annotation.lookup(key, PDFHexString).decodeText(),
    );
    expect(metadata).toMatchObject({
      version: 12,
      markup: { cutouts: markup.cutouts },
    });
    const contents = annotation
      .lookup(PDFName.of("Contents"), PDFHexString)
      .decodeText();
    expect(contents).toContain("Ellipse cutout quantities are approximate.");
    expect(contents).toMatch(/Net area curve overestimate at most .* ft²/);
    expect(contents).toContain("before numeric and display rounding");
    if (index === 1)
      expect(contents).toMatch(/Net volume curve overestimate at most .* ft³/);
    annotation.delete(key);
  }
  const unboundPath = info.outputPath("ellipse-ordinary-stamps.pdf");
  await fs.writeFile(unboundPath, await native.save());
  await page.getByLabel("PDF export mode").selectOption("flattened");
  const flatPath = info.outputPath("ellipse-cutouts-flattened.pdf");
  const flat = await PDFDocument.load(
    await download(page, "Export PDF", flatPath),
  );
  expect(flat.getPage(0).node.Annots()?.size() ?? 0).toBe(0);
  await reopen(page, nativePath);
  await expectEllipseCutouts(page);
  for (const [path, rows] of [
    [unboundPath, 1],
    [flatPath, 0],
  ] as const) {
    await reopen(page, path);
    await expect(page.locator("tbody tr")).toHaveCount(rows);
    const appearance = sample(await paper.screenshot());
    for (const [index, expected] of editor.entries())
      for (const [channel, value] of expected.entries())
        expect(
          Math.abs(value - appearance[index][channel]),
        ).toBeLessThanOrEqual(10);
  }
});
