import type { PageViewport } from "pdfjs-dist";
import type { CaptionPlacement, Kind, Markup, Point } from "../model";
import { closesMarkupPath } from "../measurement-geometry";

export type CaptionTarget = "total" | number;

export function hasMeasurementCaptions(kind: Kind) {
  return (
    ["length", "angle", "radius", "diameter"].includes(kind) ||
    hasSegmentCaptions(kind)
  );
}

export function hasSegmentCaptions(kind: Kind) {
  return ["polyline", "perimeter", "area", "volume", "wall-area"].includes(
    kind,
  );
}

export function segmentCaptionCount(
  markup: Pick<Markup, "kind" | "points" | "wall">,
) {
  if (!hasSegmentCaptions(markup.kind)) return 0;
  const count = markup.points.length;
  return count >= 3 && closesMarkupPath(markup) ? count : count - 1;
}

export function visibleCaptionTargets(markup: Markup): CaptionTarget[] {
  if (!hasMeasurementCaptions(markup.kind) || markup.showCaption === false)
    return [];
  return [
    ...Array.from(
      { length: markup.showSegments ? segmentCaptionCount(markup) : 0 },
      (_, index) => index,
    ),
    "total",
  ];
}

export function captionPlacement(
  markup: Markup,
  target: CaptionTarget,
): CaptionPlacement | undefined {
  return target === "total"
    ? markup.captionPlacements?.total
    : markup.captionPlacements?.segments?.[target];
}

export function withCaptionPlacement(
  markup: Markup,
  target: CaptionTarget,
  placement?: CaptionPlacement,
): Markup["captionPlacements"] {
  const total =
    target === "total" ? placement : markup.captionPlacements?.total;
  const segments = { ...markup.captionPlacements?.segments };
  if (target !== "total") {
    if (placement) segments[target] = placement;
    else delete segments[target];
  }
  const hasSegments = Object.keys(segments).length > 0;
  return total || hasSegments
    ? { total, segments: hasSegments ? segments : undefined }
    : undefined;
}

export function captionPoints(
  markup: Markup,
  target: CaptionTarget,
): [Point, Point] {
  return target === "total"
    ? [markup.points[0], markup.points.at(-1)!]
    : [
        markup.points[target],
        markup.points[(target + 1) % markup.points.length],
      ];
}

// The baseline is relative to the first/last point midpoint for a total or
// the segment midpoint. Moving or reshaping geometry carries its captions.
function midpoint([start, end]: [Point, Point]): Point {
  return { x: start.x / 2 + end.x / 2, y: start.y / 2 + end.y / 2 };
}

function captionCenter(markup: Markup, target: CaptionTarget): Point {
  return (
    (target === "total" ? undefined : markup.segmentArcs?.[target]?.midpoint) ??
    midpoint(captionPoints(markup, target))
  );
}

function placedAnchor(center: Point, { offset }: CaptionPlacement): Point {
  return { x: center.x + offset.x, y: center.y + offset.y };
}

export function visibleCustomCaptionAnchors(markup: Markup): Point[] {
  if (!markup.captionPlacements) return [];
  return visibleCaptionTargets(markup).flatMap((target) => {
    const placement = captionPlacement(markup, target);
    return placement
      ? [placedAnchor(captionCenter(markup, target), placement)]
      : [];
  });
}

function angleBetween(from: Point, to: Point) {
  const degrees = (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI;
  return degrees === 180 ? -180 : degrees || 0;
}

function direction(degrees: number): Point {
  const radians = (degrees * Math.PI) / 180;
  return { x: Math.cos(radians), y: Math.sin(radians) };
}

export function captionGeometry(
  markup: Markup,
  target: CaptionTarget,
  placement: CaptionPlacement | undefined,
  project: (p: Point) => Point,
): {
  anchor: Point;
  rotation: number;
  alignment: CaptionPlacement["alignment"];
} {
  const center = captionCenter(markup, target);
  if (placement) {
    return {
      anchor: project(placedAnchor(center, placement)),
      rotation: angleBetween(
        project({ x: 0, y: 0 }),
        project(direction(placement.rotation)),
      ),
      alignment: placement.alignment,
    };
  }
  const anchor = project(center);
  if (target === "total")
    return {
      anchor: { x: anchor.x + 5, y: anchor.y - 8 },
      rotation: 0,
      alignment: "start",
    };
  const [start, end] = captionPoints(markup, target).map(project);
  const vertical = Math.abs(end.y - start.y) > Math.abs(end.x - start.x);
  return {
    anchor: {
      x: anchor.x + (vertical ? 8 : 0),
      y: anchor.y + (vertical ? 4 : 15),
    },
    rotation: 0,
    alignment: vertical ? "start" : "middle",
  };
}

export function captureCaptionPlacement(
  markup: Markup,
  target: CaptionTarget,
  view: PageViewport,
  rotation?: number,
): CaptionPlacement {
  const prior = captionPlacement(markup, target);
  if (prior && rotation === undefined) return prior;
  const geometry = captionViewportGeometry(markup, target, view);
  const center = captionCenter(markup, target);
  const [x, y] = view.convertToPdfPoint(geometry.anchor.x, geometry.anchor.y);
  const [u, v] = view.convertToPdfPoint(0, 0);
  const baseline = direction(rotation ?? geometry.rotation);
  const [a, b] = view.convertToPdfPoint(baseline.x, baseline.y);
  return {
    offset: prior?.offset ?? { x: x - center.x, y: y - center.y },
    rotation: angleBetween({ x: u, y: v }, { x: a, y: b }),
    alignment: geometry.alignment,
  };
}

export function captionViewportGeometry(
  markup: Markup,
  target: CaptionTarget,
  view: PageViewport,
) {
  return captionGeometry(
    markup,
    target,
    captionPlacement(markup, target),
    ({ x, y }) => {
      const [px, py] = view.convertToViewportPoint(x, y);
      return { x: px, y: py };
    },
  );
}

export function transformCaptionPlacements(
  placements: NonNullable<Markup["captionPlacements"]>,
  [a, b, c, d]: number[],
): NonNullable<Markup["captionPlacements"]> {
  const vector = ({ x, y }: Point) => ({ x: a * x + c * y, y: b * x + d * y });
  const convert = (placement: CaptionPlacement): CaptionPlacement => ({
    ...placement,
    offset: vector(placement.offset),
    rotation: angleBetween(
      { x: 0, y: 0 },
      vector(direction(placement.rotation)),
    ),
  });
  return {
    total: placements.total && convert(placements.total),
    segments:
      placements.segments &&
      Object.fromEntries(
        Object.entries(placements.segments).map(([key, placement]) => [
          key,
          convert(placement),
        ]),
      ),
  };
}
