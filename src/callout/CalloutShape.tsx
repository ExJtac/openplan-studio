import type { Markup, Point } from "../model";
import { calloutPaperBox, resolveCallout } from "./geometry";
import { useCalloutFonts } from "./fonts";
import { layoutCallout } from "./layout";

export function CalloutShape({
  markup,
  projectPoint,
}: {
  markup: Markup;
  projectPoint: (point: Point) => Point;
}) {
  const fonts = useCalloutFonts();
  const geometry = resolveCallout(markup.points);
  if (!geometry.ok || !markup.callout) return null;
  const paper = calloutPaperBox(geometry, projectPoint);
  const layout =
    fonts.state === "ready"
      ? layoutCallout(
          fonts.fonts,
          markup.text,
          markup.callout,
          paper.width,
          paper.height,
        )
      : undefined;
  const issue =
    fonts.state === "error" ? fonts.message : layout?.issue?.message;
  return (
    <g data-callout-ink={layout?.ink.length ? "true" : undefined}>
      <title>{issue ? `Callout needs attention. ${issue}` : markup.text}</title>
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
            data-callout-warning="true"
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
