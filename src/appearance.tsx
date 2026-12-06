import { prepareImage, type ImageRendition } from "./image-markup/rendition";
import { imageFrame } from "./image-markup/geometry";
import type { ImageAssets } from "./image-markup/assets";
import { isTextMarkupKind } from "./text-markup";
import { renderToStaticMarkup } from "react-dom/server";
import type { PageViewport } from "pdfjs-dist";
import { cutoutMaterial, type Markup, type Scale } from "./model";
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
function overlaySVG(
  marks: Markup[],
  view: PageViewport,
  scale?: Scale,
  bounds: ViewBounds = { x: 0, y: 0, width: view.width, height: view.height },
  imagePixels?: ImageRendition,
) {
  const projectPoint = (p: { x: number; y: number }) => {
    const [x, y] = view.convertToViewportPoint(p.x, p.y);
    return { x, y };
  };
  for (const mark of marks) {
    if (!isBoxedTextKind(mark.kind)) continue;
    const kindLabel = boxedTextLabel[mark.kind];
    const fonts = boxedTextFontSnapshot();
    if (fonts.state === "error") throw new Error(fonts.message);
    if (fonts.state !== "ready")
      throw new Error(
        "Wait for the text fonts to load before exporting or printing.",
      );
    const geometry = resolveBoxedText(mark.kind, mark.points);
    if (!geometry.ok) throw new Error(geometry.message);
    const entry = boxedTextMarkup(mark);
    if (!entry) throw new Error(`${kindLabel} is missing its text properties.`);
    const { width, height } = textBoxPaperFrame(geometry.box, projectPoint);
    const { issue } = layoutBoxedText(
      fonts.fonts,
      mark.text,
      entry.style,
      width,
      height,
    );
    if (issue) {
      const label = (
        mark.subject?.trim() ||
        mark.text
          .split(/\r\n|\r|\n/u)
          .find((line) => line.trim())
          ?.trim() ||
        mark.id
      ).slice(0, 64);
      throw new Error(
        `${kindLabel} “${label}” on working PDF page ${mark.page + 1} needs attention. ${issue.message}`,
      );
    }
  }
  return renderToStaticMarkup(
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={bounds.width}
      height={bounds.height}
      viewBox={`${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`}
    >
      {marks.map((m) => (
        <MarkupShape
          key={m.id}
          markup={m}
          projectPoint={projectPoint}
          scale={scale}
          imagePixels={imagePixels}
        />
      ))}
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
  if (markup.kind !== "image") return overlaySVG([markup], view, scale, bounds);
  try {
    const id = markup.imageAssetId;
    if (!id || !assets?.[id]) throw new Error("Original image is missing.");
    const pixels = await prepareImage(id, assets[id]);
    return overlaySVG([markup], view, scale, bounds, pixels);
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
  const host = document.createElement("div");
  host.style.cssText =
    "position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none";
  // The SVG is generated from React-escaped text and fixed element names, never caller HTML.
  host.innerHTML = overlaySVG([markup], view, scale);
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
