import type { Point } from "./model";

export function polygonArea(points: Point[]) {
  if (points.length < 3) return 0;
  const origin = points[0];
  let twiceArea = 0;
  for (let i = 1; i + 1 < points.length; i++) {
    const a = points[i],
      b = points[i + 1];
    twiceArea +=
      (a.x - origin.x) * (b.y - origin.y) - (b.x - origin.x) * (a.y - origin.y);
  }
  return Math.abs(twiceArea) / 2;
}

export function polygonContains(points: Point[], p: Point) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i],
      b = points[j];
    if (
      a.y > p.y !== b.y > p.y &&
      p.x - a.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y)
    )
      inside = !inside;
  }
  return inside;
}

function orientation(a: Point, b: Point, p: Point) {
  const positive = (b.x - a.x) * (p.y - a.y);
  const negative = (b.y - a.y) * (p.x - a.x);
  const cross = positive - negative;
  const error = 8 * Number.EPSILON * (Math.abs(positive) + Math.abs(negative));
  return Math.abs(cross) <= error ? 0 : Math.sign(cross);
}

function withinSegmentBounds(a: Point, b: Point, p: Point) {
  return (
    p.x >= Math.min(a.x, b.x) &&
    p.x <= Math.max(a.x, b.x) &&
    p.y >= Math.min(a.y, b.y) &&
    p.y <= Math.max(a.y, b.y)
  );
}

function segmentsMeet(a: Point, b: Point, c: Point, d: Point) {
  const abc = orientation(a, b, c),
    abd = orientation(a, b, d);
  const cda = orientation(c, d, a),
    cdb = orientation(c, d, b);
  return (
    (abc * abd < 0 && cda * cdb < 0) ||
    (abc === 0 && withinSegmentBounds(a, b, c)) ||
    (abd === 0 && withinSegmentBounds(a, b, d)) ||
    (cda === 0 && withinSegmentBounds(c, d, a)) ||
    (cdb === 0 && withinSegmentBounds(c, d, b))
  );
}

function ringsMeet(a: Point[], b: Point[]) {
  return a.some((from, i) =>
    b.some((other, j) =>
      segmentsMeet(from, a[(i + 1) % a.length], other, b[(j + 1) % b.length]),
    ),
  );
}

export function isSimplePolygon(points: Point[]) {
  const area = polygonArea(points);
  if (!Number.isFinite(area) || area <= 0) return false;
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      b = points[(i + 1) % points.length];
    const c = points[(i + 2) % points.length];
    if (a.x === b.x && a.y === b.y) return false;
    if (
      orientation(a, b, c) === 0 &&
      (withinSegmentBounds(a, b, c) || withinSegmentBounds(b, c, a))
    )
      return false;
    const last = i === 0 ? points.length - 1 : points.length;
    for (let j = i + 2; j < last; j++) {
      if (segmentsMeet(a, b, points[j], points[(j + 1) % points.length]))
        return false;
    }
  }
  return true;
}

export function polygonCutoutIssue(outer: Point[], cutouts: Point[][]) {
  if (!isSimplePolygon(outer))
    return "The measurement outline must be a simple polygon before it can contain cutouts.";
  for (const [index, ring] of cutouts.entries()) {
    if (!isSimplePolygon(ring))
      return `Cutout ${index + 1} must have at least three distinct corners, without crossed or retraced edges.`;
    if (!polygonContains(outer, ring[0]) || ringsMeet(outer, ring))
      return `Cutout ${index + 1} must stay strictly inside the measurement, clear of its outer edge.`;
    for (let i = 0; i < index; i++) {
      const other = cutouts[i];
      if (
        polygonContains(other, ring[0]) ||
        polygonContains(ring, other[0]) ||
        ringsMeet(other, ring)
      )
        return `Cutouts ${i + 1} and ${index + 1} must stay separate without touching or overlapping.`;
    }
  }
  return null;
}
