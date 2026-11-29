import { PDFNumber, PDFName, type PDFPage } from "pdf-lib";
import { pageCropGeometry } from "../page-crop";
import { inverseFrame, type Frame } from "../markup-editing";
import type { Project } from "../model";

// Physical paper points, with the same visible-box and quarter-turn convention
// as PDF.js. Drawing zoom never participates in revision placement.
export function revisionFrame(
  page: PDFPage,
  project: Project,
  index: number,
): Frame {
  const box = project.crops[index] ?? pageCropGeometry(page).source;
  const rawUnit =
    page.node.lookupMaybe(PDFName.of("UserUnit"), PDFNumber)?.asNumber() ?? 1;
  const unit = Number.isFinite(rawUnit) && rawUnit > 0 ? rawUnit : 1;
  const rawRotation = page.getRotation().angle;
  const native =
    Number.isFinite(rawRotation) && rawRotation % 90 === 0 ? rawRotation : 0;
  const rotation =
    (((native + (project.rotations[index] ?? 0)) % 360) + 360) % 360;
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
export function revisionTransform(
  from: Frame,
  to: Frame,
  alignment: "paper" | "coordinates",
) {
  if (alignment === "coordinates") return [1, 0, 0, 1, 0, 0];
  const [a, b, c, d, e, f] = from.transform,
    [g, h, i, j, k, l] = inverseFrame(to);
  return [
    g * a + i * b,
    h * a + j * b,
    g * c + i * d,
    h * c + j * d,
    g * e + i * f + k,
    h * e + j * f + l,
  ];
}
