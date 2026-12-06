import type { Tool } from "../model";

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
