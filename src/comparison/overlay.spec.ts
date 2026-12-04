import { test, expect, type Page, type TestInfo } from "@playwright/test";
import {
  PDFDocument,
  PDFDict,
  PDFArray,
  PDFName,
  PDFRawStream,
  decodePDFRawStream,
} from "pdf-lib";
import fs from "node:fs/promises";
import { saveProject, loadProject } from "../project";
import { cropFixture } from "../../tests/fixtures/crops";

async function drawings(shift = false) {
  const inputs = [];
  for (const [index, name] of ["Previous.pdf", "Revised.pdf"].entries()) {
    const pdf = await PDFDocument.create(),
      p = pdf.addPage([600, 400]);
    const x = index && shift ? 20 : 0,
      y = index && shift ? -10 : 0;
    p.drawRectangle({ x: 80 + x, y: 300 + y, width: 180, height: 12 });
    p.drawRectangle({
      x: 80 + x,
      y: (index ? 160 : 230) + y,
      width: 180,
      height: 12,
    });
    inputs.push({
      name,
      mimeType: "application/pdf",
      buffer: Buffer.from(await pdf.save()),
    });
  }
  return inputs;
}
async function review(
  page: Page,
  inputs: Awaited<ReturnType<typeof drawings>>,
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
}
async function ready(page: Page) {
  await expect(page.getByTestId("overlay-canvas")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Export layered PDF", exact: true }),
  ).toBeEnabled();
}
async function exported(page: Page, info: TestInfo, name: string) {
  const pending = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Export layered PDF", exact: true })
    .click();
  const path = info.outputPath(name);
  await (await pending).saveAs(path);
  const bytes = await fs.readFile(path),
    pdf = await PDFDocument.load(bytes);
  const optional = pdf.catalog.lookup(PDFName.of("OCProperties"), PDFDict),
    groups = optional.lookup(PDFName.of("OCGs"), PDFArray),
    defaults = optional.lookup(PDFName.of("D"), PDFDict);
  const tree = pdf.catalog
    .lookup(PDFName.of("Names"), PDFDict)
    .lookup(PDFName.of("EmbeddedFiles"), PDFDict)
    .lookup(PDFName.of("Names"), PDFArray);
  const file = pdf.context.lookup(
    tree
      .lookup(1, PDFDict)
      .lookup(PDFName.of("EF"), PDFDict)
      .get(PDFName.of("F")),
  );
  if (!(file instanceof PDFRawStream))
    throw new Error("Overlay recipe stream is missing.");
  const recipe = JSON.parse(
    new TextDecoder().decode(decodePDFRawStream(file).decode()),
  ) as {
    bounds: { x: number; y: number; width: number; height: number };
    layers: {
      matrix: number[];
      paper: { width: number; height: number };
      resolution: { dpi: number };
      sourceView: { viewBox: number[]; rotation: number; userUnit: number };
      source: { page: number; name: string };
    }[];
  };
  return { path, pdf, groups, defaults, recipe };
}
async function pixel(page: Page, testId: string, x: number, y: number) {
  const canvas =
    testId === "sheet"
      ? page.getByTestId(testId).locator("canvas")
      : page.getByTestId(testId);
  return canvas.evaluate(
    (node, point) => {
      const c = node as HTMLCanvasElement;
      return [
        ...c
          .getContext("2d")!
          .getImageData(
            Math.floor(point.x * c.width),
            Math.floor(point.y * c.height),
            1,
            1,
          ).data,
      ].slice(0, 3);
    },
    { x, y },
  );
}
test("colored drawing overlays export independent PDF layers and a recipe, reopen with matching appearance, and preserve source projects", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const inputs = await drawings();
  await review(page, inputs);
  await ready(page);
  await expect
    .poll(() => pixel(page, "overlay-canvas", 100 / 600, 94 / 400))
    .toEqual([0, 21, 14]);
  expect(await pixel(page, "overlay-canvas", 100 / 600, 164 / 400)).toEqual([
    224, 32, 32,
  ]);
  expect(await pixel(page, "overlay-canvas", 100 / 600, 234 / 400)).toEqual([
    0, 168, 112,
  ]);
  const out = await exported(page, info, "colored-overlay.pdf");
  expect(out.groups.size()).toBe(2);
  expect(out.defaults.lookup(PDFName.of("ON"), PDFArray).size()).toBe(2);
  expect(out.recipe.layers.map((l) => l.source.name)).toEqual([
    "Previous.pdf",
    "Revised.pdf",
  ]);
  expect(out.pdf.getPages()[0].getSize()).toEqual({ width: 600, height: 400 });
  await page.setViewportSize({ width: 980, height: 700 });
  await expect
    .poll(async () => {
      const canvas = (await page.getByTestId("overlay-canvas").boundingBox())!;
      const viewport = (await page
        .getByLabel("Overlay drawing viewport")
        .boundingBox())!;
      return (
        canvas.width <= viewport.width - 47 &&
        canvas.height <= viewport.height - 47
      );
    })
    .toBe(true);
  await page.screenshot({ path: info.outputPath("overlay-workspace.png") });
  await page.getByLabel("Show drawing", { exact: true }).uncheck();
  await ready(page);
  expect(await pixel(page, "overlay-canvas", 100 / 600, 234 / 400)).toEqual([
    255, 255, 255,
  ]);
  const hidden = await exported(page, info, "hidden-layer-overlay.pdf");
  expect(hidden.defaults.lookup(PDFName.of("OFF"), PDFArray).size()).toBe(1);
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("dialog", { name: "Side-by-side drawing review" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("tab").getByLabel("Unsaved changes")).toHaveCount(
    0,
  );
  const save = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  const path = info.outputPath("source.ops");
  await (await save).saveAs(path);
  const saved = await loadProject(
    Uint8Array.from(await fs.readFile(path)).buffer,
  );
  expect(Buffer.from(saved.pdf)).toEqual(inputs[0].buffer);
  expect(saved.project.markups).toHaveLength(0);
  await page.getByLabel("Open PDF or project").setInputFiles(out.path);
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  expect(await pixel(page, "sheet", 100 / 600, 94 / 400)).toEqual([0, 21, 14]);
  expect(await pixel(page, "sheet", 100 / 600, 234 / 400)).toEqual([
    0, 168, 112,
  ]);
  await page.getByLabel("Open PDF or project").setInputFiles(hidden.path);
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  expect(await pixel(page, "sheet", 100 / 600, 234 / 400)).toEqual([
    255, 255, 255,
  ]);
  // A separate PDF layer switch reveals the retained drawing without regenerating it.
  hidden.defaults.set(
    PDFName.of("ON"),
    hidden.pdf.context.obj(hidden.groups.asArray()),
  );
  hidden.defaults.set(PDFName.of("OFF"), hidden.pdf.context.obj([]));
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "revealed.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await hidden.pdf.save()),
  });
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  expect(await pixel(page, "sheet", 100 / 600, 234 / 400)).toEqual([
    0, 168, 112,
  ]);
  expect(errors).toEqual([]);
});
test("anchor alignment, multiple drawing layers and reference changes keep placement explicit", async ({
  page,
}, info) => {
  await review(page, await drawings(true));
  await ready(page);
  const anchors = async (name: string, points: number[][]) => {
    const target = page.getByTestId(name),
      box = (await target.boundingBox())!;
    for (const [x, y] of points)
      await target.click({
        position: { x: (x / 600) * box.width, y: (y / 400) * box.height },
      });
  };
  await page
    .getByRole("button", { name: "Align by points", exact: true })
    .click();
  await anchors("reference-anchors", [
    [80, 88],
    [260, 88],
  ]);
  await anchors("moving-anchors", [
    [100, 98],
    [280, 98],
  ]);
  await page
    .getByRole("button", { name: "Apply alignment", exact: true })
    .click();
  await ready(page);
  const aligned = await exported(page, info, "aligned-overlay.pdf");
  // Pointer anchors are quantized to CSS pixels; exact affine math is checked separately.
  expect(Math.abs(aligned.recipe.layers[1].matrix[4] + 20)).toBeLessThan(2);
  expect(Math.abs(aligned.recipe.layers[1].matrix[5] + 10)).toBeLessThan(2);
  expect(Math.abs(aligned.recipe.bounds.width - 620)).toBeLessThan(2);
  expect(Math.abs(aligned.recipe.bounds.height - 410)).toBeLessThan(2);
  expect(await pixel(page, "overlay-canvas", 120 / 620, 104 / 410)).toEqual([
    0, 21, 14,
  ]);
  await page
    .getByRole("button", { name: "Align by points", exact: true })
    .click();
  await page.getByLabel("Anchor alignment mode").selectOption("3");
  await anchors("reference-anchors", [
    [80, 88],
    [160, 88],
    [260, 88],
  ]);
  await anchors("moving-anchors", [
    [100, 98],
    [180, 98],
    [280, 98],
  ]);
  await page
    .getByRole("button", { name: "Apply alignment", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText("triangle");
  await page
    .getByRole("button", { name: "Clear anchors", exact: true })
    .click();
  await anchors("reference-anchors", [
    [80, 88],
    [260, 88],
    [80, 170],
  ]);
  await anchors("moving-anchors", [
    [100, 98],
    [280, 98],
    [100, 180],
  ]);
  await page
    .getByRole("button", { name: "Apply alignment", exact: true })
    .click();
  await ready(page);
  await page.getByLabel("Horizontal offset (mm)").fill("");
  await expect(page.getByLabel("Horizontal offset (mm)")).toHaveValue("");
  await page.getByLabel("Horizontal offset (mm)").pressSequentially("-25.4");
  await expect(page.getByLabel("Horizontal offset (mm)")).toHaveValue("-25.4");
  await page.getByLabel("Rotation adjustment (°)").fill("15");
  const adjusted = await exported(page, info, "adjusted-overlay.pdf");
  expect(adjusted.recipe.bounds.x).toBeLessThan(-72);
  await page
    .getByRole("button", { name: "1. Previous.pdf · Reference", exact: true })
    .click();
  await page.getByLabel("Overlay paper rotation").selectOption("90");
  await ready(page);
  await expect(
    page.getByRole("status", { name: "Overlay status" }),
  ).toContainText("alignments were reset");
  await page
    .getByRole("button", { name: "2. Revised.pdf", exact: true })
    .click();
  await expect(page.getByLabel("Horizontal offset (mm)")).toHaveValue("0");
  await expect(page.getByLabel("Rotation adjustment (°)")).toHaveValue("0");
  await page.getByRole("button", { name: "Add drawing", exact: true }).click();
  await ready(page);
  await page.getByLabel("Overlay layer name").fill("第三张 drawing");
  await page.getByLabel("Show drawing", { exact: true }).uncheck();
  const three = await exported(page, info, "three-layer-overlay.pdf");
  expect(three.groups.size()).toBe(3);
  expect(three.defaults.lookup(PDFName.of("OFF"), PDFArray).size()).toBe(1);
  await page
    .getByRole("button", { name: "Remove drawing", exact: true })
    .click();
  await ready(page);
  expect(
    (await exported(page, info, "removed-layer-overlay.pdf")).groups.size(),
  ).toBe(2);
});
test("cropped rotated UserUnit sheets and editable markup visibility survive overlay export without altering source data", async ({
  page,
}, info) => {
  const fixture = await cropFixture();
  fixture.project.hiddenLayers = ["Hidden"];
  fixture.project.markups.push({
    ...fixture.project.markups[0],
    id: "hidden-overlay-mark",
    layer: "Hidden",
    points: [
      { x: 300, y: 100 },
      { x: 400, y: 100 },
    ],
  });
  const buffer = Buffer.from(
    await saveProject(fixture.project, fixture.source),
  );
  await review(page, [
    { name: "cropped.ops", mimeType: "application/zip", buffer },
  ]);
  await ready(page);
  await page.getByLabel("Overlay rendering quality").selectOption("72");
  for (let i = 0; i < 4; i++) {
    await page.getByRole("button", { name: /^1\./ }).click();
    await page.getByLabel("Overlay layer sheet").selectOption(String(i));
    await ready(page);
    await page.getByRole("button", { name: /^2\./ }).click();
    await page.getByLabel("Overlay layer sheet").selectOption(String(i));
    await ready(page);
    const out = await exported(page, info, `transformed-overlay-${i}.pdf`);
    expect(out.pdf.getPages()[0].getSize()).toEqual(
      i % 2 ? { width: 480, height: 660 } : { width: 660, height: 480 },
    );
    expect(out.recipe.layers.every((l) => l.source.page === i + 1)).toBe(true);
    for (const layer of out.recipe.layers)
      expect(layer.sourceView).toEqual({
        viewBox: [60, 80, 500, 400],
        rotation: i * 90,
        userUnit: 1.5,
      });
  }
  await page.getByLabel("Include editable markups").uncheck();
  await ready(page);
  await page.getByLabel("Overlay layer opacity").fill("45");
  await ready(page);
  await exported(page, info, "markup-visibility-overlay.pdf");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  const path = info.outputPath("unchanged.ops");
  await (await pending).saveAs(path);
  const saved = await loadProject(
    Uint8Array.from(await fs.readFile(path)).buffer,
  );
  expect(saved.project).toEqual(fixture.project);
  expect(Buffer.from(saved.pdf)).toEqual(Buffer.from(fixture.source));
});
test("overlay rendering can close safely and native-save cancellation, failure and pending writes keep the review open", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    const original = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = function () {
      if (this.name !== "slow.pdf") return original.call(this);
      return new Promise<ArrayBuffer>((resolve, reject) => {
        Reflect.set(window, "releaseOverlayFile", () =>
          original.call(this).then(resolve, reject),
        );
      });
    };
    const state = {
      outcome: "cancel",
      calls: [] as string[],
      release: null as null | (() => void),
    };
    Reflect.set(window, "overlayTest", state);
    window.desktop = {
      openExternal: async () => false,
      openFiles: async () => [],
      onDocumentCommand: () => () => {},
      onEditCommand: () => () => {},
      editText: async () => {},
      writeTextClipboard: async () => {},
      writeMarkupClipboard: async () => {},
      readMarkupClipboard: async () => "",
      saveFile: async () => {
        const outcome = state.outcome;
        state.calls.push(outcome);
        if (outcome === "wait")
          await new Promise<void>((r) => {
            state.release = r;
          });
        if (outcome === "fail")
          throw new Error("Overlay destination unavailable");
        return outcome !== "cancel";
      },
    };
  });
  const inputs = await drawings();
  await review(page, [...inputs, { ...inputs[0], name: "slow.pdf" }]);
  await page.getByLabel("Close drawing overlays").click();
  await expect(page.getByTestId("review-surface-left")).toBeVisible();
  await page
    .getByRole("button", { name: "Overlay drawings", exact: true })
    .click();
  await ready(page);
  await page
    .getByRole("button", { name: "Export layered PDF", exact: true })
    .click();
  // PDF rasterization/serialization precedes the native save boundary and can
  // exceed an assertion's five-second default on a hosted runner.
  await page.waitForFunction(() =>
    Reflect.get(window, "overlayTest").calls.includes("cancel"),
  );
  await expect(
    page.getByRole("status", { name: "Overlay status" }),
  ).toContainText("Save canceled");
  await page.evaluate(() => {
    Reflect.get(window, "overlayTest").outcome = "fail";
  });
  await page
    .getByRole("button", { name: "Export layered PDF", exact: true })
    .click();
  await page.waitForFunction(() =>
    Reflect.get(window, "overlayTest").calls.includes("fail"),
  );
  await expect(page.getByRole("alert")).toContainText(
    "destination unavailable",
  );
  await expect(page.getByLabel("Close drawing overlays")).toBeEnabled();
  await page.evaluate(() => {
    Reflect.get(window, "overlayTest").outcome = "wait";
  });
  await page
    .getByRole("button", { name: "Export layered PDF", exact: true })
    .click();
  await expect(page.getByLabel("Close drawing overlays")).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("dialog", { name: "Drawing overlays", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(() =>
      window.dispatchEvent(new Event("beforeunload", { cancelable: true })),
    ),
  ).toBe(false);
  await page.waitForFunction(
    () => !!Reflect.get(window, "overlayTest").release,
  );
  await page.evaluate(() => Reflect.get(window, "overlayTest").release());
  await expect(
    page.getByRole("status", { name: "Overlay status" }),
  ).toContainText("Overlay PDF saved");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("review-surface-left")).toBeVisible();
  await page
    .getByRole("button", { name: "Overlay drawings", exact: true })
    .click();
  await ready(page);
  await page
    .getByLabel("Add overlay document")
    .selectOption({ label: "3. slow.pdf" });
  await page.getByRole("button", { name: "Add drawing", exact: true }).click();
  await page.waitForFunction(
    () => typeof Reflect.get(window, "releaseOverlayFile") === "function",
  );
  await page.getByLabel("Close drawing overlays").click();
  expect(
    await page.evaluate(() =>
      window.dispatchEvent(new Event("beforeunload", { cancelable: true })),
    ),
  ).toBe(false);
  await page.evaluate(() => Reflect.get(window, "releaseOverlayFile")());
  await page
    .getByLabel("Right document")
    .selectOption({ label: "3. slow.pdf" });
  await expect(page.getByTestId("review-surface-right")).toBeVisible();
  expect(errors).toEqual([]);
});
