import { imageFrame } from "../image-markup/geometry";
import { closesMarkupPath } from "../measurement-geometry";
import {
  appearanceStyle,
  cutoutMaterial,
  type Markup,
  type Point,
  type Tool,
} from "../model";
import { onCutoutMaterialBoundary } from "../polygon-geometry";
import { vertexTools } from "./drawing-gestures";
import { resolveBoxedText } from "../callout/geometry";
import { boxCorners } from "../box-rotation/geometry";
import { isBoxedTextKind } from "../callout/markup";

export type SnapTarget = {
  markupId: string;
  point: Point;
  kind: "endpoint" | "midpoint";
};

type ClientBounds = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};
export type SnapFrame = {
  left: number;
  top: number;
  scaleX: number;
  scaleY: number;
  clip: ClientBounds;
};
type ProjectedSnapTarget = SnapTarget & { paper: Point };
const snapRadiusSquared = 8 ** 2;
const strokePaths = new Set<Markup["kind"]>([
  "line",
  "arrow",
  "length",
  "polyline",
  "arc",
  "angle",
  "radius",
  "diameter",
  "path",
  "polygon",
  "area",
  "volume",
  "perimeter",
  "wall-area",
]);
const filledBoundaries = new Set<Markup["kind"]>([
  "rectangle",
  "callout",
  "text-box",
  "highlight",
  "polygon",
  "area",
  "volume",
  "perimeter",
]);

export function snapsDrawingTool(tool: Tool) {
  return (
    vertexTools.has(tool) ||
    [
      "line",
      "arrow",
      "length",
      "rectangle",
      "ellipse",
      "highlight",
      "cloud",
      "calibrate",
      "region",
    ].includes(tool)
  );
}

const midpoint = (from: Point, to: Point): Point => ({
  x: from.x / 2 + to.x / 2,
  y: from.y / 2 + to.y / 2,
});

function pathTargets(
  markupId: string,
  points: Point[],
  closed: boolean,
  arcs?: Markup["segmentArcs"],
): SnapTarget[] {
  const endpoints: SnapTarget[] = points.map((point) => ({
    markupId,
    point,
    kind: "endpoint",
  }));
  const count = closed ? points.length : points.length - 1;
  for (let i = 0; i < count; i++) {
    const a = points[i],
      b = points[(i + 1) % points.length];
    if (a.x === b.x && a.y === b.y) continue;
    endpoints.push({
      markupId,
      point: arcs?.[i]?.midpoint ?? midpoint(a, b),
      kind: "midpoint",
    });
  }
  return endpoints;
}

function targetsForMarkup(markup: Markup): SnapTarget[] {
  const { id, kind, points } = markup;
  const style = appearanceStyle(markup);
  if (style.opacity === 0) return [];
  if (kind === "image") {
    const frame = imageFrame(points);
    return frame.ok ? pathTargets(id, frame.corners, true) : [];
  }
  if (!(
    style.width > 0 ||
    (filledBoundaries.has(kind) && style.fill && style.fillOpacity > 0)
  ))
    return [];
  if (kind === "rectangle" || kind === "highlight") {
    const [a, b] = points;
    if (markup.boxAngle !== undefined) {
      const corners = boxCorners(points, markup.boxAngle);
      const flat = ({ x, y }: Point, other: Point) =>
        x === other.x && y === other.y;
      return flat(corners[1], a) || flat(corners[3], a)
        ? []
        : pathTargets(id, corners, true);
    }
    if (a.x === b.x || a.y === b.y) return [];
    return pathTargets(
      id,
      [a, { x: a.x, y: b.y }, b, { x: b.x, y: a.y }],
      true,
    );
  }
  if (isBoxedTextKind(kind)) {
    const geometry = resolveBoxedText(kind, points);
    if (!geometry.ok) return [];
    return [
      ...pathTargets(id, geometry.box.corners, true),
      ...(style.width > 0 && geometry.leader
        ? pathTargets(id, [geometry.leader.tip, geometry.leader.attach], false)
        : []),
    ];
  }
  if (kind === "pen") {
    // The pen stores intermediate samples, not authored segment boundaries.
    return [points[0], points.at(-1)!].map((point) => ({
      markupId: id,
      point,
      kind: "endpoint",
    }));
  }
  if (!strokePaths.has(kind)) return [];

  const authored = pathTargets(
    id,
    points,
    closesMarkupPath(markup),
    markup.segmentArcs,
  );
  const material = cutoutMaterial(markup);
  if (!material) return authored;
  if (!material.ok || !material.remaining.length) return [];
  const cutterTargets = markup.cutouts!.flatMap((cutter) =>
    Array.isArray(cutter) ? pathTargets(id, cutter, true) : [],
  );
  return [...authored, ...cutterTargets].filter(({ point }) =>
    onCutoutMaterialBoundary(material, point),
  );
}

export function projectSnapTargets(
  markups: Markup[],
  projectPoint: (point: Point) => Point,
  width: number,
  height: number,
): ProjectedSnapTarget[] {
  return markups.flatMap(targetsForMarkup).flatMap((target) => {
    const paper = projectPoint(target.point);
    return paper.x >= 0 && paper.x <= width && paper.y >= 0 && paper.y <= height
      ? [{ ...target, paper }]
      : [];
  });
}

export function snapClientPoint(paper: Point, frame: SnapFrame): Point {
  return {
    x: frame.left + paper.x * frame.scaleX,
    y: frame.top + paper.y * frame.scaleY,
  };
}

export function nearestMarkupSnap(
  point: Point,
  candidates: readonly ProjectedSnapTarget[],
  frame: SnapFrame,
  excluded: readonly string[] = [],
): SnapTarget | null {
  let best: SnapTarget | null = null;
  let distance = snapRadiusSquared;
  for (const candidate of candidates) {
    if (excluded.includes(candidate.markupId)) continue;
    const { x, y } = snapClientPoint(candidate.paper, frame);
    const { left, top, right, bottom } = frame.clip;
    if (x < left || x > right || y < top || y > bottom) continue;
    const squared = (x - point.x) ** 2 + (y - point.y) ** 2;
    if (squared > distance) continue;
    if (
      best &&
      squared === distance &&
      !(best.kind === "midpoint" && candidate.kind === "endpoint") &&
      !(best.kind === candidate.kind && candidate.markupId < best.markupId)
    )
      continue;
    best = candidate;
    distance = squared;
  }
  return best;
}
