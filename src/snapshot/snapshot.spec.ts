import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import { PDFDocument, PDFName, PDFNumber, degrees } from "pdf-lib";
import { PNG } from "pngjs";
import { inspectAnnotations, setAnnotationMetadata } from "../annotation-data";
import { emptyProject, ratioScale, type Markup } from "../model";
import { imageFrame } from "../image-markup/geometry";
import { loadProject, saveProject } from "../project";
import {
  annotationOnlyPDF,
  copyOnlyPDF,
} from "../../tests/fixtures/text-permissions";
import {
  captureCorners,
  dragSnapshotRegion,
  snapshotFixturePDF,
  snapshotPDFPoint as pt,
  workingCrop,
} from "./snapshot-check.mjs";

const undo = process.platform === "darwin" ? "Meta+z" : "Control+z";
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const mark = (
  id: string,
  kind: Markup["kind"],
  points: Markup["points"],
  update: Partial<Markup> = {},
): Markup => ({
  id,
  kind,
  points,
  page: 0,
  color: "#d32a37",
  width: 1,
  text: "",
  author: "Reviewer",
  status: "Open",
  layer: "General",
  created: "",
  depthMeters: 0,
  ...update,
});

async function open(
  page: Page,
  filename: string,
  bytes: Uint8Array,
  title = filename,
) {
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: filename,
    mimeType: filename.endsWith(".ops") ? "application/zip" : "application/pdf",
    buffer: Buffer.from(bytes),
  });
  await expect(
    page.getByRole("tab", { name: title, exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByText("Document opened locally", { exact: true }),
  ).toBeVisible();
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
}
async function save(page: Page, path: string) {
  const pending = page.waitForEvent("download");
  await button(page, "Save project").click();
  await (await pending).saveAs(path);
  return loadProject(Uint8Array.from(await fs.readFile(path)).buffer);
}
async function copy(page: Page) {
  await button(page, "Copy snapshot").click();
  await expect(page.locator(".busy-shield")).toHaveCount(0);
  await expect(
    page.getByText("Snapshot copied. Paste it in OpenPlan Studio.", {
      exact: true,
    }),
  ).toBeVisible();
  return await page.evaluate(() => navigator.clipboard.readText());
}
type SnapshotPayload = {
  markups: [Markup];
  imageAssets: Record<string, { base64: string }>;
};
function payload(text: string): {
  id: string;
  data: Buffer;
  image: PNG;
  paper: Markup;
} {
  const value = JSON.parse(text) as SnapshotPayload;
  const [paper] = value.markups;
  expect(paper.kind).toBe("image");
  const id = paper.imageAssetId!;
  expect(Object.keys(value.imageAssets)).toEqual([id]);
  const data = Buffer.from(value.imageAssets[id].base64, "base64");
  return { id, data, image: PNG.sync.read(data), paper };
}
function pixel(image: PNG, x: number, y: number) {
  const [from, to] = captureCorners;
  const i =
    (Math.round(((y - from[1]) * image.height) / (to[1] - from[1])) *
      image.width +
      Math.round(((x - from[0]) * image.width) / (to[0] - from[0]))) *
    4;
  return [...image.data.subarray(i, i + 3)];
}
function near(actual: number[], expected: number[], tolerance = 8) {
  expect(actual).toHaveLength(3);
  for (let i = 0; i < 3; i++)
    expect(Math.abs(actual[i] - expected[i])).toBeLessThanOrEqual(tolerance);
}
function paperSize(mark: Markup) {
  const box = imageFrame(mark.points);
  if (!box.ok) throw new Error(box.message);
  const [a, b, c] = box.controls;
  return [Math.hypot(b.x - a.x, b.y - a.y), Math.hypot(c.x - a.x, c.y - a.y)];
}

async function workingSnapshot() {
  const pdf = await PDFDocument.load(await snapshotFixturePDF());
  const first = pdf.getPage(0);
  const a = pt(98, 94),
    b = pt(109, 112);
  const appearance = pdf.context.register(
    pdf.context.flateStream("q 0.9 0.12 0.16 rg 0 0 9 5.5 re f Q", {
      Type: "XObject",
      Subtype: "Form",
      BBox: [0, 0, 9, 5.5],
      Resources: {},
    }),
  );
  const stamp = pdf.context.obj({
    Type: "Annot",
    Subtype: "Stamp",
    Name: "Approved",
    F: 4,
    Rect: [b.x, b.y, a.x, a.y],
    AP: { N: appearance },
  });
  const original = mark("bound", "rectangle", [a, b], {
    fillColor: "#e8222e",
    fillOpacity: 1,
  });
  await setAnnotationMetadata(stamp, pdf.context, original);
  first.node.addAnnot(pdf.context.register(stamp));
  const source = await pdf.save();
  const { project } = await inspectAnnotations(source, "Snapshot working.pdf");
  expect(project.annotationSources).toHaveLength(1);
  project.crops = { 0: workingCrop };
  project.rotations = { 0: 180 };
  project.hiddenLayers = ["Hidden", "Overflow"];
  project.scales[0] = ratioScale(48, "ft");
  const captionCenter = pt(220, 129),
    captionAnchor = pt(157, 129);
  project.markups = [
    { ...original, points: [pt(113, 92), pt(137, 112)] },
    mark(
      "multiply",
      "text-highlight",
      [pt(73, 67), pt(104, 67), pt(73, 82), pt(104, 82)],
      { color: "#f0d020", fillOpacity: 1 },
    ),
    mark("hidden", "rectangle", [pt(146, 94), pt(166, 112)], {
      layer: "Hidden",
      fillColor: "#ff8610",
    }),
    mark("moved-caption", "length", [pt(203, 129), pt(237, 129)], {
      color: "#9a24a4",
      captionPlacements: {
        total: {
          offset: {
            x: captionAnchor.x - captionCenter.x,
            y: captionAnchor.y - captionCenter.y,
          },
          rotation: -90,
          alignment: "middle",
        },
      },
    }),
    mark("off-region", "text-box", [pt(253, 56), pt(340, 56), pt(253, 85)], {
      subject: "Remote unsupported note",
      text: "📐",
      textBox: { fontSize: 12, alignment: "left" },
    }),
    mark("overflow", "text-box", [pt(5, 85), pt(27, 85), pt(5, 112)], {
      subject: "Intersecting overflow",
      layer: "Overflow",
      text: "OVERFLOW",
      textBox: { fontSize: 13, alignment: "left" },
    }),
  ];
  return { source, project };
}

test("captures exact cropped paper and paints only eligible markups at two resolutions", async ({
  page,
}, info) => {
  test.setTimeout(55_000);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 1440, height: 1080 });
  await page.goto("/");
  const { source, project } = await workingSnapshot();
  await open(
    page,
    "working.ops",
    await saveProject(project, source),
    project.name,
  );
  const stage = page.getByLabel("Snapshot placement");
  const toggle = page.getByRole("checkbox", {
    name: "Include visible OpenPlan markups",
  });
  const dpi = page.getByLabel("Snapshot resolution");
  await button(page, "Snapshot").click();
  await expect(toggle).not.toBeChecked();
  await dragSnapshotRegion(page);
  await expect(page.getByLabel("Snapshot size")).toContainText("302 × 177 px");
  const originalText = await copy(page);
  const plain = payload(originalText);
  expect([plain.image.width, plain.image.height]).toEqual([302, 177]);
  near(pixel(plain.image, 58, 75), [20, 61, 204]);
  near(pixel(plain.image, 76, 103), [33, 184, 61]);
  near(pixel(plain.image, 103, 100), [255, 255, 255]);
  near(pixel(plain.image, 124, 100), [255, 255, 255]);
  await expect(button(page, "Undo")).toBeDisabled();

  await button(page, "Zoom in").click();
  await expect(page.locator(".view-controls")).toContainText("100%");
  await dragSnapshotRegion(page);
  await dpi.selectOption("300");
  await toggle.check();
  await expect(page.getByLabel("Snapshot size")).toContainText(
    "144.50 × 84.50 pt",
  );
  await expect(page.getByLabel("Snapshot size")).toContainText("603 × 353 px");
  const withText = await copy(page);
  const withMarks = payload(withText);
  expect([withMarks.image.width, withMarks.image.height]).toEqual([603, 353]);
  for (const [x, y, color] of [
    [58, 75, [20, 61, 204]],
    [76, 103, [33, 184, 61]],
    [103, 100, [255, 255, 255]],
    [124, 100, [232, 34, 46]],
    [156, 101, [255, 255, 255]],
    [86, 74, [19, 50, 26]],
  ] as const)
    near(pixel(withMarks.image, x, y), [...color]);
  let captionInk = 0;
  for (let y = 116; y < 133; y++)
    for (let x = 128; x < 180; x++) {
      const [r, g, b] = pixel(withMarks.image, x, y);
      if (r - g > 20 && b - g > 20) captionInk++;
    }
  expect(captionInk).toBeGreaterThan(12);
  for (const image of [plain, withMarks]) {
    const [w, h] = paperSize(image.paper);
    expect(w).toBeCloseTo(144.5, 3);
    expect(h).toBeCloseTo(84.5, 3);
  }
  await fs.writeFile(
    info.outputPath("snapshot-with-markups.png"),
    withMarks.data,
  );

  await button(page, "Place snapshot").click();
  await expect(stage).toHaveText("Click to center the snapshot on the sheet");
  await page
    .getByTestId("drawing-surface")
    .click({ position: { x: 205, y: 180 } });
  await expect(
    page.getByTestId("drawing-surface").locator("[data-image-frame] image"),
  ).toHaveCount(1);
  const placed = await save(page, info.outputPath("snapshot-working.ops"));
  expect(placed.pdf).toEqual(source);
  const captured = placed.project.markups.find((m) => m.kind === "image")!;
  expect(captured.imageAssetId).toBe(withMarks.id);
  expect(captured.calibration).toBeUndefined();
  expect(Object.keys(placed.project.imageAssets!)).toEqual([withMarks.id]);
  expect(placed.project.imageAssets![withMarks.id].base64).toBe(
    withMarks.data.toString("base64"),
  );
  await page.keyboard.press(undo);
  await expect(
    page.getByTestId("drawing-surface").locator("[data-image-frame]"),
  ).toHaveCount(0);
  const undone = await save(page, info.outputPath("snapshot-undone.ops"));
  expect(undone.project.imageAssets).toBeUndefined();

  const destination = await PDFDocument.create();
  const sheet = destination.addPage([412, 302]);
  sheet.setCropBox(30, 20, 350, 240);
  sheet.setRotation(degrees(180));
  sheet.node.set(PDFName.of("UserUnit"), PDFNumber.of(1.5));
  await open(page, "Snapshot destination.pdf", await destination.save());
  await button(page, "Paste").click();
  await expect(
    page.getByTestId("drawing-surface").locator("[data-image-frame] image"),
  ).toHaveCount(1);
  const transfer = await save(page, info.outputPath("snapshot-transfer.ops"));
  const [w, h] = paperSize(transfer.project.markups[0]);
  expect(w * 1.5).toBeCloseTo(144.5, 3);
  expect(h * 1.5).toBeCloseTo(84.5, 3);
  expect(Object.keys(transfer.project.imageAssets!)).toEqual([withMarks.id]);
});

