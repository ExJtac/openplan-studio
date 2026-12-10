import { expect, test } from "vitest";
import { PNG } from "pngjs";
import { PDFDocument, PDFDict, PDFName, PDFRawStream, PDFRef } from "pdf-lib";
import {
  admitImageBytes,
  collectImageAssets,
  imageAssetsSchema,
  originalImageBytes,
  verifyImageAssets,
  maxImageBytes,
} from "./assets";
import {
  coverImageCrop,
  fullImageCrop,
  imageCropSchema,
  imageFrame,
  placeImageFrame,
  rebaseImageCrop,
  resizeImageFrame,
} from "./geometry";
import { emptyProject, projectSchema, type Markup } from "../model";
import { copyMarkups, pasteMarkups, type Frame } from "../markup-editing";
import { loadProject, saveProject } from "../project";
import {
  emptyToolLibrary,
  libraryWithSets,
  parseToolLibrary,
  saveTool,
  writeToolLibrary,
} from "../tool-library";
import { linkPDFImageAsset, readPDFImageAsset } from "./pdf-assets";

const frame: Frame = {
  width: 200,
  height: 140,
  transform: [1, 0, 0, -1, 0, 140],
};
const common = (id: string): Markup => ({
  id,
  kind: "image",
  imageAssetId: id,
  points: [
    { x: 10, y: 130 },
    { x: 50, y: 130 },
    { x: 10, y: 105 },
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
});
function sample() {
  const image = new PNG({ width: 16, height: 10 });
  image.data.fill(160);
  return Uint8Array.from(PNG.sync.write(image));
}

test("admits immutable original bytes and rejects forged identities, oversized headers and animated PNGs", async () => {
  const input = sample();
  const expected = input.slice();
  const pending = admitImageBytes(input);
  input.fill(0);
  const { asset, id } = await pending;
  expect(originalImageBytes(asset)).toEqual(expected);
  expect(await admitImageBytes(expected, id)).toEqual({ asset, id });
  const forged = imageAssetsSchema.parse({ ["0".repeat(64)]: asset });
  await expect(verifyImageAssets(forged)).rejects.toThrow(/SHA-256/);
  const falseSize = imageAssetsSchema.parse({ [id]: { ...asset, width: 3 } });
  await expect(verifyImageAssets(falseSize)).rejects.toThrow(/dimensions/);

  const tooWide = expected.slice();
  new DataView(tooWide.buffer).setUint32(16, 8193);
  await expect(admitImageBytes(tooWide)).rejects.toThrow(/8,192/);
  await expect(
    admitImageBytes(new Uint8Array(maxImageBytes + 1)),
  ).rejects.toThrow(/8 MiB/);
  const apng = Buffer.concat([
    expected.subarray(0, 33),
    Buffer.from([0, 0, 0, 0, 97, 99, 84, 76, 0, 0, 0, 0]),
    expected.subarray(33),
  ]);
  await expect(admitImageBytes(apng)).rejects.toThrow(/Animated PNG/);
});

test("preserves one exact asset across project, clipboard and drawing tools, and rejects older envelopes", async () => {
  const source = sample();
  const { id, asset } = await admitImageBytes(source);
  const mark = common(id);
  const base = emptyProject("detail.pdf");
  const project = {
    ...base,
    markups: [mark, { ...mark, id: "second" }],
    imageAssets: { [id]: asset },
  };
  expect(projectSchema.parse({ ...base, version: 21 }).version).toBe(25);
  expect(projectSchema.safeParse({ ...project, version: 21 }).success).toBe(
    false,
  );
  expect(projectSchema.safeParse({ ...project, imageAssets: {} }).success).toBe(
    false,
  );
  expect(collectImageAssets([], project.imageAssets)).toBeUndefined();

  const pdf = await PDFDocument.create();
  pdf.addPage([200, 140]);
  const original = await pdf.save();
  const snapshot = await loadProject(
    Uint8Array.from(await saveProject(project, original)).buffer,
  );
  expect(snapshot.pdf).toEqual(original);
  expect(Object.keys(snapshot.project.imageAssets!)).toEqual([id]);
  expect(originalImageBytes(snapshot.project.imageAssets![id])).toEqual(source);

  const content = copyMarkups(
    snapshot.project,
    snapshot.project.markups,
    frame,
  );
  const clipboard = JSON.parse(content);
  expect(clipboard.version).toBe(17);
  expect(Object.keys(clipboard.imageAssets)).toEqual([id]);
  const pasted = pasteMarkups(
    content,
    { width: 200, height: 140, transform: [0, 2, 2, 0, -20, 4] },
    2,
  );
  await verifyImageAssets(pasted.imageAssets);
  expect(pasted.markups.map((m) => [m.page, m.imageAssetId])).toEqual([
    [2, id],
    [2, id],
  ]);
  expect(() =>
    pasteMarkups(JSON.stringify({ ...clipboard, version: 13 }), frame, 0),
  ).toThrow(/invalid/);

  const library = emptyToolLibrary();
  const tool = saveTool("Image detail", project, project.markups, frame);
  const next = libraryWithSets(
    library,
    [{ ...library.sets[0], tools: [tool] }],
    project.imageAssets,
  );
  expect(next.version).toBe(16);
  expect(tool.mode).toBe("drawing");
  expect(parseToolLibrary(JSON.stringify(next)).imageAssets).toEqual(
    project.imageAssets,
  );
  expect(() =>
    parseToolLibrary(JSON.stringify({ ...next, version: 12 })),
  ).toThrow(/supported/);
  expect(libraryWithSets(next, library.sets).imageAssets).toBeUndefined();
  expect(() =>
    writeToolLibrary(
      {
        setItem: () => {
          throw new DOMException("", "QuotaExceededError");
        },
      },
      next,
    ),
  ).toThrow(/tool library is full/);
});

test("image crops require the newest envelopes and survive project, clipboard and tool transfers with opacity", async () => {
  const { id, asset } = await admitImageBytes(sample());
  const crop = { left: 0.25, top: 0.1, right: 0.75, bottom: 0.9 };
  const mark: Markup = { ...common(id), imageCrop: crop, opacity: 0.5 };
  const base = emptyProject("detail.pdf");
  const project = { ...base, markups: [mark], imageAssets: { [id]: asset } };
  expect(projectSchema.parse(project).markups[0].imageCrop).toEqual(crop);
  expect(projectSchema.safeParse({ ...project, version: 22 }).success).toBe(
    false,
  );
  const migrated = projectSchema.parse({
    ...project,
    version: 22,
    markups: [{ ...common(id), opacity: 0.5 }],
  });
  expect(migrated.version).toBe(25);
  expect(migrated.markups[0].opacity).toBe(0.5);
  expect(migrated.markups[0].imageCrop).toBeUndefined();
  for (const invalid of [
    { ...crop, left: 0.75, right: 0.25 },
    { ...crop, bottom: 1.01 },
    { ...crop, top: -0.01 },
    { ...crop, extra: 0 },
  ])
    expect(imageCropSchema.safeParse(invalid).success).toBe(false);

  const pdf = await PDFDocument.create();
  pdf.addPage([200, 140]);
  const snapshot = await loadProject(
    Uint8Array.from(await saveProject(project, await pdf.save())).buffer,
  );
  expect(snapshot.project.markups[0].imageCrop).toEqual(crop);
  expect(snapshot.project.markups[0].opacity).toBe(0.5);

  const content = copyMarkups(project, project.markups, frame);
  const clipboard = JSON.parse(content);
  expect(clipboard.version).toBe(17);
  const [pasted] = pasteMarkups(content, frame, 1).markups;
  expect(pasted.imageCrop).toEqual(crop);
  expect(pasted.opacity).toBe(0.5);
  expect(() =>
    pasteMarkups(JSON.stringify({ ...clipboard, version: 14 }), frame, 0),
  ).toThrow(/invalid/);
  // Opacity is the older shared markup field and needs no newer envelope.
  const plain = copyMarkups(project, [{ ...common(id), opacity: 0.5 }], frame);
  const [older] = pasteMarkups(
    JSON.stringify({ ...JSON.parse(plain), version: 14 }),
    frame,
    0,
  ).markups;
  expect(older.opacity).toBe(0.5);
  expect(older.imageCrop).toBeUndefined();

  const library = emptyToolLibrary();
  const tool = saveTool("Cropped detail", project, project.markups, frame);
  const next = libraryWithSets(
    library,
    [{ ...library.sets[0], tools: [tool] }],
    project.imageAssets,
  );
  const [stored] = parseToolLibrary(JSON.stringify(next)).sets[0].tools[0]
    .markups;
  expect(stored.imageCrop).toEqual(crop);
  expect(stored.opacity).toBe(0.5);
  expect(() =>
    parseToolLibrary(JSON.stringify({ ...next, version: 13 })),
  ).toThrow();
});

test("rebasing a crop keeps the visible source fixed on paper and cover crops match the frame", () => {
  const full = imageFrame(common("a").points);
  if (!full.ok) throw new Error(full.message);
  const crop = { left: 0.25, top: 0.1, right: 0.75, bottom: 0.9 };
  expect(rebaseImageCrop(full, fullImageCrop, fullImageCrop)).toBe(
    full.controls,
  );
  const cropped = rebaseImageCrop(full, fullImageCrop, crop);
  const expected = [
    { x: 20, y: 127.5 },
    { x: 40, y: 127.5 },
    { x: 20, y: 107.5 },
  ];
  cropped.forEach((point, i) => {
    expect(point.x).toBeCloseTo(expected[i].x, 9);
    expect(point.y).toBeCloseTo(expected[i].y, 9);
  });
  const smaller = imageFrame(cropped);
  if (!smaller.ok) throw new Error(smaller.message);
  rebaseImageCrop(smaller, crop, fullImageCrop).forEach((point, i) => {
    expect(point.x).toBeCloseTo(full.controls[i].x, 9);
    expect(point.y).toBeCloseTo(full.controls[i].y, 9);
  });

  expect(coverImageCrop(full, 16, 10)).toEqual(fullImageCrop);
  expect(coverImageCrop(full, 32, 10)).toEqual({
    left: 0.25,
    right: 0.75,
    top: 0,
    bottom: 1,
  });
  const tall = coverImageCrop(full, 16, 20);
  expect([tall.left, tall.right]).toEqual([0, 1]);
  expect(tall.top).toBeCloseTo(0.25, 9);
  expect(tall.bottom).toBeCloseTo(0.75, 9);
});

test("owns ordered physical frame extrema and preserves the aspect ratio during resize", () => {
  const viewport = {
    convertToViewportPoint: (x: number, y: number) => [2 * y - 60, 2 * x - 40],
    convertToPdfPoint: (x: number, y: number) => [(y + 40) / 2, (x + 60) / 2],
  };
  const points = placeImageFrame(
    { x: 40, y: 100 },
    { x: 90, y: 35 },
    2,
    viewport,
  );
  expect(points).toEqual([
    { x: 40, y: 35 },
    { x: 40, y: 100 },
    { x: 72.5, y: 35 },
  ]);
  const result = imageFrame(points);
  if (!result.ok) throw new Error(result.message);
  expect(result.corners[2]).toEqual({ x: 72.5, y: 100 });
  const next = resizeImageFrame(result, { x: 105, y: 165 });
  expect(next[0]).toEqual(points[0]);
  expect(next[1].y).toBeCloseTo(165);
  expect(next[2].x).toBeCloseTo(105);
});

test("PDF dictionaries share one raw original reference and reject a changed stream", async () => {
  const source = sample();
  const { id, asset } = await admitImageBytes(source);
  const pdf = await PDFDocument.create();
  const first = pdf.context.obj({});
  const second = pdf.context.obj({});
  linkPDFImageAsset(first, pdf.context, id, asset);
  linkPDFImageAsset(second, pdf.context, id, asset);
  const key = PDFName.of("OpenPlanImageAsset");
  const ref = first.get(key) as PDFRef;
  expect(second.get(key)).toEqual(ref);
  expect((pdf.context.lookup(ref) as PDFRawStream).getContents()).toEqual(
    source,
  );
  expect(await readPDFImageAsset(first as PDFDict, pdf.context, id)).toEqual(
    asset,
  );
  pdf.context.assign(
    ref,
    pdf.context.stream(new Uint8Array([1, 2, 3]), {
      Type: "OpenPlanImageAsset",
    }),
  );
  await expect(
    readPDFImageAsset(second as PDFDict, pdf.context, id),
  ).rejects.toThrow(/valid static PNG or JPEG/);
});
