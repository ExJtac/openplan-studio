import type { CropBox, Point } from "../model";

export type SegmentArc = { midpoint: Point; halfSweep: number };
export type Arc = SegmentArc & {
  from: Point;
  to: Point;
  halfChord: Point;
  u: Point;
  v: Point;
};

const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
const magnitude = (p: Point) => Math.hypot(p.x, p.y);
const difference = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y });
const times = ({ x, y }: Point, factor: number) => ({
  x: x * factor,
  y: y * factor,
});

export function resolveArc(
  from: Point,
  to: Point,
  arc: SegmentArc,
): Arc | null {
  const { midpoint, halfSweep } = arc;
  if (!(halfSweep > 0 && halfSweep < Math.PI)) return null;
  const halfChord = times(difference(to, from), 0.5);
  const offset = difference(difference(midpoint, from), halfChord);
  const chordLength = magnitude(halfChord);
  const offsetLength = magnitude(offset);
  if (
    !chordLength ||
    !offsetLength ||
    Math.abs(
      cross(times(halfChord, 1 / chordLength), times(offset, 1 / offsetLength)),
    ) <=
      8 * Number.EPSILON
  )
    return null;
  const u = times(offset, 1 / (2 * Math.sin(halfSweep / 2) ** 2));
  const v = times(halfChord, 1 / Math.sin(halfSweep));
  if (![u.x, u.y, v.x, v.y, chordLength, offsetLength].every(Number.isFinite))
    return null;
  const resolved = { ...arc, from, to, halfChord, u, v };
  return arcExtrema(resolved).every(
    ({ x, y }) => Number.isFinite(x) && Number.isFinite(y),
  )
    ? resolved
    : null;
}

// The inscribed angle determines the sweep and the click's chord side chooses
// the bulge. No circumcenter subtraction is needed for shallow arcs.
export function fitArcThroughPoint(
  from: Point,
  through: Point,
  to: Point,
): SegmentArc | null {
  const a = difference(from, through);
  const b = difference(to, through);
  const chord = difference(to, from);
  const [aLength, bLength, chordLength] = [a, b, chord].map(magnitude);
  if (!aLength || !bLength || !chordLength) return null;
  const ua = times(a, 1 / aLength);
  const ub = times(b, 1 / bLength);
  const area = cross(ua, ub);
  if (Math.abs(area) <= 8 * Number.EPSILON) return null;
  const halfSweep = Math.atan2(Math.abs(area), -dot(ua, ub));
  const bulge = (Math.sign(area) * Math.tan(halfSweep / 2)) / 2;
  const midpoint = {
    x: from.x + (chord.x / 2 - chord.y * bulge),
    y: from.y + (chord.y / 2 + chord.x * bulge),
  };
  const arc = { midpoint, halfSweep };
  return resolveArc(from, to, arc) ? arc : null;
}

// Work relative to the authored start, with a cancellation-free cos(t)-cos(h).
function offsetAt(arc: Arc, angle: number): Point {
  if (angle === -arc.halfSweep) return { x: 0, y: 0 };
  if (angle === arc.halfSweep) return difference(arc.to, arc.from);
  if (angle === 0) return difference(arc.midpoint, arc.from);
  const cosineDifference =
    2 *
    Math.sin((arc.halfSweep + angle) / 2) *
    Math.sin((arc.halfSweep - angle) / 2);
  const sine = Math.sin(angle);
  return {
    x: arc.halfChord.x + arc.u.x * cosineDifference + arc.v.x * sine,
    y: arc.halfChord.y + arc.u.y * cosineDifference + arc.v.y * sine,
  };
}

type Axis = "x" | "y";
function monotoneAngles(arc: Arc, axis: Axis) {
  const { halfSweep: h, u, v } = arc;
  const phase = Math.atan2(v[axis], u[axis]);
  const angles = [-h];
  for (
    let turn = Math.ceil((-h - phase) / Math.PI);
    phase + turn * Math.PI < h;
    turn++
  ) {
    const angle = phase + turn * Math.PI;
    if (angle > -h) angles.push(angle);
  }
  angles.push(h);
  return angles;
}

// Exact axis extrema in the current coordinate frame, useful with an
// orthogonal viewport (including its swapped axes) as well as in PDF space.
export function arcExtrema(arc: Arc): Point[] {
  const interior = (axis: Axis) => monotoneAngles(arc, axis).slice(1, -1);
  return [
    arc.from,
    arc.to,
    ...[...interior("x"), ...interior("y")].map((angle) => {
      const p = offsetAt(arc, angle);
      return { x: arc.from.x + p.x, y: arc.from.y + p.y };
    }),
  ];
}

