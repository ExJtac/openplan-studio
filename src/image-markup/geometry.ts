import { z } from "zod";
import { maxImageSide } from "./assets";
import type { PageViewport } from "pdfjs-dist";
import {
  rectangleFrameFromCorners,
  resolveRectangleFrame,
  type RectangleFrame,
} from "../callout/geometry";
import type { Point } from "../model";

const uv = z.number().finite().min(0).max(1);
export const imageCropSchema = z
  .object({
    left: uv,
    top: uv,
    right: uv,
    bottom: uv,
  })
  .strict()
  .refine(
    ({ left, top, right, bottom }) =>
      right - left >= 1 / maxImageSide && bottom - top >= 1 / maxImageSide,
    "The crop must retain at least one pixel at the largest supported image size.",
  );
export type ImageCrop = z.infer<typeof imageCropSchema>;
export const fullImageCrop: Readonly<ImageCrop> = Object.freeze({
  left: 0,
  top: 0,
  right: 1,
  bottom: 1,
});

export function hasImageCrop(markup: unknown) {
  return (
    !!markup &&
    typeof markup === "object" &&
    "imageCrop" in markup &&
    markup.imageCrop !== undefined
  );
}

export function equalImageCrops(a = fullImageCrop, b = fullImageCrop) {
  return (
    a.left === b.left &&
    a.top === b.top &&
    a.right === b.right &&
    a.bottom === b.bottom
  );
}

export function imageCropSize(crop: ImageCrop) {
  return { width: crop.right - crop.left, height: crop.bottom - crop.top };
}

export function rebaseImageCrop(
  frame: RectangleFrame,
  from: ImageCrop,
  to: ImageCrop,
) {
  if (equalImageCrops(from, to)) return frame.controls;
  const [origin, right, bottom] = frame.controls;
  const { width, height } = imageCropSize(from);
  const point = (u: number, v: number) => {
    const x = (u - from.left) / width,
      y = (v - from.top) / height;
    return {
      x: origin.x + (right.x - origin.x) * x + (bottom.x - origin.x) * y,
      y: origin.y + (right.y - origin.y) * x + (bottom.y - origin.y) * y,
    };
  };
  return [
    point(to.left, to.top),
    point(to.right, to.top),
    point(to.left, to.bottom),
  ];
}

export function coverImageCrop(
  frame: RectangleFrame,
  width: number,
  height: number,
): ImageCrop {
  const [a, b, c] = frame.controls;
  const frameAspect =
    Math.hypot(b.x - a.x, b.y - a.y) / Math.hypot(c.x - a.x, c.y - a.y);
  const sourceAspect = width / height;
  const across = Math.min(1, frameAspect / sourceAspect);
  const down = Math.min(1, sourceAspect / frameAspect);
  return {
    left: (1 - across) / 2,
    right: (1 + across) / 2,
    top: (1 - down) / 2,
    bottom: (1 + down) / 2,
  };
}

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
