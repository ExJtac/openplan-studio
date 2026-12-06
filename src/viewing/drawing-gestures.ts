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
  "arc",
  "callout",
  "text-box",
  "image",
  "volume",
  "wall-area",
  "radius",
  "diameter",
]);

export const fixedVertexCounts: Partial<Record<Tool, number>> = {
  angle: 3,
  arc: 3,
  callout: 3,
  "text-box": 2,
  image: 2,
  radius: 2,
  diameter: 2,
};
