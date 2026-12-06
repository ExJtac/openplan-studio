import type { Point } from "./model";

export type EllipseCutout = {
  kind: "ellipse";
  center: Point;
  axisA: Point;
  axisB: Point;
};

const segments = 256;
const step = (2 * Math.PI) / segments;
const areaLoss = Math.PI - (segments / 2) * Math.sin(step);
const directions = Array.from({ length: segments }, (_, index) => ({
  x: Math.cos(index * step),
  y: Math.sin(index * step),
}));

export function ellipseFromCorners(a: Point, b: Point): EllipseCutout {
  const center = { x: a.x / 2 + b.x / 2, y: a.y / 2 + b.y / 2 };
  return {
    kind: "ellipse",
    center,
    axisA: { x: b.x, y: center.y },
    axisB: { x: center.x, y: b.y },
  };
}

export function ellipseVectors({ center, axisA, axisB }: EllipseCutout) {
  return {
    u: { x: axisA.x - center.x, y: axisA.y - center.y },
    v: { x: axisB.x - center.x, y: axisB.y - center.y },
  };
}

// The displacement bound uses the spectral norm of [u v], including when
// anisotropic scaling or independent handles leave the basis skewed.
export function ellipseLargestSemiaxis(ellipse: EllipseCutout) {
  const { u, v } = ellipseVectors(ellipse);
  const magnitude = Math.max(
    Math.abs(u.x),
    Math.abs(u.y),
    Math.abs(v.x),
    Math.abs(v.y),
  );
  if (magnitude === 0) return 0;
  const a = u.x / magnitude,
    b = u.y / magnitude;
  const c = v.x / magnitude,
    d = v.y / magnitude;
  const uu = a * a + b * b,
    vv = c * c + d * d,
    uv = a * c + b * d;
  return magnitude * Math.sqrt((uu + vv + Math.hypot(uu - vv, 2 * uv)) / 2);
}

export function tessellateEllipse(ellipse: EllipseCutout, origin: Point) {
  const center = {
    x: ellipse.center.x - origin.x,
    y: ellipse.center.y - origin.y,
  };
  const { u, v } = ellipseVectors(ellipse);
  const positive = u.x * v.y,
    negative = u.y * v.x;
  const determinant = Math.abs(positive - negative);
  if (
    !Number.isFinite(ellipseLargestSemiaxis(ellipse)) ||
    !Number.isFinite(determinant) ||
    determinant <=
      8 * Number.EPSILON * (Math.abs(positive) + Math.abs(negative))
  )
    return null;

  const ring = directions.map(({ x, y }) => ({
    x: center.x + u.x * x + v.x * y,
    y: center.y + u.y * x + v.y * y,
  }));
  if (
    ring.some((point, index) => {
      const next = ring[(index + 1) % ring.length];
      return (
        !Number.isFinite(point.x) ||
        !Number.isFinite(point.y) ||
        (point.x === next.x && point.y === next.y)
      );
    })
  )
    return null;
  return { ring, areaDeficit: determinant * areaLoss };
}