function meetsEdge(
  arc: Arc,
  axis: Axis,
  line: number,
  low: number,
  high: number,
) {
  const other = axis === "x" ? "y" : "x";
  const angles = monotoneAngles(arc, axis);
  for (let i = 1; i < angles.length; i++) {
    let left = angles[i - 1],
      right = angles[i];
    const a = offsetAt(arc, left)[axis],
      b = offsetAt(arc, right)[axis];
    const epsilon =
      16 * Number.EPSILON * Math.max(Math.abs(a), Math.abs(b), Math.abs(line));
    if (line < Math.min(a, b) - epsilon || line > Math.max(a, b) + epsilon)
      continue;
    if (Math.abs(line - a) <= epsilon) right = left;
    else if (Math.abs(line - b) <= epsilon) left = right;
    else {
      const rising = a < b;
      // The between-extrema span is monotone. Bisection also handles shallow
      // arcs without subtracting a large center when finding a box crossing.
      for (let step = 0; step < 53; step++) {
        const middle = (left + right) / 2;
        if (middle === left || middle === right) break;
        if (offsetAt(arc, middle)[axis] < line === rising) left = middle;
        else right = middle;
      }
    }
    const value = offsetAt(arc, (left + right) / 2)[other];
    const tolerance =
      16 *
      Number.EPSILON *
      Math.max(Math.abs(value), Math.abs(low), Math.abs(high));
    if (value >= low - tolerance && value <= high + tolerance) return true;
  }
  return false;
}

export function arcTouchesBox(arc: Arc, box: CropBox) {
  const l = box.x - arc.from.x,
    b = box.y - arc.from.y;
  const r = l + box.width,
    t = b + box.height;
  const end = difference(arc.to, arc.from);
  const inside = ({ x, y }: Point) => x >= l && x <= r && y >= b && y <= t;
  return (
    inside({ x: 0, y: 0 }) ||
    inside(end) ||
    meetsEdge(arc, "x", l, b, t) ||
    meetsEdge(arc, "x", r, b, t) ||
    meetsEdge(arc, "y", b, l, r) ||
    meetsEdge(arc, "y", t, l, r)
  );
}

export function arcInsideBox(arc: Arc, box: CropBox) {
  const l = box.x - arc.from.x,
    b = box.y - arc.from.y;
  const r = l + box.width,
    t = b + box.height;
  return (
    monotoneAngles(arc, "x").every((angle) => {
      const x = offsetAt(arc, angle).x;
      return x >= l && x <= r;
    }) &&
    monotoneAngles(arc, "y").every((angle) => {
      const y = offsetAt(arc, angle).y;
      return y >= b && y <= t;
    })
  );
}

const maxSpans = 8192;
const minAbsoluteAccuracyMeters = 0.00001;
const relativeAccuracy = 0.000001;

// On a convex conic span, the chord and the two endpoint tangents bound
// length below and above. Positive nonuniform scales preserve the bounds.
export function arcLength(arc: Arc, scaleX: number, scaleY: number) {
  const { u, v, halfSweep: h } = arc;
  const speed = (angle: number) =>
    Math.hypot(
      (v.x * Math.cos(angle) - u.x * Math.sin(angle)) * scaleX,
      (v.y * Math.cos(angle) - u.y * Math.sin(angle)) * scaleY,
    );
  for (let spans = 4; spans <= maxSpans; spans *= 2) {
    const halfStep = h / spans;
    const chordFactor = 2 * Math.sin(halfStep);
    const tangentFactor = Math.tan(halfStep);
    let chord = 0;
    let tangent = tangentFactor * (speed(-h) + speed(h));
    for (let i = 0; i < spans; i++) {
      chord += chordFactor * speed(-h + (2 * i + 1) * halfStep);
      if (i > 0) tangent += 2 * tangentFactor * speed(-h + 2 * i * halfStep);
    }
    if (!Number.isFinite(chord) || !Number.isFinite(tangent)) return null;
    const error = Math.abs(tangent - chord) / 2;
    if (error <= Math.max(minAbsoluteAccuracyMeters, relativeAccuracy * chord))
      return { meters: chord / 2 + tangent / 2, error };
  }
  return null;
}

export function arcSvgCommands(arc: Arc, project: (point: Point) => Point) {
  const zero = project({ x: 0, y: 0 });
  const u = difference(project(arc.u), zero);
  const v = difference(project(arc.v), zero);
  const size = Math.max(
    Math.abs(u.x),
    Math.abs(u.y),
    Math.abs(v.x),
    Math.abs(v.y),
  );
  if (!size || !Number.isFinite(size)) return null;
  const a = times(u, 1 / size),
    b = times(v, 1 / size);
  const xx = a.x ** 2 + b.x ** 2,
    yy = a.y ** 2 + b.y ** 2;
  const xy = a.x * a.y + b.x * b.y;
  const major = Math.sqrt((xx + yy + Math.hypot(xx - yy, 2 * xy)) / 2);
  const determinant = cross(a, b);
  const rx = size * major,
    ry = size * (Math.abs(determinant) / major);
  if (!ry || !Number.isFinite(rx) || !Number.isFinite(ry)) return null;
  const rotation = (Math.atan2(2 * xy, xx - yy) * 90) / Math.PI;
  const sweep = determinant > 0 ? 1 : 0;
  const m = project(arc.midpoint),
    end = project(arc.to);
  // Splitting at the authored midpoint makes both branches <180 degrees.
  const command = `A ${rx} ${ry} ${rotation} 0 ${sweep}`;
  return `${command} ${m.x},${m.y} ${command} ${end.x},${end.y}`;
}
