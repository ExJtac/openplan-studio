import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import {
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
  degrees,
  PDFNumber,
} from "pdf-lib";
import { PNG } from "pngjs";
import { admitImageBytes, originalImageBytes } from "./assets";
import {
  imageFiles,
  imageFixturePDF,
  expectImages,
  jpegName,
  pngName,
  verifyImageMarkup,
} from "./image-markup-check.mjs";
import { emptyProject, type Markup } from "../model";
import { copyMarkups } from "../markup-editing";
import { loadProject, saveProject } from "../project";

const undo = process.platform === "darwin" ? "Meta+z" : "Control+z";
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

async function download(page: Page, command: string, path: string) {
  const pending = page.waitForEvent("download");
  await button(page, command).click();
  await (await pending).saveAs(path);
  return fs.readFile(path);
}

async function open(page: Page, path: string, name: string) {
  await page.getByLabel("Open PDF or project").setInputFiles(path);
  await expect(page.getByRole("tab", { name, exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(
    page.getByText("Document opened locally", { exact: true }),
  ).toBeVisible();
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
}

function pixel(bytes: Buffer, x: number, y: number) {
  const { data, width, height } = PNG.sync.read(bytes);
  const offset =
    (Math.round((y * height) / 500) * width + Math.round((x * width) / 440)) *
    4;
  return Array.from(data.subarray(offset, offset + 3));
}
const points = [
  [110, 110],
  [170, 110],
  [211, 110],
  [292, 73],
  [340, 73],
  [292, 170],
  [340, 170],
];
function samples(bytes: Buffer) {
  return points.map(([x, y]) => pixel(bytes, x, y));
}
function near(actual: number[], expected: number[], tolerance = 12) {
  for (const [i, channel] of actual.entries())
    expect(Math.abs(channel - expected[i])).toBeLessThanOrEqual(tolerance);
}
function pdfImageStamps(pdf: PDFDocument, sheet = 0) {
  const refs = pdf.getPage(sheet).node.Annots()!;
  return Array.from({ length: refs.size() }, (_, index) =>
    refs.lookup(index, PDFDict),
  );
}

test("places local PNG and mirrored EXIF JPEG, preserves exact originals, and renders both PDF modes", async ({
  page,
}, info) => {
  test.setTimeout(65_000);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 980, height: 700 });
  await page.goto("/");
  const { bytes, files } = await verifyImageMarkup(page, () =>
    page.screenshot({ path: info.outputPath("image-placement-980x700.png") }),
  );
  await page.setViewportSize({ width: 1440, height: 1080 });
  const workingTab = page.getByRole("tab", {
    name: "Image detail sheet.pdf",
    exact: true,
  });
  const saved = await download(
    page,
    "Save project",
    info.outputPath("image-detail.ops"),
  );
  const snapshot = await loadProject(Uint8Array.from(saved).buffer);
  expect(snapshot.pdf).toEqual(bytes);
  const [png, jpeg] = snapshot.project.markups;
  expect(snapshot.project.version).toBe(25);
  expect(Object.keys(snapshot.project.imageAssets!)).toHaveLength(2);
  for (const [index, mark] of [png, jpeg].entries()) {
    expect(mark.kind).toBe("image");
    expect(mark.points).toHaveLength(3);
    expect(mark.calibration).toBeUndefined();
    expect(
      Buffer.from(
        originalImageBytes(snapshot.project.imageAssets![mark.imageAssetId!]),
      ),
    ).toEqual(files[index].buffer);
  }
  expect(jpeg.subject).toBe(jpegName);
  expect(
    Math.abs(jpeg.points[1].y - jpeg.points[0].y) /
      Math.abs(jpeg.points[2].x - jpeg.points[0].x),
  ).toBeCloseTo(72 / 120, 8);
  const paper = page.getByTestId("sheet");
  const editor = samples(
    await paper.screenshot({ path: info.outputPath("image-editor.png") }),
  );
  const colors = [
    [238, 133, 28],
    [20, 61, 204],
    [129, 97, 116],
    [213, 33, 41],
    [49, 88, 209],
    [40, 180, 84],
    [245, 217, 37],
  ];
  editor.forEach((color, i) => near(color, colors[i]));

  const mode = page.getByLabel("PDF export mode");
  await mode.selectOption("annotations");
  const annotated = info.outputPath("image-annotations.pdf");
  const pdf = await PDFDocument.load(
    await download(page, "Export PDF", annotated),
  );
  expect(pdf.getPage(0).getRotation().angle).toBe(90);
  expect(pdf.getPage(0).getCropBox()).toEqual({
    x: 20,
    y: 30,
    width: 250,
    height: 220,
  });
  expect(
    pdf.getPage(0).node.lookup(PDFName.of("UserUnit"), PDFNumber).asNumber(),
  ).toBe(2);
  const stamps = pdfImageStamps(pdf);
  expect(stamps).toHaveLength(2);
  const key = PDFName.of("OpenPlan"),
    assetKey = PDFName.of("OpenPlanImageAsset");
  for (const [i, stamp] of stamps.entries()) {
    expect(stamp.get(PDFName.of("Subtype"))).toBe(PDFName.of("Stamp"));
    expect(stamp.get(PDFName.of("Name"))).toBe(PDFName.of("OpenPlanImage"));
    expect(stamp.has(PDFName.of("Measure"))).toBe(false);
    expect(
      JSON.parse(stamp.lookup(key, PDFHexString).decodeText()),
    ).toMatchObject({
      version: 18,
      markup: {
        imageAssetId: [png, jpeg][i].imageAssetId,
        calibration: { kind: "imported", scale: null },
      },
    });
    expect(
      Buffer.from((stamp.lookup(assetKey) as PDFRawStream).getContents()),
    ).toEqual(files[i].buffer);
  }
  // Corrupt one original stream and strip the other private record. Both native
  // appearances must survive when OpenPlan cannot reconstruct their edit state.
  pdf.context.assign(
    stamps[0].get(assetKey) as import("pdf-lib").PDFRef,
    pdf.context.stream(Uint8Array.of(0, 1), { Type: "OpenPlanImageAsset" }),
  );
  stamps[1].delete(key);
  const ordinary = info.outputPath("image-ordinary-stamps.pdf");
  await fs.writeFile(ordinary, await pdf.save());
  await mode.selectOption("flattened");
  const flat = info.outputPath("image-flattened.pdf");
  const flattened = await PDFDocument.load(
    await download(page, "Export PDF", flat),
  );
  expect(flattened.getPage(0).node.Annots()?.size() ?? 0).toBe(0);
  expect(
    flattened.context
      .enumerateIndirectObjects()
      .some(
        ([, obj]) =>
          obj instanceof PDFRawStream &&
          obj.dict.get(PDFName.of("Type")) === assetKey,
      ),
  ).toBe(false);

  for (const [path, name] of [
    [ordinary, "image-ordinary-stamps.pdf"],
    [flat, "image-flattened.pdf"],
  ]) {
    await open(page, path, name);
    await expect(page.locator("tbody tr")).toHaveCount(0);
    const pixels = samples(
      await paper.screenshot({
        path: info.outputPath(name.replace(/\.pdf$/, ".png")),
      }),
    );
    pixels.forEach((color, i) => near(color, editor[i]));
  }
  await open(page, annotated, "image-annotations.pdf");
  await expectImages(page);

  await workingTab.click();
  const rows = page.locator("tbody tr");
  await rows.filter({ hasText: pngName }).click();
  await button(page, "Copy").click();
  await expect(page.getByText(/1 markup\(s\) copied/)).toBeVisible();
  const clipboard = JSON.parse(
    await page.evaluate(() => navigator.clipboard.readText()),
  );
  expect(Object.keys(clipboard.imageAssets)).toEqual([png.imageAssetId]);
  await button(page, "Paste").click();
  await expectImages(page, 3);
  await mode.selectOption("annotations");
  const duplicates = await PDFDocument.load(
    await download(page, "Export PDF", info.outputPath("image-duplicates.pdf")),
  );
  expect(
    new Set(
      pdfImageStamps(duplicates).map((stamp) =>
        stamp.get(assetKey)?.toString(),
      ),
    ).size,
  ).toBe(2);
  await page.keyboard.press(undo);

  await rows.filter({ hasText: pngName }).click();
  await button(page, "Tools").click();
  await page.getByLabel("Tool or set name").fill("Field detail image");
  await button(page, "Save selection as tool").click();
  await expect(page.getByLabel("Mode for Field detail image")).toHaveValue(
    "drawing",
  );
  const library = JSON.parse(
    (
      await download(
        page,
        "Export set",
        info.outputPath("image-tool.optools.json"),
      )
    ).toString(),
  );
  expect(Object.keys(library.imageAssets)).toEqual([png.imageAssetId]);
  expect(library.sets[0].tools[0].markups[0].imageAssetId).toBe(
    png.imageAssetId,
  );

  await rows.filter({ hasText: pngName }).click();
  await page.keyboard.press("Delete");
  await expectImages(page, 1);
  const pruned = await loadProject(
    Uint8Array.from(
      await download(page, "Save project", info.outputPath("image-pruned.ops")),
    ).buffer,
  );
  expect(Object.keys(pruned.project.imageAssets!)).toEqual([jpeg.imageAssetId]);
  await page.keyboard.press(undo);
  await expectImages(page);

  await page.getByLabel("Insert PDF files").setInputFiles(annotated);
  await page
    .getByRole("dialog", { name: "Review PDF insertion" })
    .getByRole("button", { name: "Insert 1 sheet" })
    .click();
  const combined = await loadProject(
    Uint8Array.from(
      await download(
        page,
        "Save project",
        info.outputPath("image-combined.ops"),
      ),
    ).buffer,
  );
  expect(Object.keys(combined.project.imageAssets!)).toHaveLength(2);
  expect(combined.project.markups.map((mark) => mark.page)).toEqual([
    0, 0, 1, 1,
  ]);
  expect(Object.values(combined.originals)).toContainEqual(bytes);

  const destination = await page.context().browser()!.newContext();
  try {
    const tab = await destination.newPage();
    await tab.goto(page.url());
    await tab.getByLabel("Open PDF or project").setInputFiles({
      name: "Tool image destination.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from(bytes),
    });
    await expect(
      tab.getByText("Document opened locally", { exact: true }),
    ).toBeVisible();
    await button(tab, "Tools").click();
    await tab
      .getByLabel("Import tool library")
      .setInputFiles(info.outputPath("image-tool.optools.json"));
    await tab
      .getByLabel("Tool set", { exact: true })
      .selectOption({ index: 1 });
    const tool = tab.getByRole("button", {
      name: "Use tool Field detail image",
      exact: true,
    });
    await expect(tool.locator("[data-image-frame] image")).toHaveCount(1);
    await tool.click();
    await tab
      .getByTestId("drawing-surface")
      .click({ position: { x: 200, y: 190 } });
    await expectImages(tab, 1);
    const placed = await loadProject(
      Uint8Array.from(
        await download(
          tab,
          "Save project",
          info.outputPath("image-tool-placed.ops"),
        ),
      ).buffer,
    );
    expect(Object.keys(placed.project.imageAssets!)).toEqual([
      png.imageAssetId,
    ]);
    expect(
      Buffer.from(
        originalImageBytes(placed.project.imageAssets![png.imageAssetId!]),
      ),
    ).toEqual(files[0].buffer);
  } finally {
    await destination.close();
  }
});

const holdImageDecode = () => {
  const original = window.createImageBitmap.bind(window);
  let release: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  Object.assign(window, {
    releaseImageDecode: () => release(),
    holdImageDecode: false,
    pendingImageDecodes: 0,
  });
  window.createImageBitmap = (async (...args: Parameters<typeof original>) => {
    if (
      (window as unknown as { holdImageDecode: boolean }).holdImageDecode &&
      args[0] instanceof Blob &&
      args[0].type === "image/jpeg"
    ) {
      (window as unknown as { pendingImageDecodes: number })
        .pendingImageDecodes++;
      await gate;
    }
    return original(...args);
  }) as typeof window.createImageBitmap;
};

test("discards an abandoned image placement and refuses a cold paste after a concurrent rotation", async ({
  page,
}, info) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.addInitScript(holdImageDecode);
  await page.goto("/");
  const bytes = await imageFixturePDF();
  const files = await imageFiles(page);
  const input = page.getByLabel("Open PDF or project");
  await input.setInputFiles({
    name: "Guarded image.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(bytes),
  });
  await expect(
    page.getByText("Document opened locally", { exact: true }),
  ).toBeVisible();
  const active = page.getByRole("tab", {
    name: "Guarded image.pdf",
    exact: true,
  });
  await button(page, "Image").click();
  await page.getByLabel("Choose local PNG or JPEG").setInputFiles(files[0]);
  await expect(page.getByLabel("Image placement")).toBeVisible();
  const surface = page.getByTestId("drawing-surface");
  await surface.click({ position: { x: 80, y: 80 } });
  await expect(surface.getByTestId("image-placement-point")).toHaveCount(1);
  await input.setInputFiles({
    name: "Second sheet.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(bytes),
  });
  await expect(
    page.getByRole("tab", { name: "Second sheet.pdf", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await active.click();
  await expect(surface.getByTestId("image-placement-point")).toHaveCount(0);
  await expect(button(page, "Undo")).toBeDisabled();

  const { id, asset } = await admitImageBytes(files[1].buffer);
  const mark: Markup = {
    id: "cold",
    kind: "image",
    page: 0,
    imageAssetId: id,
    points: [
      { x: 10, y: 90 },
      { x: 50, y: 90 },
      { x: 10, y: 40 },
    ],
    color: "#000000",
    width: 0,
    text: "",
    author: "",
    status: "Open",
    created: "",
    depthMeters: 0,
    layer: "General",
  };
  const project = {
    ...emptyProject("test clipboard"),
    markups: [mark],
    imageAssets: { [id]: asset },
  };
  const clipboard = copyMarkups(project, [mark], {
    width: 440,
    height: 500,
    transform: [1, 0, 0, -1, 0, 500],
  });
  await page.evaluate(async (content) => {
    (window as unknown as { holdImageDecode: boolean }).holdImageDecode = true;
    await navigator.clipboard.writeText(content);
  }, clipboard);
  await button(page, "Paste").click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as { pendingImageDecodes: number })
            .pendingImageDecodes,
      ),
    )
    .toBe(1);
  await button(page, "Rotate page").press("Enter");
  await page.evaluate(() =>
    (
      window as unknown as { releaseImageDecode: () => void }
    ).releaseImageDecode(),
  );
  await expect(
    page.getByText(/drawing changed while the clipboard was loading/i),
  ).toBeVisible();
  const after = await loadProject(
    Uint8Array.from(
      await download(
        page,
        "Save project",
        info.outputPath("image-guarded.ops"),
      ),
    ).buffer,
  );
  expect(after.project.rotations).toEqual({ "0": 90 });
  expect(after.project.markups).toEqual([]);

  const coldContext = await page
    .context()
    .browser()!
    .newContext({ viewport: { width: 980, height: 700 } });
  try {
    const cold = await coldContext.newPage();
    await cold.addInitScript(holdImageDecode);
    await cold.goto(page.url());
    const plain = await PDFDocument.create();
    const sheet = plain.addPage([220, 250]);
    sheet.setRotation(degrees(0));
    const source = await plain.save();
    // This unmounted project reaches production export before any image decode.
    // The hidden mark has no asset, so exporting the visible page must ignore it.
    await cold.evaluate(
      ({ source, project }) => {
        const scope = window as unknown as {
          holdImageDecode: boolean;
          exportDone: boolean;
          exportResult: Promise<number[]>;
        };
        scope.holdImageDecode = true;
        scope.exportDone = false;
        scope.exportResult = (async () => {
          const entry = "/src/pdf.tsx";
          const { openPDF, exportPDF } = (await import(
            entry
          )) as typeof import("../pdf");
          const input = Uint8Array.from(source);
          const doc = await openPDF(input);
          try {
            const result = await exportPDF(input, project, doc, "annotations");
            return [...result.bytes];
          } finally {
            await doc.loadingTask.destroy();
            scope.exportDone = true;
          }
        })();
        void scope.exportResult.catch(() => {});
      },
      {
        source: [...source],
        project: {
          ...project,
          hiddenLayers: ["Hidden"],
          markups: [
            mark,
            {
              ...mark,
              id: "hidden",
              layer: "Hidden",
              imageAssetId: "0".repeat(64),
            },
          ],
        },
      },
    );
    await expect
      .poll(() =>
        cold.evaluate(
          () =>
            (window as unknown as { pendingImageDecodes: number })
              .pendingImageDecodes,
        ),
      )
      .toBe(1);
    expect(
      await cold.evaluate(
        () => (window as unknown as { exportDone: boolean }).exportDone,
      ),
    ).toBe(false);
    const generated = await cold.evaluate(() => {
      const scope = window as unknown as {
        releaseImageDecode: () => void;
        exportResult: Promise<number[]>;
      };
      scope.releaseImageDecode();
      return scope.exportResult;
    });
    const output = await PDFDocument.load(Uint8Array.from(generated));
    const stamps = pdfImageStamps(output);
    expect(stamps).toHaveLength(1);
    const embedded = stamps[0].lookup(
      PDFName.of("OpenPlanImageAsset"),
    ) as PDFRawStream;
    expect(Buffer.from(embedded.getContents())).toEqual(files[1].buffer);
    await fs.writeFile(
      info.outputPath("image-cold.pdf"),
      Uint8Array.from(generated),
    );
  } finally {
    await coldContext.close();
  }
});

