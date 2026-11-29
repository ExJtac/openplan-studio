export type Point = { x: number; y: number };
export type Paper = { width: number; height: number };
export type Matrix = [number, number, number, number, number, number];
export const identity = (): Matrix => [1, 0, 0, 1, 0, 0];
export function transform(m: Matrix, p: Point): Point {
  return {
    x: m[0] * p.x + m[2] * p.y + m[4],
    y: m[1] * p.x + m[3] * p.y + m[5],
  };
}
export function multiply(a: Matrix, b: Matrix): Matrix {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}
export function adjustment(
  x: number,
  y: number,
  degrees: number,
  scale: number,
): Matrix {
  if (![x, y, degrees, scale].every(Number.isFinite) || scale <= 0)
    throw new Error(
      "Offsets, angle and positive scale must be finite numbers.",
    );
  const angle = (degrees * Math.PI) / 180,
    c = Math.cos(angle) * scale,
    s = Math.sin(angle) * scale;
  return [c, s, -s, c, x, y];
}
/** Map source paper anchors to reference paper anchors. Two points preserve
 * shape; three points permit independent axes and shear, never an implicit flip. */
export function alignPoints(source: Point[], reference: Point[]): Matrix {
  if (
    ![2, 3].includes(source.length) ||
    source.length !== reference.length ||
    ![...source, ...reference].every(
      (p) => Number.isFinite(p.x) && Number.isFinite(p.y),
    )
  )
    throw new Error("Choose two or three matching anchors on both drawings.");
  const s = source[0],
    r = reference[0],
    dx = source[1].x - s.x,
    dy = source[1].y - s.y,
    rx = reference[1].x - r.x,
    ry = reference[1].y - r.y;
  const length = dx * dx + dy * dy,
    targetLength = rx * rx + ry * ry;
  if (length < 1e-10 || targetLength < 1e-10)
    throw new Error("Choose distinct anchors spaced across each drawing.");
  let a: number, b: number, c: number, d: number;
  if (source.length === 2) {
    a = (rx * dx + ry * dy) / length;
    b = (ry * dx - rx * dy) / length;
    c = -b;
    d = a;
  } else {
    const ux = source[2].x - s.x,
      uy = source[2].y - s.y,
      vx = reference[2].x - r.x,
      vy = reference[2].y - r.y;
    const det = dx * uy - dy * ux,
      targetDet = rx * vy - ry * vx;
    if (
      Math.abs(det) < 1e-8 * Math.max(length, ux * ux + uy * uy) ||
      Math.abs(targetDet) < 1e-8 * Math.max(targetLength, vx * vx + vy * vy)
    )
      throw new Error("Three anchors must form a triangle on each drawing.");
    if (det * targetDet <= 0)
      throw new Error(
        "Anchor order would mirror the drawing. Select corresponding points in the same order.",
      );
    a = (rx * uy - vx * dy) / det;
    c = (vx * dx - rx * ux) / det;
    b = (ry * uy - vy * dy) / det;
    d = (vy * dx - ry * ux) / det;
  }
  const result: Matrix = [
    a,
    b,
    c,
    d,
    r.x - a * s.x - c * s.y,
    r.y - b * s.x - d * s.y,
  ];
  if (!result.every(Number.isFinite))
    throw new Error("The selected anchors cannot form a finite alignment.");
  return result;
}
export function overlayBounds(layers: { paper: Paper; matrix: Matrix }[]) {
  const corners = layers.flatMap(({ paper, matrix }) =>
    [
      { x: 0, y: 0 },
      { x: paper.width, y: 0 },
      { x: 0, y: paper.height },
      { x: paper.width, y: paper.height },
    ].map((p) => transform(matrix, p)),
  );
  const x = Math.min(...corners.map((p) => p.x)),
    y = Math.min(...corners.map((p) => p.y));
  const width = Math.max(...corners.map((p) => p.x)) - x,
    height = Math.max(...corners.map((p) => p.y)) - y;
  if (
    ![x, y, width, height].every(Number.isFinite) ||
    width <= 0 ||
    height <= 0
  )
    throw new Error("The overlay has no valid paper bounds.");
  return { x, y, width, height };
}
/** Convert top-left paper coordinates to bottom-left output PDF coordinates. */
export function pdfPlacement(
  m: Matrix,
  paper: Paper,
  bounds: ReturnType<typeof overlayBounds>,
): Matrix {
  return [
    m[0],
    -m[1],
    -m[2],
    m[3],
    m[2] * paper.height + m[4] - bounds.x,
    bounds.height - m[3] * paper.height - m[5] + bounds.y,
  ];
}
export function rasterSize(paper: Paper, dpi: number, budget: number) {
  const factor = Math.min(
    dpi / 72,
    Math.sqrt(budget / (paper.width * paper.height)),
    16384 / paper.width,
    16384 / paper.height,
  );
  return {
    width: Math.max(1, Math.floor(paper.width * factor)),
    height: Math.max(1, Math.floor(paper.height * factor)),
    factor,
  };
}
