import {
  calibrationDescription,
  isRadialMeasurementKind,
  label,
  markupScale,
  measurementKinds,
  type Markup,
  type Point,
  type Scale,
} from "../model";

export type ReadoutLine = { name: string; value: string };
/** A transient pointer-side readout; `at` is a PDF user-space point. */
export type CursorReadout = { at: Point; lines: ReadoutLine[] };

const totalNames: Partial<Record<Markup["kind"], string>> = {
  polyline: "Total",
  perimeter: "Perimeter",
  area: "Area",
  volume: "Volume",
  "wall-area": "Wall area",
};
const enclosing = new Set<Markup["kind"]>(["area", "volume", "perimeter"]);

/**
 * Lines shown beside the pointer while a measurement is being drafted.
 *
 * `preview` is the draft with the transient hover point appended and its
 * calibration already resolved, so every value uses the same scale and display
 * precision the placed markup would. Nothing here is persisted.
 */
export function liveReadout(preview: Markup, pageScale?: Scale): ReadoutLine[] {
  const { kind, points } = preview;
  if (!measurementKinds.has(kind) || kind === "count" || points.length < 2)
    return [];
  // Angles without a scale are measured on the raw drawing geometry.
  if (kind === "angle")
    return points.length < 3
      ? []
      : [{ name: "Angle", value: label(preview, pageScale) }];
  if (!markupScale(preview, pageScale))
    return [
      { name: "Scale", value: calibrationDescription(preview, pageScale) },
    ];
  if (isRadialMeasurementKind(kind))
    return [
      {
        name: kind === "radius" ? "Radius" : "Diameter",
        value: label(preview, pageScale),
      },
    ];
  const segment = label(
    { ...preview, kind: "length", points: points.slice(-2) },
    pageScale,
  );
  if (kind === "length") return [{ name: "Length", value: segment }];
  const lines = [{ name: "Segment", value: segment }];
  if (points.length > 2 || !enclosing.has(kind))
    lines.push({ name: totalNames[kind]!, value: label(preview, pageScale) });
  if (points.length > 2)
    lines.push({
      name: "Angle",
      value: label(
        { ...preview, kind: "angle", points: points.slice(-3) },
        pageScale,
      ),
    });
  return lines;
}