test("Edit image crops by source pixel insets, keeps remaining pixels on paper, changes opacity and undoes as one change", async ({
  page,
}, info) => {
  const image = new PNG({ width: 16, height: 10 });
  image.data.fill(160);
  const { id, asset } = await admitImageBytes(
    Uint8Array.from(PNG.sync.write(image)),
  );
  const pdf = await PDFDocument.create();
  pdf.addPage([200, 140]);
  const mark: Markup = {
    id: "detail",
    kind: "image",
    imageAssetId: id,
    points: [
      { x: 20, y: 120 },
      { x: 100, y: 120 },
      { x: 20, y: 70 },
    ],
    page: 0,
    color: "#000000",
    width: 0,
    text: "",
    author: "",
    status: "Open",
    layer: "General",
    created: "",
    depthMeters: 0,
  };
  const path = info.outputPath("crop-source.ops");
  await fs.writeFile(
    path,
    await saveProject(
      {
        ...emptyProject("crop-source.pdf"),
        markups: [mark],
        imageAssets: { [id]: asset },
      },
      await pdf.save(),
    ),
  );
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles(path);
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  await page.locator(".register tbody tr").first().click();
  await button(page, "Edit image").click();
  const dialog = page.getByRole("dialog", { name: "Edit image" });
  await expect(dialog.getByLabel("Image frame size")).toHaveText(
    "80.00 × 50.00 pt",
  );
  const apply = dialog.getByRole("button", { name: "Apply image changes" });
  await dialog.getByLabel("Left inset (px)").fill("12");
  await dialog.getByLabel("Right inset (px)").fill("4");
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(apply).toBeDisabled();
  await dialog.getByLabel("Left inset (px)").fill("4");
  await dialog.getByLabel("Top inset (px)").fill("2");
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await expect(dialog.getByLabel("Image frame size")).toHaveText(
    "40.00 × 40.00 pt",
  );
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(button(page, "Edit image")).toBeFocused();
  const untouched = await loadProject(
    Uint8Array.from(
      await download(page, "Save project", info.outputPath("untouched.ops")),
    ).buffer,
  );
  expect(untouched.project.markups).toEqual([mark]);

  await button(page, "Edit image").click();
  await dialog.getByLabel("Left inset (px)").fill("4");
  await dialog.getByLabel("Right inset (px)").fill("4");
  await dialog.getByLabel("Top inset (px)").fill("2");
  await dialog.getByLabel("Opacity").fill("50");
  await apply.click();
  await expect(dialog).toHaveCount(0);
  const cropped = await loadProject(
    Uint8Array.from(
      await download(page, "Save project", info.outputPath("cropped.ops")),
    ).buffer,
  );
  expect(cropped.project.version).toBe(25);
  const [edited] = cropped.project.markups;
  expect(edited.imageCrop).toEqual({
    left: 0.25,
    top: 0.2,
    right: 0.75,
    bottom: 1,
  });
  expect(edited.opacity).toBe(0.5);
  const expected = [
    { x: 40, y: 110 },
    { x: 80, y: 110 },
    { x: 40, y: 70 },
  ];
  edited.points.forEach((point, index) => {
    expect(point.x).toBeCloseTo(expected[index].x, 6);
    expect(point.y).toBeCloseTo(expected[index].y, 6);
  });
  expect(originalImageBytes(cropped.project.imageAssets![id])).toEqual(
    originalImageBytes(asset),
  );

  await page.getByTestId("drawing-surface").focus();
  await page.keyboard.press(undo);
  const restored = await loadProject(
    Uint8Array.from(
      await download(page, "Save project", info.outputPath("restored.ops")),
    ).buffer,
  );
  expect(restored.project.markups).toEqual([mark]);
});

