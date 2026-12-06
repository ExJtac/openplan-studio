import type { Point } from "../model";
import { textBoxPaperFrame, type RectangleFrame } from "./geometry";
import { useBoxedTextFonts } from "./fonts";
import { layoutBoxedText } from "./layout";
import { boxedTextLabel, type BoxedTextMarkup } from "./markup";

export function BoxedTextInk({
  entry,
  box,
  projectPoint,
}: {
  entry: BoxedTextMarkup;
  box: RectangleFrame;
  projectPoint: (point: Point) => Point;
}) {
  const fonts = useBoxedTextFonts();
  const { kind, markup, style } = entry;
  const paper = textBoxPaperFrame(box, projectPoint);
  const layout =
    fonts.state === "ready"
      ? layoutBoxedText(
          fonts.fonts,
          markup.text,
          style,
          paper.width,
          paper.height,
        )
      : undefined;
  const issue =
    fonts.state === "error" ? fonts.message : layout?.issue?.message;
  return (
    <g
      data-callout-ink={
        kind === "callout" && layout?.ink.length ? "true" : undefined
      }
      data-text-box-ink={
        kind === "text-box" && layout?.ink.length ? "true" : undefined
      }
    >
      <title>
        {issue
          ? `${boxedTextLabel[kind]} needs attention. ${issue}`
          : markup.text}
      </title>
      <g
        transform={`matrix(${paper.matrix.join(" ")})`}
        stroke="none"
        fill={markup.color}
        pointerEvents="none"
      >
        {layout?.ink.map((glyph, index) => (
          <path
            key={index}
            d={glyph.path}
            transform={`translate(${glyph.x} ${glyph.y}) scale(${glyph.scale} ${-glyph.scale})`}
          />
        ))}
        {issue && (
          <text
            data-callout-warning={kind === "callout" ? "true" : undefined}
            data-text-box-warning={kind === "text-box" ? "true" : undefined}
            x={paper.width - 6}
            y={12}
            textAnchor="end"
            fontSize={11}
            fill="#a73925"
          >
            !
          </text>
        )}
      </g>
    </g>
  );
}
