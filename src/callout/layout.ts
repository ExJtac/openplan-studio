import type { Font, Glyph } from "@pdf-lib/fontkit";
import type { CalloutStyle } from "../model";
import type { CalloutFonts } from "./fonts";

type Ink = { path: string; x: number; y: number; scale: number };
type LayoutIssue = {
  kind: "empty" | "unsupported" | "width" | "height";
  message: string;
};
const padding = 5;
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const supportedScripts =
  /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Common}\p{Script=Inherited}]+$/u;
const controls = /[\p{Cc}\p{Cf}]/u;
const outlines = new WeakMap<Glyph, string>();

type Shape = {
  advance: number;
  left: number;
  right: number;
  above: number;
  below: number;
  ink: Ink[];
};
type TextShape = { ok: true; shape: Shape } | { ok: false; glyph: string };
type Row = Omit<Shape, "ink"> & { pieces: { x: number; shape: Shape }[] };
const shapeCaches = new WeakMap<CalloutFonts, Map<string, TextShape>>();

function shapeText(fonts: CalloutFonts, text: string): TextShape {
  let cache = shapeCaches.get(fonts);
  if (!cache) shapeCaches.set(fonts, (cache = new Map()));
  const cached = cache.get(text);
  if (cached) return cached;
  const runs: { font: Font; text: string }[] = [];
  for (const { segment } of graphemes.segment(text)) {
    if (!supportedScripts.test(segment) || controls.test(segment))
      return { ok: false, glyph: segment };
    const font = fonts.find((candidate) =>
      [...segment].every((char) =>
        candidate.hasGlyphForCodePoint(char.codePointAt(0)!),
      ),
    );
    if (!font) return { ok: false, glyph: segment };
    const last = runs.at(-1);
    if (last?.font === font) last.text += segment;
    else runs.push({ font, text: segment });
  }
  const shape: Shape = {
    advance: 0,
    left: 0,
    right: 0,
    above: 0,
    below: 0,
    ink: [],
  };
  for (const { font, text: run } of runs) {
    const { glyphs, positions } = font.layout(run);
    const scale = 1 / font.unitsPerEm;
    let penY = 0;
    for (const [index, glyph] of glyphs.entries()) {
      if (!glyph.id)
        return {
          ok: false,
          glyph: String.fromCodePoint(...glyph.codePoints) || run,
        };
      const { xOffset, yOffset, xAdvance, yAdvance } = positions[index];
      const x = shape.advance + xOffset * scale,
        y = -(penY + yOffset) * scale;
      let path = outlines.get(glyph);
      if (path === undefined) {
        path = glyph.path.toSVG();
        outlines.set(glyph, path);
      }
      if (path) {
        const { minX, maxX, minY, maxY } = glyph.bbox;
        shape.left = Math.min(shape.left, x + minX * scale);
        shape.right = Math.max(shape.right, x + maxX * scale);
        shape.above = Math.max(shape.above, maxY * scale - y);
        shape.below = Math.max(shape.below, y - minY * scale);
        shape.ink.push({ path, x, y, scale });
      }
      shape.advance += xAdvance * scale;
      penY += yAdvance;
    }
  }
  const result = { ok: true as const, shape };
  if (text.length <= 128) {
    if (cache.size >= 256) cache.delete(cache.keys().next().value!);
    cache.set(text, result);
  }
  return result;
}

const newRow = (): Row => ({
  advance: 0,
  left: 0,
  right: 0,
  above: 0,
  below: 0,
  pieces: [],
});

function occupiedWidth(row: Row, extra: Shape) {
  return (
    Math.max(
      row.right,
      row.advance + extra.right,
      row.advance + extra.advance,
    ) - Math.min(row.left, row.advance + extra.left)
  );
}

function appendShape(row: Row, shape: Shape) {
  row.pieces.push({ x: row.advance, shape });
  row.left = Math.min(row.left, row.advance + shape.left);
  row.right = Math.max(row.right, row.advance + shape.right);
  row.above = Math.max(row.above, shape.above);
  row.below = Math.max(row.below, shape.below);
  row.advance += shape.advance;
}

