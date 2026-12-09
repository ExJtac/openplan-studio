import { z } from "zod";
import type { Point } from "../model";

// Degrees counterclockwise from positive PDF X to the reading direction of a
// point Text note. A note without an angle reads upright in the shown sheet,
// whatever the sheet's rotation.
export const textAngleSchema = z.number().gte(0).lt(360);
const quarterTolerance = 1e-9;

// Turning a note and turning it back leaves rounding in the last places, so a
// direction along a PDF axis within that rounding is stored exactly.
export function normalizeTextAngle(degrees: number) {
  const turned = ((degrees % 360) + 360) % 360;
  const quarter = Math.round(turned / 90) * 90;
  return Math.abs(turned - quarter) < quarterTolerance ? quarter % 360 : turned;
}

function directionAngle(from: Point, to: Point) {
  return normalizeTextAngle(
    (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI,
  );
}

const sameAngle = (a: number, b: number) => {
  const apart = Math.abs(a - b);
  return Math.min(apart, 360 - apart) < quarterTolerance;
};

// The stored angle after a similarity map of the sheet. A map that does not
// turn the note keeps the stored number, so moving a note never drifts it.
export function mapTextAngle(angle: number, map: (point: Point) => Point) {
  const radians = (angle * Math.PI) / 180;
  const next = directionAngle(
    map({ x: 0, y: 0 }),
    map({ x: Math.cos(radians), y: Math.sin(radians) }),
  );
  return sameAngle(next, angle) ? angle : next;
}

// The PDF direction that reads left to right in a view whose matrix takes PDF
// points to the shown sheet.
export function uprightTextAngle(viewTransform: number[]) {
  const [a, b, c, d] = viewTransform;
  // The inverse of the matrix's turning part, applied to the view's X axis.
  const determinant = a * d - b * c;
  return directionAngle(
    { x: 0, y: 0 },
    { x: d / determinant, y: -b / determinant },
  );
}

// The angle a note stores after one map of the sheet in the given view. A note
// that ends upright in that view stores none.
export function turnedTextAngle(
  angle: number | undefined,
  map: (point: Point) => Point,
  viewTransform: number[],
) {
  const upright = uprightTextAngle(viewTransform);
  const next = mapTextAngle(angle ?? upright, map);
  return sameAngle(next, upright) ? undefined : next;
}

// Degrees clockwise on screen from the view's X axis to the reading direction,
// as an SVG rotation uses them.
export function textViewTurn(
  anchor: Point,
  angle: number,
  projectPoint: (point: Point) => Point,
) {
  const radians = (angle * Math.PI) / 180;
  const from = projectPoint(anchor),
    to = projectPoint({
      x: anchor.x + Math.cos(radians),
      y: anchor.y + Math.sin(radians),
    });
  return (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI;
}

export function hasTextAngle(markup: unknown) {
  return (
    !!markup &&
    typeof markup === "object" &&
    "textAngle" in markup &&
    markup.textAngle !== undefined
  );
}
