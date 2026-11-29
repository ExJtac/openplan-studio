import type { PDFPage } from "pdf-lib";
import { paperFrame } from "./paper-geometry";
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
  return paperFrame(page, box, project.rotations[index]);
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