test("a visible overflow crossing the rectangle requires repair while an outside invalid note was ignored", async ({
  page,
}) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  const { source, project } = await workingSnapshot();
  project.hiddenLayers = ["Hidden"];
  await open(
    page,
    "overflow.ops",
    await saveProject(project, source),
    project.name,
  );
  await page.evaluate(() =>
    navigator.clipboard.writeText("unchanged snapshot clipboard"),
  );
  await button(page, "Snapshot").click();
  await dragSnapshotRegion(page);
  await page
    .getByRole("checkbox", { name: "Include visible OpenPlan markups" })
    .check();
  await button(page, "Copy snapshot").click();
  await expect(page.getByRole("alert")).toContainText("Intersecting overflow");
  await expect(page.getByRole("alert")).toContainText(
    "turn off Include visible OpenPlan markups",
  );
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    "unchanged snapshot clipboard",
  );
  await expect(button(page, "Undo")).toBeDisabled();
});

test("honors PDF COPY permissions, cancels a pending capture, and keeps a rotated fractional paper edge", async ({
  page,
}) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 1440, height: 1080 });
  await page.goto("/");
  await open(page, "Restricted snapshot.pdf", annotationOnlyPDF);
  await button(page, "Snapshot").click();
  await dragSnapshotRegion(page);
  await button(page, "Copy snapshot").click();
  await expect(page.getByRole("alert")).toContainText(
    "does not allow copying content for snapshots",
  );
  await expect(button(page, "Undo")).toBeDisabled();

  await open(page, "Copy allowed snapshot.pdf", copyOnlyPDF);
  await button(page, "Snapshot").click();
  const surface = page.getByTestId("drawing-surface");
  const bounds = (await surface.boundingBox())!;
  await page.mouse.move(bounds.x + 80, bounds.y + 80);
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(bounds.x + 120, bounds.y + 99);
  await page.mouse.up({ button: "middle" });
  await expect(page.getByLabel("Snapshot placement")).toHaveText(
    "Drag a rectangle on the sheet",
  );
  await surface.click({ position: { x: 80, y: 80 } });
  await page.keyboard.down("Space");
  try {
    await page.mouse.move(bounds.x + 90, bounds.y + 85);
    await page.mouse.down();
    await expect(page.locator(".viewport.panning")).toBeVisible();
    await page.mouse.move(bounds.x + 112, bounds.y + 100);
    await page.mouse.up();
  } finally {
    await page.keyboard.up("Space");
  }
  await expect(page.getByLabel("Snapshot placement")).toHaveText(
    "Drag a rectangle on the sheet",
  );
  await expect(button(page, "Copy snapshot")).toBeDisabled();
  await dragSnapshotRegion(page);
  await page.getByLabel("Snapshot resolution").selectOption("72");
  expect(payload(await copy(page)).image.width).toBe(145);

  const source = await snapshotFixturePDF();
  const edgeProject = {
    ...emptyProject("Snapshot edge.pdf"),
    crops: { 0: workingCrop },
    rotations: { 0: 180 as const },
  };
  await open(
    page,
    "edge.ops",
    await saveProject(edgeProject, source),
    edgeProject.name,
  );
  await button(page, "Snapshot").click();
  await dragSnapshotRegion(page, [2.715, 52], [400, 112]);
  await expect(page.getByLabel("Snapshot size")).toContainText(
    "377.53 × 60.00 pt",
  );
  await page.evaluate(async () => {
    await navigator.clipboard.writeText("capture not written");
    const original = HTMLCanvasElement.prototype.toBlob;
    (
      window as unknown as { restoreSnapshotEncoder: () => void }
    ).restoreSnapshotEncoder = () => {
      HTMLCanvasElement.prototype.toBlob = original;
    };
    HTMLCanvasElement.prototype.toBlob = function (done, ...options) {
      return original.call(
        this,
        (blob) => {
          const scope = window as unknown as { releaseSnapshot?: () => void };
          scope.releaseSnapshot = () => done(blob);
        },
        ...options,
      );
    };
  });
  await button(page, "Copy snapshot").click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          typeof (window as unknown as { releaseSnapshot?: () => void })
            .releaseSnapshot,
      ),
    )
    .toBe("function");
  await expect(button(page, "Cancel snapshot")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await page.evaluate(() => {
    const scope = window as unknown as {
      releaseSnapshot: () => void;
      restoreSnapshotEncoder: () => void;
    };
    scope.restoreSnapshotEncoder();
    scope.releaseSnapshot();
  });
  await expect(page.locator(".busy-shield")).toHaveCount(0);
  await expect(
    page.getByTestId("drawing-surface").getByLabel("Draw snapshot rectangle"),
  ).toHaveCount(0);
  await expect(page.locator("tbody tr")).toHaveCount(0);
  await expect(button(page, "Undo")).toBeDisabled();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    "capture not written",
  );
  await button(page, "Snapshot").click();
  await dragSnapshotRegion(page, [2.715, 52], [400, 112]);
  await page.getByLabel("Snapshot resolution").selectOption("72");
  expect(payload(await copy(page)).image.width).toBe(378);
  await button(page, "Rotate page").click();
  await expect(page.getByLabel("Snapshot placement")).toHaveText(
    "Drag a rectangle on the sheet",
  );
  await expect(button(page, "Place snapshot")).toBeDisabled();
});
