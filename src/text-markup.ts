import type { Point } from "./model";

export const textMarkupKinds = [
  "text-highlight",
  "underline",
  "strikeout",
  "squiggle",
] as const;
export type TextMarkupKind = (typeof textMarkupKinds)[number];
export function isTextMarkupKind(kind: string): kind is TextMarkupKind {
  return (textMarkupKinds as readonly string[]).includes(kind);
}
export type TextQuad = [Point, Point, Point, Point];
/** Each quad stores text top-left, top-right, bottom-left, bottom-right.
 * Keeping all vertices in points makes every shared geometry operation apply
 * to the complete annotation, including its baseline orientation. */
export function textQuads(points: Point[]): TextQuad[] {
  if (!points.length || points.length % 4)
    throw new Error("Text annotations require complete quadrilaterals.");
  const quads: TextQuad[] = [];
  for (let i = 0; i < points.length; i += 4) {
    const q = points.slice(i, i + 4) as TextQuad;
    if (!convex([q[0], q[1], q[3], q[2]]))
      throw new Error(
        "Text quadrilaterals must be finite, convex and non-degenerate.",
      );
    quads.push(q);
  }
  return quads;
}
function cross(a: Point, b: Point, c: Point) {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}
function convex(points: Point[]) {
  let direction = 0;
  for (let i = 0; i < 4; i++) {
    const value = cross(points[i], points[(i + 1) % 4], points[(i + 2) % 4]);
    if (
      !Number.isFinite(value) ||
      value === 0 ||
      (direction && Math.sign(value) !== direction)
    )
      return false;
    direction = Math.sign(value);
  }
  return points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
}
/** Accept interoperable Z-order and PDF's perimeter order; normalize once. */
export function nativeTextQuads(points: Point[]): Point[] {
  if (!points.length || points.length % 4)
    throw new Error("Malformed PDF QuadPoints.");
  return points.flatMap((_, i) => {
    if (i % 4) return [];
    const q = points.slice(i, i + 4) as TextQuad;
    if (convex([q[0], q[1], q[3], q[2]])) return q;
    if (!convex(q))
      throw new Error(
        "Crossing or degenerate PDF QuadPoints remain in the source.",
      );
    // The first edge defines reading orientation. A counterclockwise perimeter
    // starts at the text's lower edge; a clockwise one starts at its upper edge.
    return cross(q[0], q[1], q[2]) > 0
      ? [q[3], q[2], q[0], q[1]]
      : [q[0], q[1], q[3], q[2]];
  });
}
export function quadLine(q: TextQuad, fraction: number): [Point, Point] {
  return [0, 1].map((i) => ({
    x: q[i].x + (q[i + 2].x - q[i].x) * fraction,
    y: q[i].y + (q[i + 2].y - q[i].y) * fraction,
  })) as [Point, Point];
}
/** A tiled wave keeps appearance generation independent of line length. */
export function squiggleGeometry(q: TextQuad, width: number) {
  const [a, b] = quadLine(q, 0.94),
    length = Math.hypot(b.x - a.x, b.y - a.y);
  const height =
    Math.hypot(q[2].x - q[0].x, q[2].y - q[0].y) / 2 +
    Math.hypot(q[3].x - q[1].x, q[3].y - q[1].y) / 2;
  const amplitude = Math.min(height * 0.12, Math.max(0.7, width));
  return {
    length,
    amplitude,
    period: Math.max(3, amplitude * 4),
    matrix: [
      (b.x - a.x) / length,
      (b.y - a.y) / length,
      -(b.y - a.y) / length,
      (b.x - a.x) / length,
      a.x,
      a.y,
    ],
  };
}
