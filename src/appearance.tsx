import { prepareImage, type ImageRendition } from "./image-markup/rendition";
import { imageFrame } from "./image-markup/geometry";
import type { ImageAssets } from "./image-markup/assets";
import { isTextMarkupKind } from "./text-markup";
import { renderToStaticMarkup } from "react-dom/server";
import type { PageViewport } from "pdfjs-dist";
import {
  appearanceStyle,
  cutoutMaterial,
  type Markup,
  type Point,
  type Scale,
} from "./model";
import { MarkupShape } from "./MarkupShape";
import { boxedTextFontSnapshot, loadBoxedTextFonts } from "./callout/fonts";
import { resolveBoxedText, textBoxPaperFrame } from "./callout/geometry";
import { layoutBoxedText } from "./callout/layout";
import {
  boxedTextLabel,
  boxedTextMarkup,
  isBoxedTextKind,
} from "./callout/markup";
export type ViewBounds = {
  x: number;
  y: number;
  width: number;
  height: number;
};
export async function prepareMarkupAppearance(marks: readonly Markup[]) {
  if (marks.some((mark) => isBoxedTextKind(mark.kind)))
    await loadBoxedTextFonts();
}
function pointOnPaper(view: PageViewport, point: Point) {
  const [x, y] = view.convertToViewportPoint(point.x, point.y);
  return { x, y };
}

function validateBoxedAppearance(
  mark: Markup,
  view: PageViewport,
  purpose: "output" | "painted-bounds",
) {
  if (!isBoxedTextKind(mark.kind)) return;
  const kindLabel = boxedTextLabel[mark.kind];
  const label = (
    mark.subject?.trim() ||
    mark.text
      .split(/\r\n|\r|\n/u)
      .find((line) => line.trim())
      ?.trim() ||
    mark.id
  ).slice(0, 64);
  const name = `${kindLabel} “${label}” on working PDF page ${mark.page + 1}`;
  const fonts = boxedTextFontSnapshot();
  if (fonts.state === "error")
    throw new Error(`${name} needs attention. ${fonts.message}`);
  if (fonts.state !== "ready")
    throw new Error(
      `${name} needs attention. Wait for the text fonts to load.`,
    );
  const geometry = resolveBoxedText(mark.kind, mark.points);
  if (!geometry.ok)
    throw new Error(`${name} needs attention. ${geometry.message}`);
  const entry = boxedTextMarkup(mark);
  if (!entry) throw new Error(`${name} is missing its text properties.`);
  if (purpose === "painted-bounds") return;
  const { width, height } = textBoxPaperFrame(geometry.box, (point) =>
    pointOnPaper(view, point),
  );
  const { issue } = layoutBoxedText(
    fonts.fonts,
    mark.text,
    entry.style,
    width,
    height,
  );
  if (issue) throw new Error(`${name} needs attention. ${issue.message}`);
}

