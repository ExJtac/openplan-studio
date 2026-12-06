import type { Point } from "./model";
import { difference, intersection } from "polyclip-ts";
import { tessellateEllipse, type EllipseCutout } from "./ellipse-geometry";

export type Cutout = Point[] | EllipseCutout;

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

function cutterRingIssue(outer: Point[], cutouts: Point[][]) {
  if (!isSimplePolygon(outer))
    return "The measurement outline must be a simple polygon before it can contain cutouts.";
  for (const [index, ring] of cutouts.entries()) {
    if (!isSimplePolygon(ring))
      return `Cutout ${index + 1} must have at least three distinct corners, without crossed or retraced edges.`;
  }
  return null;
}

export function usesAdvancedPolygonCutouts(outer: Point[], cutouts: Point[][]) {
  // Malformed rings are rejected by the current geometry validator regardless
  // of container version. Only otherwise valid legacy placements differ.
  if (cutterRingIssue(outer, cutouts)) return false;
  for (const [index, ring] of cutouts.entries()) {
    if (!polygonContains(outer, ring[0]) || ringsMeet(outer, ring)) return true;
    for (let i = 0; i < index; i++) {
      const other = cutouts[i];
      if (
        polygonContains(other, ring[0]) ||
        polygonContains(ring, other[0]) ||
        ringsMeet(other, ring)
      )
        return true;
    }
  }
  return false;
}

// Each polygon contains a shell followed by any voids. All rings are
// implicitly closed, like the originating PDF-space cutter outlines.
export type PolygonMaterial = Point[][][];
type ResolvedCutouts =
  | {
      ok: true;
      // Contours are relative to origin when supplied; otherwise in PDF space.
      remaining: PolygonMaterial;
      origin?: Point;
      grossArea: number;
      netArea: number;
      clippedFootprints: number[];
      ellipseAreaDeficit?: number;
    }
  | { ok: false; message: string };

export function onCutoutMaterialBoundary(
  material: Extract<ResolvedCutouts, { ok: true }>,
  point: Point,
) {
  const p = material.origin
    ? { x: point.x - material.origin.x, y: point.y - material.origin.y }
    : point;
  return material.remaining.some((polygon) =>
    polygon.some((ring) =>
      ring.some((from, index) => {
        const to = ring[(index + 1) % ring.length];
        return (
          withinSegmentBounds(from, to, p) && orientation(from, to, p) === 0
        );
      }),
    ),
  );
}

const toRing = (ring: Point[], origin?: Point): [number, number][] =>
  ring.map(({ x, y }) => (origin ? [x - origin.x, y - origin.y] : [x, y]));
function fromClippedGeometry(
  geometry: ReturnType<typeof difference>,
): PolygonMaterial {
  return geometry.map((polygon) =>
    polygon.map((ring) => ring.slice(0, -1).map(([x, y]) => ({ x, y }))),
  );
}
function materialArea(material: PolygonMaterial) {
  return material.reduce(
    (sum, [shell, ...holes]) =>
      sum +
      (polygonArea(shell) -
        holes.reduce((deduction, hole) => deduction + polygonArea(hole), 0)),
    0,
  );
}
function checkedArea(area: number, gross: number) {
  if (
    !Number.isFinite(area) ||
    area < 0 ||
    area - gross > 8 * Number.EPSILON * gross
  )
    throw new Error("Cutout geometry produced an unrepresentable area.");
  return Math.min(area, gross);
}
function computeCutouts(outer: Point[], cutouts: Cutout[]): ResolvedCutouts {
  if (!isSimplePolygon(outer))
    return {
      ok: false,
      message:
        "The measurement outline must be a simple polygon before it can contain cutouts.",
    };
  const cutters: [number, number][][][] = [];
  // Local coordinates keep large PDF page offsets out of the curve samples
  // and Boolean area arithmetic. Polygon-only projects keep their old path.
  const origin = cutouts.some((cutter) => !Array.isArray(cutter))
    ? outer[0]
    : undefined;
  let ellipseAreaDeficit: number | undefined;
  for (const [index, cutter] of cutouts.entries()) {
    if (Array.isArray(cutter)) {
      if (!isSimplePolygon(cutter))
        return {
          ok: false,
          message: `Cutout ${index + 1} must have at least three distinct corners, without crossed or retraced edges.`,
        };
      cutters.push([toRing(cutter, origin)]);
    } else {
      const ellipse = tessellateEllipse(cutter, outer[0]);
      const area = ellipse ? polygonArea(ellipse.ring) : 0;
      if (!ellipse || !Number.isFinite(area) || area <= 0)
        return {
          ok: false,
          message: `Ellipse cutout ${index + 1} needs two distinct, independent radius directions.`,
        };
      cutters.push([toRing(ellipse.ring)]);
      ellipseAreaDeficit = (ellipseAreaDeficit ?? 0) + ellipse.areaDeficit;
    }
  }
  try {
    const subject = [toRing(outer, origin)];
    const remaining = fromClippedGeometry(difference(subject, ...cutters));
    const grossArea = polygonArea(outer);
    const netArea = checkedArea(materialArea(remaining), grossArea);
    const clippedFootprints = cutters.map((cutter) =>
      checkedArea(
        materialArea(fromClippedGeometry(intersection(subject, cutter))),
        grossArea,
      ),
    );
    return {
      ok: true,
      remaining,
      origin,
      grossArea,
      netArea,
      clippedFootprints,
      ellipseAreaDeficit,
    };
  } catch {
    return {
      ok: false,
      message:
        "Could not calculate the cutout geometry. Adjust the measurement outline or cutter corners.",
    };
  }
}

// Committed geometry, translated copies and gesture candidates all own their
// point arrays immutably. Let both identities release cached geometry when
// the markup and its undo/preview snapshots are no longer referenced.
const cutoutCache = new WeakMap<Point[], WeakMap<Cutout[], ResolvedCutouts>>();
export function resolveCutoutMaterial(outer: Point[], cutouts: Cutout[]) {
  let byCutters = cutoutCache.get(outer);
  if (!byCutters) {
    byCutters = new WeakMap();
    cutoutCache.set(outer, byCutters);
  }
  let result = byCutters.get(cutouts);
  if (!result) {
    result = computeCutouts(outer, cutouts);
    byCutters.set(cutouts, result);
  }
  return result;
}
