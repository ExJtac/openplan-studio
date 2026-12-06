import type { PageViewport } from "pdfjs-dist";
import {
  rectangleFrameFromCorners,
  resolveRectangleFrame,
  type RectangleFrame,
} from "../callout/geometry";
import type { Point } from "../model";

export function imageFrame(points: Point[]) {
  return resolveRectangleFrame(points, "image");
}

export function placeImageFrame(
  a: Point,
  b: Point,
  aspect: number,
  frame: Pick<PageViewport, "convertToViewportPoint" | "convertToPdfPoint">,
) {
  const [ax, ay] = frame.convertToViewportPoint(a.x, a.y);
  const [bx, by] = frame.convertToViewportPoint(b.x, b.y);
  const dx = bx - ax,
    dy = by - ay;
  const width = Math.min(Math.abs(dx), Math.abs(dy) * aspect);
  const [x, y] = frame.convertToPdfPoint(
    ax + Math.sign(dx) * width,
    ay + (Math.sign(dy) * width) / aspect,
  );
  return rectangleFrameFromCorners(a, { x, y }, frame);
}

export function resizeImageFrame(frame: RectangleFrame, point: Point) {
  const [top, right, bottom] = frame.controls;
  const corner = frame.corners[2];
  const length = Math.hypot(corner.x - top.x, corner.y - top.y);
  const ux = (corner.x - top.x) / length,
    uy = (corner.y - top.y) / length;
  const distance = (point.x - top.x) * ux + (point.y - top.y) * uy;
  if (distance <= 0) return [top, top, top];
  const scale = distance / length;
  return [
    top,
    {
      x: top.x + (right.x - top.x) * scale,
      y: top.y + (right.y - top.y) * scale,
    },
    {
      x: top.x + (bottom.x - top.x) * scale,
      y: top.y + (bottom.y - top.y) * scale,
    },
  ];
}
