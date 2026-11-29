import { PDFNumber, PDFName, type PDFPage } from "pdf-lib";
import type { CropBox } from "../model";
import { inverseFrame, type Frame } from "../markup-editing";

// Physical paper points, following PDF.js's quarter-turn and UserUnit rules.
export function paperFrame(
  page: PDFPage,
  box: CropBox,
  extraRotation = 0,
): Frame {
  const rawUnit =
    page.node.lookupMaybe(PDFName.of("UserUnit"), PDFNumber)?.asNumber() ?? 1;
  const unit = Number.isFinite(rawUnit) && rawUnit > 0 ? rawUnit : 1;
  const rawRotation = page.getRotation().angle;
  const native =
    Number.isFinite(rawRotation) && rawRotation % 90 === 0 ? rawRotation : 0;
  const rotation = (((native + extraRotation) % 360) + 360) % 360;
  const { x, y, width, height } = box;
  const transform =
    rotation === 0
      ? [unit, 0, 0, -unit, -x * unit, (y + height) * unit]
      : rotation === 90
        ? [0, unit, unit, 0, -y * unit, -x * unit]
        : rotation === 180
          ? [-unit, 0, 0, unit, (x + width) * unit, -y * unit]
          : [0, -unit, -unit, 0, (y + height) * unit, (x + width) * unit];
  return {
    transform,
    width: unit * (rotation % 180 ? height : width),
    height: unit * (rotation % 180 ? width : height),
  };
}
export function transformBox(box: CropBox, transform: number[]): CropBox {
  const [a, b, c, d, e, f] = transform;
  const corners = [
    [box.x, box.y],
    [box.x + box.width, box.y],
    [box.x, box.y + box.height],
    [box.x + box.width, box.y + box.height],
  ];
  const xs = corners.map(([x, y]) => a * x + c * y + e),
    ys = corners.map(([x, y]) => b * x + d * y + f);
  return {
    x: Math.min(...xs),
    y: Math.min(...ys),
    width: Math.max(...xs) - Math.min(...xs),
    height: Math.max(...ys) - Math.min(...ys),
  };
}
export function paperBoxToPDF(box: CropBox, frame: Frame) {
  return transformBox(box, inverseFrame(frame));
}
