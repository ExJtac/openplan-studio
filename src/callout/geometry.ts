import type { PageViewport } from "pdfjs-dist";
import type { Point } from "../model";
import type { BoxedTextKind } from "./markup";

export type BoxedTextHandle = "tip" | "box" | "corner";
type BoxControls = [Point, Point, Point];
type Corners = [Point, Point, Point, Point];
type Frame = Pick<PageViewport, "convertToViewportPoint" | "convertToPdfPoint">;

export function resolveRectangleFrame(points: Point[], label = "text box") {
  const [top, right, bottom] = points;
  if (points.length !== 3)
    return {
      ok: false as const,
      message: `A ${label} needs three ordered corners.`,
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
      message: `Choose a rectangular ${label} with positive width and height.`,
    };
  const corner = horizontal
    ? { x: right.x, y: bottom.y }
    : { x: bottom.x, y: right.y };
  const center = { x: top.x / 2 + corner.x / 2, y: top.y / 2 + corner.y / 2 };
  return {
    ok: true as const,
    controls: [top, right, bottom] as BoxControls,
    corners: [top, right, corner, bottom] as Corners,
    center,
    horizontal,
  };
}

export type RectangleFrame = Extract<
  ReturnType<typeof resolveRectangleFrame>,
  { ok: true }
>;
type BoxedTextGeometry = {
  ok: true;
  box: RectangleFrame;
  leader?: { tip: Point; attach: Point };
};

export function resolveBoxedText(
  kind: BoxedTextKind,
  points: Point[],
): BoxedTextGeometry | { ok: false; message: string } {
  const tip = kind === "callout" ? points[0] : undefined;
  const box = resolveRectangleFrame(
    kind === "callout" ? points.slice(1) : points,
  );
  if (!box.ok) return box;
  if (!tip) return { ok: true, box };
  const [top, , corner] = box.corners;
  const { center } = box;
  const left = Math.min(top.x, corner.x),
    low = Math.min(top.y, corner.y),
    high = Math.max(top.y, corner.y),
    far = Math.max(top.x, corner.x);
  if (tip.x >= left && tip.x <= far && tip.y >= low && tip.y <= high)
    return {
      ok: false as const,
      message: "Place the leader tip outside the text box.",
    };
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
    ok: true,
    box,
    leader: { tip, attach },
  };
}

export function rectangleFrameFromCorners(
  a: Point,
  b: Point,
  frame: Frame,
): BoxControls {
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
  return [pdf(left, top), pdf(right, top), pdf(left, bottom)];
}

export function boxedTextFromCorners(
  kind: BoxedTextKind,
  staged: Point[],
  b: Point,
  frame: Frame,
): Point[] {
  const box = rectangleFrameFromCorners(staged.at(-1)!, b, frame);
  return kind === "callout" ? [staged[0], ...box] : box;
}

function withBoxControls(geometry: BoxedTextGeometry, box: BoxControls) {
  return geometry.leader ? [geometry.leader.tip, ...box] : box;
}

export function boxedTextBoundsPoints(geometry: BoxedTextGeometry) {
  return geometry.leader
    ? [geometry.leader.tip, ...geometry.box.corners]
    : geometry.box.corners;
}

export function moveBoxedTextHandle(
  geometry: BoxedTextGeometry,
  handle: BoxedTextHandle,
  to: Point,
): Point[] {
  const { box, leader } = geometry;
  const [top, right, bottom] = box.controls;
  if (handle === "tip") return leader ? [to, ...box.controls] : box.controls;
  if (handle === "box") {
    const dx = to.x - box.center.x,
      dy = to.y - box.center.y;
    const move = ({ x, y }: Point) => ({ x: x + dx, y: y + dy });
    return withBoxControls(geometry, [move(top), move(right), move(bottom)]);
  }
  const nextRight = box.horizontal
    ? { x: to.x, y: top.y }
    : { x: top.x, y: to.y };
  const nextBottom = box.horizontal
    ? { x: top.x, y: to.y }
    : { x: to.x, y: top.y };
  // A resize can collapse at its anchor, but it cannot reverse reading order.
  const sameDirection = (old: number, next: number, origin: number) =>
    Math.sign(old - origin) === Math.sign(next - origin);
  if (
    !(box.horizontal
      ? sameDirection(right.x, nextRight.x, top.x) &&
        sameDirection(bottom.y, nextBottom.y, top.y)
      : sameDirection(right.y, nextRight.y, top.y) &&
        sameDirection(bottom.x, nextBottom.x, top.x))
  )
    return withBoxControls(geometry, [top, top, top]);
  return withBoxControls(geometry, [top, nextRight, nextBottom]);
}

export function textBoxPaperFrame(
  geometry: RectangleFrame,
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

export function resizeBoxedTextHeight(
  geometry: BoxedTextGeometry,
  factor: number,
): Point[] {
  const [top, right, bottom] = geometry.box.controls;
  return withBoxControls(geometry, [
    top,
    right,
    {
      x: top.x + (bottom.x - top.x) * factor,
      y: top.y + (bottom.y - top.y) * factor,
    },
  ]);
}
