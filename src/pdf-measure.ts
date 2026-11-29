import {
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFString,
  type PDFContext,
  type PDFObject,
} from "pdf-lib";
import { scaleSchema, units, type Scale, type Unit } from "./model";
// ISO 32000-1 Tables 261–263. X/Y start in default user-space units;
// D starts in X units, A in X units squared, and CYX converts Y units to X units.
export function measureDictionary(context: PDFContext, scale: Scale): PDFDict {
  const x = scale.metersPerPoint / units[scale.unit],
    y = (scale.metersPerPointY ?? scale.metersPerPoint) / units[scale.unit];
  const format = (unit: string, value: number) => ({
    Type: "NumberFormat",
    U: PDFHexString.fromText(unit),
    C: value,
    F: "D",
    D: 100,
  });
  return context.obj({
    Type: "Measure",
    Subtype: "RL",
    R: PDFHexString.fromText(
      x === y
        ? `1 PDF unit = ${x} ${scale.unit}`
        : `X: 1 PDF unit = ${x} ${scale.unit}; Y: 1 PDF unit = ${y} ${scale.unit}`,
    ),
    X: [format(scale.unit, x)],
    ...(x !== y ? { Y: [format(scale.unit, y)], CYX: 1 } : {}),
    D: [format(scale.unit, 1)],
    A: [format(scale.unit + "²", 1)],
  });
}
const lengths: Record<string, number> = {
  ft: 0.3048,
  foot: 0.3048,
  feet: 0.3048,
  "'": 0.3048,
  in: 0.0254,
  inch: 0.0254,
  inches: 0.0254,
  '"': 0.0254,
  m: 1,
  meter: 1,
  meters: 1,
  metre: 1,
  metres: 1,
  mm: 0.001,
  millimeter: 0.001,
  millimeters: 0.001,
  millimetre: 0.001,
  millimetres: 0.001,
  cm: 0.01,
  km: 1000,
  yd: 0.9144,
  yard: 0.9144,
  yards: 0.9144,
  mi: 1609.344,
  mile: 1609.344,
  miles: 1609.344,
};
function unitMeters(label: string, dimension: 1 | 2) {
  const normalized = label
    .trim()
    .toLowerCase()
    .replaceAll("′", "'")
    .replaceAll("″", '"');
  if (dimension === 1) return lengths[normalized];
  if (["acre", "acres", "ac"].includes(normalized)) return 4046.8564224;
  if (["ha", "hectare", "hectares"].includes(normalized)) return 10000;
  const base = normalized
    .replace(/^(sq\.?\s*|square\s+)/, "")
    .replace(/(\^?2|²)$/, " ")
    .trim();
  return base !== normalized && lengths[base] ? lengths[base] ** 2 : undefined;
}
function string(value: PDFObject | undefined) {
  if (!(value instanceof PDFString || value instanceof PDFHexString))
    throw new Error("Missing measurement unit or ratio text.");
  return value.decodeText();
}
function positive(value: PDFObject | undefined) {
  if (
    !(value instanceof PDFNumber) ||
    !Number.isFinite(value.asNumber()) ||
    value.asNumber() <= 0
  )
    throw new Error(
      "Measurement conversion factors must be finite and positive.",
    );
  return value.asNumber();
}
const close = (a: number, b: number) =>
  Math.abs(a - b) <= 1e-6 * Math.max(Math.abs(a), Math.abs(b));
function formats(
  value: PDFObject | undefined,
  dimension: 1 | 2,
  initialMeters?: number,
) {
  if (!(value instanceof PDFArray) || !value.size())
    throw new Error("Missing measurement number-format array.");
  let previous = initialMeters;
  const rows = [];
  for (let i = 0; i < value.size(); i++) {
    const dict = value.lookup(i);
    if (!(dict instanceof PDFDict))
      throw new Error("Malformed measurement number format.");
    const label = string(dict.lookup(PDFName.of("U"))),
      meters = unitMeters(label, dimension),
      factor = positive(dict.lookup(PDFName.of("C")));
    if (!meters) throw new Error(`Unsupported measurement unit: ${label}`);
    if (previous !== undefined && !close(meters * factor, previous))
      throw new Error(
        "Measurement unit labels and conversion factors are inconsistent.",
      );
    if (i > 0 && meters >= previous!)
      throw new Error("Compound measurement units must decrease in size.");
    const style = dict.lookup(PDFName.of("F")),
      precision = dict.lookup(PDFName.of("D"));
    const customFormat =
      (style !== undefined &&
        (!(style instanceof PDFName) || style.asString() !== "/D")) ||
      (precision !== undefined &&
        (!(precision instanceof PDFNumber) || precision.asNumber() !== 100)) ||
      ["FD", "RT", "RD", "PS", "SS", "O"].some((key) =>
        dict.has(PDFName.of(key)),
      );
    rows.push({ label, meters, factor, customFormat });
    previous = meters;
  }
  return rows;
}
export function readMeasure(dict: PDFDict): { scale: Scale; notes: string[] } {
  const subtype = dict.lookup(PDFName.of("Subtype"));
  if (
    subtype !== undefined &&
    (!(subtype instanceof PDFName) || subtype.asString() !== "/RL")
  )
    throw new Error(
      "Only rectilinear PDF viewport scales are currently editable.",
    );
  const label = string(dict.lookup(PDFName.of("R")));
  const x = formats(dict.lookup(PDFName.of("X")), 1),
    rawY = dict.lookup(PDFName.of("Y"));
  const y = rawY === undefined ? x : formats(rawY, 1);
  if (
    rawY !== undefined &&
    !close(positive(dict.lookup(PDFName.of("CYX"))) * x[0].meters, y[0].meters)
  )
    throw new Error("Y-to-X unit conversion is missing or inconsistent.");
  const d = formats(dict.lookup(PDFName.of("D")), 1, x[0].meters),
    a = formats(dict.lookup(PDFName.of("A")), 2, x[0].meters ** 2);
  const unit: Unit =
    (Object.entries(units).find(
      ([, meters]) => meters === d[0].meters,
    )?.[0] as Unit) ?? (x[0].meters === 0.3048 ? "ft" : "m");
  const metersPerPoint = x[0].factor * x[0].meters,
    metersPerPointY = y[0].factor * y[0].meters;
  const scale = scaleSchema.parse({
    metersPerPoint,
    ...(metersPerPointY !== metersPerPoint ? { metersPerPointY } : {}),
    unit,
    label,
  });
  const notes =
    [...x, ...y, ...d, ...a].some((f) => f.customFormat) ||
    dict.has(PDFName.of("T")) ||
    dict.has(PDFName.of("S")) ||
    x.length > 1 ||
    y.length > 1 ||
    d.length > 1 ||
    a.length > 1 ||
    d[0].label !== unit ||
    !close(a[0].meters, units[unit] ** 2)
      ? [
          `Viewport measurements display in decimal ${unit} units; original PDF unit formatting is retained unless the scale is edited.`,
        ]
      : [];
  return { scale, notes };
}