test("exports a cropped half-opacity image in both PDF modes and restores it from the editable PDF", async ({
  page,
}, info) => {
  // Left half red, right half blue. The crop keeps only the blue half.
  const image = new PNG({ width: 16, height: 10 });
  for (let y = 0; y < 10; y++)
    for (let x = 0; x < 16; x++)
      image.data.set(
        x < 8 ? [213, 33, 41, 255] : [49, 88, 209, 255],
        (y * 16 + x) * 4,
      );
  const original = Uint8Array.from(PNG.sync.write(image));
  const { id, asset } = await admitImageBytes(original);
  const crop = { left: 0.5, top: 0, right: 1, bottom: 1 };
  const pdf = await PDFDocument.create();
  pdf.addPage([200, 140]);
  const mark: Markup = {
    id: "detail",
    kind: "image",
    imageAssetId: id,
    imageCrop: crop,
    opacity: 0.5,
    points: [
      { x: 20, y: 120 },
      { x: 100, y: 120 },
      { x: 20, y: 70 },
    ],
    page: 0,
    color: "#000000",
    width: 0,
    text: "",
    author: "",
    status: "Open",
    layer: "General",
    created: "",
    depthMeters: 0,
  };
  const source = info.outputPath("crop-export.ops");
  await fs.writeFile(
    source,
    await saveProject(
      {
        ...emptyProject("crop-export.pdf"),
        markups: [mark],
        imageAssets: { [id]: asset },
      },
      await pdf.save(),
    ),
  );
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles(source);
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  await expect(
    page.getByTestId("drawing-surface").locator("[data-image-frame] image"),
  ).toHaveCount(1);

  // Paper points in top-left coordinates of the 200 × 140 pt sheet: two inside
  // the frame, one beside it and one below it.
  const paper = page.getByTestId("sheet");
  const sample = async (name: string) => {
    const { data, width, height } = PNG.sync.read(
      await paper.screenshot({ path: info.outputPath(name) }),
    );
    return [
      [30, 45],
      [90, 45],
      [130, 45],
      [60, 100],
    ].map(([x, y]) => {
      const offset =
        (Math.floor((y / 140) * height) * width +
          Math.floor((x / 200) * width)) *
        4;
      return Array.from(data.subarray(offset, offset + 3));
    });
  };
  // Blue at half opacity over white paper; red would show an ignored crop.
  const blended = [152, 172, 232];
  const white = [255, 255, 255];
  const expected = [blended, blended, white, white];
  (await sample("crop-export-editor.png")).forEach((color, i) =>
    near(color, expected[i]),
  );

  const mode = page.getByLabel("PDF export mode");
  await mode.selectOption("annotations");
  const annotated = info.outputPath("crop-export-annotations.pdf");
  const editable = await PDFDocument.load(
    await download(page, "Export PDF", annotated),
  );
  const [stamp] = pdfImageStamps(editable);
  const key = PDFName.of("OpenPlan"),
    assetKey = PDFName.of("OpenPlanImageAsset");
  expect(
    JSON.parse(stamp.lookup(key, PDFHexString).decodeText()),
  ).toMatchObject({
    version: 18,
    markup: { imageAssetId: id, imageCrop: crop, opacity: 0.5 },
  });
  // The whole original travels; the crop only selects pixels.
  expect(
    Buffer.from((stamp.lookup(assetKey) as PDFRawStream).getContents()),
  ).toEqual(Buffer.from(original));
  stamp.delete(key);
  const ordinary = info.outputPath("crop-export-ordinary-stamp.pdf");
  await fs.writeFile(ordinary, await editable.save());

  await mode.selectOption("flattened");
  const flat = info.outputPath("crop-export-flattened.pdf");
  const flattened = await PDFDocument.load(
    await download(page, "Export PDF", flat),
  );
  expect(flattened.getPage(0).node.Annots()?.size() ?? 0).toBe(0);

  for (const [path, name] of [
    [ordinary, "crop-export-ordinary-stamp.pdf"],
    [flat, "crop-export-flattened.pdf"],
  ]) {
    await open(page, path, name);
    await expect(page.locator(".register tbody tr")).toHaveCount(0);
    (await sample(name.replace(/\.pdf$/, ".png"))).forEach((color, i) =>
      near(color, expected[i]),
    );
  }

  await open(page, annotated, "crop-export-annotations.pdf");
  await expect(page.locator(".register tbody tr")).toHaveCount(1);
  const restored = await loadProject(
    Uint8Array.from(
      await download(
        page,
        "Save project",
        info.outputPath("crop-export-restored.ops"),
      ),
    ).buffer,
  );
  const [reopened] = restored.project.markups;
  expect(reopened.imageCrop).toEqual(crop);
  expect(reopened.opacity).toBe(0.5);
  reopened.points.forEach((point, index) => {
    expect(point.x).toBeCloseTo(mark.points[index].x, 6);
    expect(point.y).toBeCloseTo(mark.points[index].y, 6);
  });
  expect(originalImageBytes(restored.project.imageAssets![id])).toEqual(
    originalImageBytes(asset),
  );
  (await sample("crop-export-restored.png")).forEach((color, i) =>
    near(color, expected[i]),
  );
});
