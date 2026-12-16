import type { Frame } from "../markup-editing";
import type { Markup, Point } from "../model";
import {
  displayedBounds,
  maximumTransformScale,
  minimumTransformScale,
  needsQuarterTurns,
  transformRefusal,
  transformViewMatrix,
  type DisplayedBounds,
  type SelectionTransform,
} from "./transform";

export const transformCorners = [
  "top-left",
  "top-right",
  "bottom-right",
  "bottom-left",
] as const;
export type TransformCorner = (typeof transformCorners)[number];
export type TransformHandle = TransformCorner | "rotate";

const opposite: Record<TransformCorner, TransformCorner> = {
  "top-left": "bottom-right",
  "top-right": "bottom-left",
  "bottom-right": "top-left",
  "bottom-left": "top-right",
};
// Screen distances in CSS pixels. The frame stands off the selection so its
// corners never cover a vertex handle.
export const frameMargin = 10;
export const rotateStem = 24;
// Shift turns the selection in these steps.
export const rotationStep = 15;

export type TransformFrame = {
  bounds: DisplayedBounds;
  // Boxes that stay square to the sheet turn in quarter steps only.
  quarterTurns: boolean;
};

// The frame the sheet shows around a selection that can be resized and
// rotated, or nothing when the selection cannot be transformed.
export function transformFrame(
  marks: Markup[],
  frame: Frame,
): TransformFrame | undefined {
  if (transformRefusal(marks, { scale: 1, rotation: 0 })) return undefined;
  const bounds = displayedBounds(marks, frame);
  // A single point has no size to change and nothing to turn.
  if (!(bounds.right - bounds.left > 0) && !(bounds.bottom - bounds.top > 0))
    return undefined;
  return { bounds, quarterTurns: needsQuarterTurns(marks) };
}

function corner(bounds: DisplayedBounds, name: TransformCorner): Point {
  return {
    x: name.endsWith("left") ? bounds.left : bounds.right,
    y: name.startsWith("top") ? bounds.top : bounds.bottom,
  };
}

function padded(bounds: DisplayedBounds, zoom: number): DisplayedBounds {
  const margin = frameMargin / zoom;
  return {
    left: bounds.left - margin,
    right: bounds.right + margin,
    top: bounds.top - margin,
    bottom: bounds.bottom + margin,
  };
}

// Where the frame and its handles are drawn, in the rendered view.
export function frameGeometry(bounds: DisplayedBounds, zoom: number) {
  const outline = padded(bounds, zoom);
  const x = (outline.left + outline.right) / 2;
  const above = outline.top - rotateStem / zoom;
  // Keep the rotation handle on the sheet when the selection touches the top.
  const rotate =
    above >= 0
      ? { from: { x, y: outline.top }, to: { x, y: above } }
      : {
          from: { x, y: outline.bottom },
          to: { x, y: outline.bottom + rotateStem / zoom },
        };
  return {
    outline,
    rotate,
    corners: transformCorners.map((name) => ({
      name,
      point: corner(outline, name),
    })),
  };
}

// The outline of the selection's bounds after `transform`, in the rendered view.
export function transformedOutline(
  bounds: DisplayedBounds,
  transform: SelectionTransform,
) {
  const [a, b, c, d, e, f] = transformViewMatrix(transform, bounds);
  return transformCorners
    .map((name) => corner(bounds, name))
    .map((p) => ({ x: a * p.x + c * p.y + e, y: b * p.x + d * p.y + f }));
}

// The transform a handle drag asks for. A corner resizes about the opposite
// corner of the bounds; the rotation handle turns about their center. Points
// are in the rendered view.
export function dragTransform(
  handle: TransformHandle,
  bounds: DisplayedBounds,
  start: Point,
  current: Point,
  step?: number,
): SelectionTransform {
  if (handle === "rotate") {
    const x = (bounds.left + bounds.right) / 2;
    const y = (bounds.top + bounds.bottom) / 2;
    // The displayed Y axis points down, so a growing angle is clockwise.
    const turned =
      ((Math.atan2(current.y - y, current.x - x) -
        Math.atan2(start.y - y, start.x - x)) *
        180) /
      Math.PI;
    const within =
      turned > 180 ? turned - 360 : turned <= -180 ? turned + 360 : turned;
    const rotation = step
      ? Math.round(within / step) * step
      : Math.round(within * 10) / 10;
    // Avoid a negative zero in the readout.
    return { scale: 1, rotation: rotation || 0, anchor: "center" };
  }
  const anchor = opposite[handle];
  const fixed = corner(bounds, anchor);
  const x = start.x - fixed.x;
  const y = start.y - fixed.y;
  const length = x * x + y * y;
  // Follow the pointer along the line from the fixed corner to the grab point.
  const scale =
    length > 0
      ? ((current.x - fixed.x) * x + (current.y - fixed.y) * y) / length
      : 1;
  return {
    scale: Math.min(
      maximumTransformScale,
      Math.max(minimumTransformScale, scale),
    ),
    rotation: 0,
    anchor,
  };
}