function markupSVG(
  markup: Markup,
  view: PageViewport,
  scale?: Scale,
  bounds: ViewBounds = { x: 0, y: 0, width: view.width, height: view.height },
  imagePixels?: ImageRendition,
) {
  return renderToStaticMarkup(
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={bounds.width}
      height={bounds.height}
      viewBox={`${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`}
    >
      <MarkupShape
        markup={markup}
        projectPoint={(point) => pointOnPaper(view, point)}
        scale={scale}
        imagePixels={imagePixels}
      />
    </svg>,
  );
}
export async function renderMarkupSVG(
  markup: Markup,
  view: PageViewport,
  scale?: Scale,
  bounds?: ViewBounds,
  assets?: ImageAssets,
) {
  if (markup.kind !== "image") {
    validateBoxedAppearance(markup, view, "output");
    return markupSVG(markup, view, scale, bounds);
  }
  try {
    const id = markup.imageAssetId;
    if (!id || !assets?.[id]) throw new Error("Original image is missing.");
    const pixels = await prepareImage(id, assets[id]);
    return markupSVG(markup, view, scale, bounds, pixels);
  } catch (error) {
    throw new Error(
      `Image “${markup.subject || markup.id}” on working PDF page ${markup.page + 1} could not be rendered. ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
export function appearanceBounds(
  markup: Markup,
  view: PageViewport,
  scale?: Scale,
  purpose: "output" | "painted-bounds" = "output",
): ViewBounds {
  if (markup.kind === "image") {
    const frame = imageFrame(markup.points);
    if (!frame.ok) throw new Error(frame.message);
    const points = frame.corners.map((p) =>
      view.convertToViewportPoint(p.x, p.y),
    );
    const xs = points.map((p) => p[0]),
      ys = points.map((p) => p[1]);
    const x = Math.min(...xs),
      y = Math.min(...ys);
    return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
  }
  validateBoxedAppearance(markup, view, purpose);
  const host = document.createElement("div");
  host.style.cssText =
    "position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none";
  // The SVG is generated from React-escaped text and fixed element names, never caller HTML.
  host.innerHTML = markupSVG(markup, view, scale);
  document.body.append(host);
  try {
    const svg = host.firstElementChild as SVGSVGElement;
    const rendered = svg.getBBox();
    const material = cutoutMaterial(markup);
    // A wholly removed measurement can still be reopened as a bound Stamp.
    // Anchor its transparent appearance to its source instead of page origin.
    const invisibleCutout =
      material?.ok &&
      !material.remaining.length &&
      !rendered.width &&
      !rendered.height;
    const vertices =
      isTextMarkupKind(markup.kind) || invisibleCutout
        ? markup.points.map((p) => view.convertToViewportPoint(p.x, p.y))
        : [];
    const xs = vertices.map((p) => p[0]),
      ys = vertices.map((p) => p[1]);
    const left = Math.min(invisibleCutout ? Infinity : rendered.x, ...xs),
      top = Math.min(invisibleCutout ? Infinity : rendered.y, ...ys);
    const right = Math.max(
        invisibleCutout ? -Infinity : rendered.x + rendered.width,
        ...xs,
      ),
      bottom = Math.max(
        invisibleCutout ? -Infinity : rendered.y + rendered.height,
        ...ys,
      );
    const box = { x: left, y: top, width: right - left, height: bottom - top };
    const padding = Math.max(3, markup.width * 2);
    return {
      x: box.x - padding,
      y: box.y - padding,
      width: Math.max(1, box.width + 2 * padding),
      height: Math.max(1, box.height + 2 * padding),
    };
  } finally {
    host.remove();
  }
}
/** Paint in physical paper coordinates on a canvas already transformed by its caller. */
export async function paintPaperMarkups(
  context: CanvasRenderingContext2D,
  markups: readonly Markup[],
  view: PageViewport,
  {
    scale,
    assets,
    region,
    signal,
  }: {
    scale?: Scale;
    assets?: ImageAssets;
    region?: ViewBounds;
    signal?: AbortSignal;
  },
) {
  const clip = region ?? { x: 0, y: 0, width: view.width, height: view.height };
  for (const markup of markups) {
    signal?.throwIfAborted();
    const bounds = appearanceBounds(
      markup,
      view,
      scale,
      region ? "painted-bounds" : "output",
    );
    if (!Object.values(bounds).every(Number.isFinite))
      throw new Error(
        `The appearance bounds for “${markup.subject || markup.kind}” on working PDF page ${markup.page + 1} are unavailable.`,
      );
    const x = Math.max(clip.x, bounds.x);
    const y = Math.max(clip.y, bounds.y);
    const width = Math.min(clip.x + clip.width, bounds.x + bounds.width) - x;
    const height = Math.min(clip.y + clip.height, bounds.y + bounds.height) - y;
    if (width <= 0 || height <= 0) continue;
    const svg = await renderMarkupSVG(
      markup,
      view,
      scale,
      { x, y, width, height },
      assets,
    );
    signal?.throwIfAborted();
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      signal?.throwIfAborted();
      context.save();
      try {
        context.globalCompositeOperation =
          appearanceStyle(markup).blendMode === "multiply"
            ? "multiply"
            : "source-over";
        context.drawImage(image, x, y, width, height);
      } finally {
        context.restore();
      }
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

export async function svgPNG(
  svg: string,
  width: number,
  height: number,
  pixelBudget = 16_000_000,
) {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement("canvas");
    const factor = Math.min(2, Math.sqrt(pixelBudget / (width * height)));
    canvas.width = Math.max(1, Math.floor(width * factor));
    canvas.height = Math.max(1, Math.floor(height * factor));
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) =>
          b
            ? resolve(b)
            : reject(new Error("Could not render markup appearance.")),
        "image/png",
      ),
    );
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}
