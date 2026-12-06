import type { PageViewport } from "pdfjs-dist";
import type { Point } from "../model";

export type CalloutHandle = "tip" | "box" | "corner";
type Controls = [Point, Point, Point, Point];
type Corners = [Point, Point, Point, Point];
type Frame = Pick<PageViewport, "convertToViewportPoint" | "convertToPdfPoint">;

export function resolveCallout(points: Point[]) {
  const [tip, top, right, bottom] = points;
  if (points.length !== 4)
    return {
      ok: false as const,
      message: "A callout needs a tip and three text box corners.",
    };
  const horizontal = top.y === right.y && top.x === bottom.x;
  const vertical = top.x === right.x && top.y === bottom.y;
  const width = Math.abs(horizontal ? right.x - top.x : right.y - top.y);
  const height = Math.abs(horizontal ? bottom.y - top.y : bottom.x - top.x);
  if (
    !(horizontal || vertical) ||
    !width ||
    !height ||
    !Number.isFinite(width + height)
  )
    return {
      ok: false as const,
      message: "Choose a rectangular text box with positive width and height.",
    };
  const corner = horizontal
    ? { x: right.x, y: bottom.y }
    : { x: bottom.x, y: right.y };
  const left = Math.min(top.x, corner.x),
    low = Math.min(top.y, corner.y),
    high = Math.max(top.y, corner.y),
    far = Math.max(top.x, corner.x);
  if (tip.x >= left && tip.x <= far && tip.y >= low && tip.y <= high)
    return {
      ok: false as const,
      message: "Place the leader tip outside the text box.",
    };
  const center = { x: top.x / 2 + corner.x / 2, y: top.y / 2 + corner.y / 2 };
  const dx = tip.x - center.x,
    dy = tip.y - center.y;
  if (!Number.isFinite(dx) || !Number.isFinite(dy))
    return {
      ok: false as const,
      message: "The callout is outside the supported PDF coordinate range.",
    };
  const tx = (far - left) / 2 / Math.abs(dx),
    ty = (high - low) / 2 / Math.abs(dy);
  const attach =
    tx <= ty
      ? { x: dx < 0 ? left : far, y: center.y + dy * tx }
      : { x: center.x + dx * ty, y: dy < 0 ? low : high };
  return {
    ok: true as const,
    controls: [tip, top, right, bottom] as Controls,
    corners: [top, right, corner, bottom] as Corners,
    attach,
    center,
    horizontal,
  };
}

export function calloutFromCorners(
  tip: Point,
  a: Point,
  b: Point,
  frame: Frame,
): Controls {
  const [ax, ay] = frame.convertToViewportPoint(a.x, a.y),
    [bx, by] = frame.convertToViewportPoint(b.x, b.y);
  const left = Math.min(ax, bx),
    right = Math.max(ax, bx),
    top = Math.min(ay, by),
    bottom = Math.max(ay, by);
  const pdf = (x: number, y: number) => {
    const [px, py] = frame.convertToPdfPoint(x, y);
    return { x: px, y: py };
  };
  return [tip, pdf(left, top), pdf(right, top), pdf(left, bottom)];
}

type Geometry = Extract<ReturnType<typeof resolveCallout>, { ok: true }>;

export function moveCalloutHandle(
  geometry: Geometry,
  handle: CalloutHandle,
  to: Point,
): Controls {
  const [tip, top, right, bottom] = geometry.controls;
  if (handle === "tip") return [to, top, right, bottom];
  if (handle === "box") {
    const dx = to.x - geometry.center.x,
      dy = to.y - geometry.center.y;
    const move = ({ x, y }: Point) => ({ x: x + dx, y: y + dy });
    return [tip, move(top), move(right), move(bottom)];
  }
  const nextRight = geometry.horizontal
    ? { x: to.x, y: top.y }
    : { x: top.x, y: to.y };
  const nextBottom = geometry.horizontal
    ? { x: top.x, y: to.y }
    : { x: to.x, y: top.y };
  // A resize can collapse at its anchor, but it cannot reverse reading order.
  const sameDirection = (old: number, next: number, origin: number) =>
    Math.sign(old - origin) === Math.sign(next - origin);
  if (
    !(geometry.horizontal
      ? sameDirection(right.x, nextRight.x, top.x) &&
        sameDirection(bottom.y, nextBottom.y, top.y)
      : sameDirection(right.y, nextRight.y, top.y) &&
        sameDirection(bottom.x, nextBottom.x, top.x))
  )
    return [tip, top, top, top];
  return [tip, top, nextRight, nextBottom];
}

export function calloutPaperBox(
  geometry: Geometry,
  project: (point: Point) => Point,
) {
  const [top, right, , bottom] = geometry.corners.map(project);
  const width = Math.hypot(right.x - top.x, right.y - top.y);
  const height = Math.hypot(bottom.x - top.x, bottom.y - top.y);
  return {
    width,
    height,
    matrix: [
      (right.x - top.x) / width,
      (right.y - top.y) / width,
      (bottom.x - top.x) / height,
      (bottom.y - top.y) / height,
      top.x,
      top.y,
    ],
  };
}

export function resizeCalloutHeight(
  geometry: Geometry,
  factor: number,
): Controls {
  const [tip, top, right, bottom] = geometry.controls;
  return [
    tip,
    top,
    right,
    {
      x: top.x + (bottom.x - top.x) * factor,
      y: top.y + (bottom.y - top.y) * factor,
    },
  ];
}
