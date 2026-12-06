import type { PageViewport } from "pdfjs-dist";
import { appearanceStyle } from "../model";
import { renderMarkupSVG, prepareMarkupAppearance } from "../appearance";
import type { ReviewDocument } from "../documents/session";
import { rasterSize, type Paper } from "./geometry";

export type OverlaySource = {
  id: string;
  document: ReviewDocument;
  page: number;
  rotation: number;
  markups: boolean;
};
export type SheetRaster = {
  paper: Paper;
  width: number;
  height: number;
  ink: Uint8ClampedArray;
  /** Original rendered RGB appearance, before overlay recoloring. */
  pixels: Uint8ClampedArray;
  dpi: number;
  sourceView: { viewBox: number[]; rotation: number; userUnit: number };
};
export const totalPixels = 16_000_000;
export function sourceKey(s: OverlaySource) {
  return `${s.id}:${s.page}:${s.rotation}:${s.markups}`;
}
function check(signal: AbortSignal) {
  signal.throwIfAborted();
}
async function drawMarkups(
  canvas: HTMLCanvasElement,
  source: OverlaySource,
  view: PageViewport,
  signal: AbortSignal,
) {
  const ctx = canvas.getContext("2d")!;
  const marks = source.document.project.markups.filter(
    (m) =>
      m.page === source.page &&
      !source.document.project.hiddenLayers.includes(m.layer),
  );
  await prepareMarkupAppearance(marks);
  for (const mark of marks) {
    check(signal);
    const svg = await renderMarkupSVG(
      mark,
      view,
      source.document.project.scales[source.page],
      undefined,
      source.document.project.imageAssets,
    );
    check(signal);
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      check(signal);
      ctx.globalCompositeOperation =
        appearanceStyle(mark).blendMode === "multiply"
          ? "multiply"
          : "source-over";
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}
export async function renderSheet(
  source: OverlaySource,
  dpi: number,
  budget: number,
  signal: AbortSignal,
): Promise<SheetRaster> {
  check(signal);
  const page = await source.document.doc.getPage(source.page + 1);
  check(signal);
  const rotation =
    (page.rotate +
      (source.document.project.rotations[source.page] ?? 0) +
      source.rotation) %
    360;
  const view = page.getViewport({ scale: 1, rotation }),
    paper = { width: view.width, height: view.height };
  const size = rasterSize(paper, dpi, budget),
    canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const task = page.render({
    canvas,
    viewport: view,
    transform: [
      size.width / paper.width,
      0,
      0,
      size.height / paper.height,
      0,
      0,
    ],
    background: "rgb(255,255,255)",
  });
  const abort = () => task.cancel();
  signal.addEventListener("abort", abort, { once: true });
  try {
    await task.promise;
    check(signal);
    if (source.markups) await drawMarkups(canvas, source, view, signal);
    const pixels = canvas
      .getContext("2d", { willReadFrequently: true })!
      .getImageData(0, 0, size.width, size.height).data;
    const ink = new Uint8ClampedArray(size.width * size.height);
    for (let start = 0; start < ink.length; start += 262144) {
      check(signal);
      const end = Math.min(ink.length, start + 262144);
      for (let i = start; i < end; i++) {
        const j = i * 4;
        ink[i] =
          ((255 -
            (pixels[j] * 0.2126 +
              pixels[j + 1] * 0.7152 +
              pixels[j + 2] * 0.0722)) *
            pixels[j + 3]) /
          255;
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    check(signal);
    return {
      paper,
      width: size.width,
      height: size.height,
      ink,
      pixels,
      dpi: Math.min(size.width / paper.width, size.height / paper.height) * 72,
      sourceView: {
        viewBox: [...view.viewBox],
        rotation: view.rotation,
        userUnit: page.userUnit,
      },
    };
  } finally {
    signal.removeEventListener("abort", abort);
    canvas.width = canvas.height = 1;
  }
}
export function tint(raster: SheetRaster, color: string) {
  if (!/^#[\da-f]{6}$/i.test(color))
    throw new Error("Choose a six-digit drawing color.");
  const canvas = document.createElement("canvas");
  canvas.width = raster.width;
  canvas.height = raster.height;
  const context = canvas.getContext("2d")!,
    data = context.createImageData(raster.width, raster.height);
  const rgb = [1, 3, 5].map((start) =>
    parseInt(color.slice(start, start + 2), 16),
  );
  for (let i = 0; i < raster.ink.length; i++) {
    const j = i * 4;
    data.data[j] = rgb[0];
    data.data[j + 1] = rgb[1];
    data.data[j + 2] = rgb[2];
    data.data[j + 3] = raster.ink[i];
  }
  context.putImageData(data, 0, 0);
  return canvas;
}
export async function canvasPNG(canvas: HTMLCanvasElement) {
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) =>
        b
          ? resolve(b)
          : reject(new Error("Could not encode the overlay layer.")),
      "image/png",
    ),
  );
  return new Uint8Array(await blob.arrayBuffer());
}