function computeLayout(
  fonts: CalloutFonts,
  text: string,
  style: CalloutStyle,
  width: number,
  height: number,
) {
  if (!text.trim())
    return {
      rows: [],
      ink: [],
      requiredHeight: 0,
      issue: {
        kind: "empty",
        message: "Enter the callout text.",
      } satisfies LayoutIssue,
    };
  const { fontSize, alignment } = style;
  const available = (width - 2 * padding) / fontSize;
  const rows: Row[] = [];
  for (const paragraph of text.split(/\r\n|\r|\n/u)) {
    let row = newRow();
    for (const chunk of paragraph
      .replace(/\t/g, "    ")
      .match(/ *[^ ]+| +$/gu) ?? []) {
      let shaped = shapeText(fonts, chunk);
      if (
        shaped.ok &&
        row.pieces.length &&
        occupiedWidth(row, shaped.shape) > available &&
        chunk.trim()
      ) {
        rows.push(row);
        row = newRow();
        // A soft wrap consumes the ordinary space separating the words.
        shaped = shapeText(fonts, chunk.replace(/^ +/, ""));
      }
      if (!shaped.ok) {
        const code = [...shaped.glyph]
          .map(
            (char) =>
              `U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`,
          )
          .join(" ");
        return {
          rows: [],
          ink: [],
          requiredHeight: 0,
          issue: {
            kind: "unsupported",
            message: `Callout fonts cannot render ${code}. Replace that character to apply or export the callout.`,
          } satisfies LayoutIssue,
        };
      }
      appendShape(row, shaped.shape);
    }
    rows.push(row);
  }
  const [regular] = fonts;
  const ascent = regular.ascent / regular.unitsPerEm;
  const descent = -regular.descent / regular.unitsPerEm;
  const gap = Math.max(0, regular.lineGap / regular.unitsPerEm) * fontSize;
  const ink: Ink[] = [];
  const baselines: number[] = [];
  let y = padding;
  let tooWide = false;
  for (const row of rows) {
    const above = Math.max(ascent, row.above) * fontSize;
    const below = Math.max(descent, row.below) * fontSize;
    const used = Math.max(row.right, row.advance) - row.left;
    const free = width - 2 * padding - used * fontSize;
    if (free < -1e-8) tooWide = true;
    const alignmentOffset =
      alignment === "center"
        ? Math.max(0, free) / 2
        : alignment === "right"
          ? Math.max(0, free)
          : 0;
    const x = padding - row.left * fontSize + alignmentOffset;
    const baseline = y + above;
    baselines.push(baseline);
    for (const piece of row.pieces)
      for (const glyph of piece.shape.ink)
        ink.push({
          path: glyph.path,
          x: x + (piece.x + glyph.x) * fontSize,
          y: baseline + glyph.y * fontSize,
          scale: glyph.scale * fontSize,
        });
    y = baseline + below + gap;
  }
  const requiredHeight = y - gap + padding;
  if (
    !Number.isFinite(Math.fround(requiredHeight)) ||
    (ink.length > 0 && requiredHeight <= 2 * padding) ||
    ink.some(
      (glyph) =>
        !Number.isFinite(Math.fround(glyph.x)) ||
        !Number.isFinite(Math.fround(glyph.y)) ||
        !Number.isFinite(Math.fround(glyph.scale)) ||
        Math.fround(glyph.scale) <= 0,
    )
  )
    return {
      rows: [],
      ink: [],
      requiredHeight: 0,
      issue: {
        kind: "width",
        message: "Choose a readable callout text size, such as 12 pt.",
      } satisfies LayoutIssue,
    };
  const issue: LayoutIssue | undefined = tooWide
    ? {
        kind: "width",
        message:
          "A line is too wide for the callout. Widen the box, use a smaller text size, or add a line break.",
      }
    : requiredHeight > height + 1e-8
      ? {
          kind: "height",
          message:
            "The text needs a taller box. Choose Fit height or reduce the text size.",
        }
      : undefined;
  return { rows: baselines, ink, requiredHeight, issue };
}

const layouts = new WeakMap<
  CalloutStyle,
  {
    fonts: CalloutFonts;
    text: string;
    width: number;
    height: number;
    layout: ReturnType<typeof computeLayout>;
  }
>();
export function layoutCallout(
  fonts: CalloutFonts,
  text: string,
  style: CalloutStyle,
  width: number,
  height: number,
) {
  const previous = layouts.get(style);
  if (
    previous?.fonts === fonts &&
    previous.text === text &&
    previous.width === width &&
    previous.height === height
  )
    return previous.layout;
  const layout = computeLayout(fonts, text, style, width, height);
  layouts.set(style, { fonts, text, width, height, layout });
  return layout;
}
