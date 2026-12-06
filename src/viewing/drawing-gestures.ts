import type { Point, Tool } from "../model";

export type CutoutKind = "polygon" | "ellipse";
export type CutoutDrawing = { kind: CutoutKind; points: Point[] };

export const vertexTools = new Set<Tool>([
  "polygon",
  "path",
  "area",
  "perimeter",
  "polyline",
  "angle",
  "volume",
  "wall-area",
  "radius",
  "diameter",
]);

export const fixedVertexCounts: Partial<Record<Tool, number>> = {
  angle: 3,
  radius: 2,
  diameter: 2,
};
