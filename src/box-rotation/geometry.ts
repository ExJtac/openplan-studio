import { z } from "zod";
import { resolveRectangleFrame } from "../callout/geometry";
import type { Point } from "../model";

// These kinds store two opposite corners. Their sides follow the PDF axes
// unless the markup also stores an angle.
const angledBoxKinds = new Set(["rectangle", "ellipse", "cloud", "highlight"]);
export function storesBoxAngle(kind: string) {
  return angledBoxKinds.has(kind);
}

// Degrees counterclockwise from positive PDF X to one pair of sides. The sides
// repeat every quarter turn, so a stored angle lies strictly between 0 and 90
// and a box square to the PDF axes stores none.
export const boxAngleSchema = z.number().gt(0).lt(90);
const squareTolerance = 1e-9;

export function normalizeBoxAngle(degrees: number) {
  const turned = ((degrees % 90) + 90) % 90;
  return turned < squareTolerance || 90 - turned < squareTolerance
    ? undefined
    : turned;
}

// The stored angle after a similarity map of the sheet. A map that does not
// turn the box keeps the stored number, so moving a box never drifts it.
export function mapBoxAngle(
  angle: number | undefined,
  map: (point: Point) => Point,
) {
  const radians = ((angle ?? 0) * Math.PI) / 180;
  const from = map({ x: 0, y: 0 }),
    to = map({ x: Math.cos(radians), y: Math.sin(radians) });
  const next = normalizeBoxAngle(
    (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI,
  );
  if (angle === undefined || next === undefined) return next;
  return Math.abs(next - angle) < squareTolerance ? angle : next;
}

// Three ordered frame corners after a map of the sheet. Turning a frame and
// turning it back leaves rounding in the last places, so corners that are
// square to the PDF axes within that rounding are stored exactly square.
export function squareFrameCorners(corners: Point[]): Point[] {
  if (corners.length !== 3) return corners;
  const [top, right, bottom] = corners;
  const width = Math.hypot(right.x - top.x, right.y - top.y),
    height = Math.hypot(bottom.x - top.x, bottom.y - top.y);
  const near = (a: number, b: number, side: number) =>
    Math.abs(a - b) <= squareTolerance * side;
  if (near(right.y, top.y, width) && near(bottom.x, top.x, height))
    return [top, { x: right.x, y: top.y }, { x: top.x, y: bottom.y }];
  if (near(right.x, top.x, width) && near(bottom.y, top.y, height))
    return [top, { x: top.x, y: right.y }, { x: bottom.x, y: top.y }];
  return corners;
}

// The four corners in order around the box, starting at the first stored point
// with the second stored point opposite it.
export function boxCorners(points: Point[], angle?: number): Point[] {
  const a = points[0],
    b = points.at(-1)!;
  if (angle === undefined)
    return [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }];
  const radians = (angle * Math.PI) / 180;
  const cos = Math.cos(radians),
    sin = Math.sin(radians);
  const along = (b.x - a.x) * cos + (b.y - a.y) * sin,
    across = (b.y - a.y) * cos - (b.x - a.x) * sin;
  return [
    a,
    { x: a.x + along * cos, y: a.y + along * sin },
    b,
    { x: a.x - across * sin, y: a.y + across * cos },
  ];
}

// A turned box as the view draws it: an upright rectangle at the local origin
// and the rigid placement that puts it on the sheet. The placement never
// mirrors, so outlines drawn clockwise stay clockwise.
export function turnedBoxView(
  points: Point[],
  angle: number,
  project: (point: Point) => Point,
) {
  const [origin, right, , down] = boxCorners(points, angle).map(project);
  let ux = right.x - origin.x,
    uy = right.y - origin.y,
    vx = down.x - origin.x,
    vy = down.y - origin.y;
  if (ux * vy - uy * vx < 0) [ux, uy, vx, vy] = [vx, vy, ux, uy];
  const width = Math.hypot(ux, uy),
    height = Math.hypot(vx, vy);
  if (!width && !height) return { width, height, transform: undefined };
  // A box with no extent along one side still has that side's direction.
  const [ax, ay] = width
    ? [ux / width, uy / width]
    : [vy / height, -vx / height];
  const [bx, by] = height ? [vx / height, vy / height] : [-ay, ax];
  return {
    width,
    height,
    transform: `matrix(${ax} ${ay} ${bx} ${by} ${origin.x} ${origin.y})`,
  };
}

const isPoint = (value: unknown): value is Point =>
  !!value &&
  typeof value === "object" &&
  "x" in value &&
  "y" in value &&
  typeof value.x === "number" &&
  typeof value.y === "number";

// Whether a markup holds a box that is not square to the PDF axes: a stored
// angle, or three frame corners that are turned.
export function hasBoxRotation(markup: unknown) {
  if (!markup || typeof markup !== "object") return false;
  if ("boxAngle" in markup && markup.boxAngle !== undefined) return true;
  if (!("kind" in markup) || !("points" in markup)) return false;
  const { kind, points } = markup;
  if (!Array.isArray(points) || !points.every(isPoint)) return false;
  const corners =
    kind === "callout"
      ? points.slice(1)
      : kind === "text-box" || kind === "image"
        ? points
        : undefined;
  if (!corners) return false;
  const frame = resolveRectangleFrame(corners);
  return frame.ok && !frame.axis;
}
