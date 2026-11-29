import { nativeTextQuads } from "./text-markup";
import { readMeasure } from "./pdf-measure";
import { annotationInventory } from "./annotation-inventory";
import {
  PDFDocument,
  PDFDict,
  PDFArray,
  PDFName,
  PDFNumber,
  PDFString,
  PDFHexString,
  PDFRef,
  PDFBool,
  type PDFObject,
} from "pdf-lib";
import { markupSchema, type Project, type Markup, type Point } from "./model";
import type { AnnotationCoverage } from "./annotation-data";
import { sourceFingerprint } from "./digest";
function numeric(value: PDFObject | undefined, fallback?: number) {
  if (value === undefined && fallback !== undefined) return fallback;
  if (!(value instanceof PDFNumber) || !Number.isFinite(value.asNumber()))
    throw new Error("Malformed numeric annotation property.");
  return value.asNumber();
}
function values(value: PDFObject | undefined) {
  if (!(value instanceof PDFArray))
    throw new Error("Malformed annotation geometry.");
  return Array.from({ length: value.size() }, (_, i) =>
    numeric(value.lookup(i)),
  );
}
function text(value: PDFObject | undefined) {
  return value instanceof PDFString || value instanceof PDFHexString
    ? value.decodeText()
    : "";
}
function name(value: PDFObject | undefined) {
  return value instanceof PDFName ? value.asString() : "";
}
function color(value: PDFObject | undefined, optional = false) {
  if (value === undefined) return optional ? undefined : "#000000";
  const c = values(value);
  if (c.length === 0 && optional) return undefined;
  if (c.length !== 1 && c.length !== 3)
    throw new Error("Non-RGB annotation colors remain in the source PDF.");
  if (c.some((v) => v < 0 || v > 1))
    throw new Error("Invalid annotation color values.");
  const rgb = c.length === 1 ? [c[0], c[0], c[0]] : c;
  return (
    "#" +
    rgb
      .map((v) =>
        Math.round(v * 255)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}
function points(value: PDFObject | undefined): Point[] {
  const v = values(value);
  if (v.length % 2) throw new Error("Malformed annotation coordinate pairs.");
  return Array.from({ length: v.length / 2 }, (_, i) => ({
    x: v[2 * i],
    y: v[2 * i + 1],
  }));
}
function simpleAreaBoundary(points: Point[]) {
  const cross = (a: Point, b: Point, c: Point) =>
    (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const onSegment = (a: Point, b: Point, p: Point) =>
    cross(a, b, p) === 0 &&
    p.x >= Math.min(a.x, b.x) &&
    p.x <= Math.max(a.x, b.x) &&
    p.y >= Math.min(a.y, b.y) &&
    p.y <= Math.max(a.y, b.y);
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      b = points[(i + 1) % points.length];
    if (a.x === b.x && a.y === b.y) return false;
    for (let j = i + 2; j < points.length; j++) {
      if (i === 0 && j === points.length - 1) continue;
      const c = points[j],
        d = points[(j + 1) % points.length];
      if (
        (Math.sign(cross(a, b, c)) !== Math.sign(cross(a, b, d)) &&
          Math.sign(cross(c, d, a)) !== Math.sign(cross(c, d, b))) ||
        onSegment(a, b, c) ||
        onSegment(a, b, d) ||
        onSegment(c, d, a) ||
        onSegment(c, d, b)
      )
        return false;
    }
  }
  return (
    points.length >= 3 &&
    points.some((p) => cross(points[0], points[1], p) !== 0)
  );
}
export type NativeConversionOptions = {
  // PDF PolygonDimension does not distinguish area, perimeter or vendor quantities.
  polygonMeasurement?: "preserve" | "area" | "perimeter";
};
const dimensionIntents: Record<string, string> = {
  "/Line": "/LineDimension",
  "/PolyLine": "/PolyLineDimension",
  "/Polygon": "/PolygonDimension",
};
const lineEndings = new Set([
  "/None",
  "/Square",
  "/Circle",
  "/Diamond",
  "/OpenArrow",
  "/ClosedArrow",
  "/Butt",
  "/ROpenArrow",
  "/RClosedArrow",
  "/Slash",
]);
function measurementAppearance(
  dict: PDFDict,
  subtype: string,
  notes: string[],
) {
  const endings = dict.lookup(PDFName.of("LE"));
  if (endings !== undefined) {
    if (
      !(endings instanceof PDFArray) ||
      endings.size() !== 2 ||
      [0, 1].some((i) => !lineEndings.has(name(endings.lookup(i))))
    )
      throw new Error("Malformed measurement line endings.");
    if ([0, 1].some((i) => name(endings.lookup(i)) !== "/None"))
      notes.push(
        "Measurement line endings use OpenPlan's plain-line appearance after conversion.",
      );
  }
  if (subtype === "/Line") {
    for (const key of ["LL", "LLE", "LLO"]) {
      const value = numeric(dict.lookup(PDFName.of(key)), 0);
      if (key !== "LL" && value < 0)
        throw new Error(
          "Measurement leader offsets and extensions must be non-negative.",
        );
      if (
        key === "LLE" &&
        dict.has(PDFName.of(key)) &&
        !dict.has(PDFName.of("LL"))
      )
        throw new Error(
          "Measurement leader extensions require a leader length.",
        );
      if (value !== 0)
        notes.push(
          "Measurement endpoints are retained; offset leader lines use OpenPlan's direct-line appearance after conversion.",
        );
    }
    const cap = dict.lookup(PDFName.of("Cap"));
    if (cap !== undefined && !(cap instanceof PDFBool))
      throw new Error("Malformed measurement caption visibility.");
    const cp = dict.lookup(PDFName.of("CP"));
    if (cp !== undefined && !["/Inline", "/Top"].includes(name(cp)))
      throw new Error("Unsupported measurement caption position.");
    const co = dict.lookup(PDFName.of("CO"));
    if (co !== undefined && values(co).length !== 2)
      throw new Error("Malformed measurement caption offset.");
  }
  if (dict.has(PDFName.of("BE"))) {
    const effect = dict.lookup(PDFName.of("BE"));
    if (
      !(effect instanceof PDFDict) ||
      !["", "/S"].includes(name(effect.lookup(PDFName.of("S"))))
    )
      throw new Error("Cloud measurement borders remain in the source PDF.");
  }
  notes.push(
    "Converted measurements show recalculated decimal quantities; original captions remain in comments and source PDFs.",
  );
}
function convert(
  dict: PDFDict,
  page: number,
  id: string,
  userUnit: number,
  options: NativeConversionOptions,
): { markup: Markup; notes: string[] } {
  const flags = numeric(dict.lookup(PDFName.of("F")), 0);
  if (!Number.isInteger(flags) || (flags !== 0 && flags !== 4))
    throw new Error(
      "Annotations with visibility, locking or other special flags remain in the PDF.",
    );
  if (dict.has(PDFName.of("OC")))
    throw new Error("Native optional-content layers remain in the PDF.");
  if (dict.has(PDFName.of("ExData")))
    throw new Error(
      "Annotations with external or 3D measurement data remain in the PDF.",
    );
  if (dict.has(PDFName.of("RC")))
    throw new Error("Rich-text annotations remain in the source PDF.");
  const subtype = name(dict.lookup(PDFName.of("Subtype"))),
    intent = name(dict.lookup(PDFName.of("IT"))),
    hasMeasure = dict.has(PDFName.of("Measure")),
    isMeasurement =
      hasMeasure || Object.values(dimensionIntents).includes(intent);
  const notes: string[] = [];
  let calibration: Markup["calibration"];
  if (isMeasurement) {
    if (
      !dimensionIntents[subtype] ||
      (dict.has(PDFName.of("IT")) && intent !== dimensionIntents[subtype])
    )
      throw new Error(
        "Unsupported or conflicting native measurement intent remains in the PDF.",
      );
    if (
      subtype === "/Polygon" &&
      (!options.polygonMeasurement || options.polygonMeasurement === "preserve")
    )
      throw new Error(
        "Closed polygon measurements need an explicit area or perimeter choice; they remain in the PDF.",
      );
    if (hasMeasure) {
      const measure = dict.lookup(PDFName.of("Measure"));
      if (!(measure instanceof PDFDict))
        throw new Error("Malformed native measurement dictionary.");
      const parsed = readMeasure(measure);
      calibration = { kind: "imported", scale: parsed.scale };
      if (parsed.displayNormalized)
        notes.push(
          `Native measurement formatting is normalized to decimal ${parsed.scale.unit} units; original formatting remains in the source PDF.`,
        );
    } else {
      calibration = { kind: "imported", scale: null };
      notes.push(
        "A dimension without an explicit measurement dictionary was imported uncalibrated; assign its scale before using quantities.",
      );
    }
    measurementAppearance(dict, subtype, notes);
  }
  let kind: Markup["kind"];
  let geometry: Point[];
  const textKinds: Record<string, Markup["kind"]> = {
    "/Highlight": "text-highlight",
    "/Underline": "underline",
    "/StrikeOut": "strikeout",
    "/Squiggly": "squiggle",
  };
  if (textKinds[subtype]) {
    kind = textKinds[subtype];
    geometry = nativeTextQuads(points(dict.lookup(PDFName.of("QuadPoints"))));
    const rect = values(dict.lookup(PDFName.of("Rect")));
    if (
      rect.length !== 4 ||
      geometry.some(
        (p) =>
          p.x < Math.min(rect[0], rect[2]) ||
          p.x > Math.max(rect[0], rect[2]) ||
          p.y < Math.min(rect[1], rect[3]) ||
          p.y > Math.max(rect[1], rect[3]),
      )
    )
      throw new Error(
        "Text quadrilaterals outside the annotation rectangle remain in the PDF.",
      );
    notes.push(
      "Text annotation quadrilaterals are retained; borders and custom appearances use OpenPlan's text-markup appearance after conversion.",
    );
  } else if (subtype === "/Line") {
    geometry = points(dict.lookup(PDFName.of("L")));
    kind = isMeasurement ? "length" : "line";
    const endings = dict.lookup(PDFName.of("LE"));
    if (endings && !isMeasurement) {
      if (!(endings instanceof PDFArray) || endings.size() !== 2)
        throw new Error("Malformed line endings.");
      const start = name(endings.lookup(0)),
        end = name(endings.lookup(1));
      if (start !== "/None" || !["/None", "/OpenArrow"].includes(end))
        throw new Error("This line-ending style is not converted yet.");
      if (end === "/OpenArrow") kind = "arrow";
    }
  } else if (subtype === "/Square" || subtype === "/Circle") {
    const rect = values(dict.lookup(PDFName.of("Rect")));
    if (rect.length !== 4) throw new Error("Malformed annotation rectangle.");
    let [x0, y0, x1, y1] = rect;
    [x0, x1] = [Math.min(x0, x1), Math.max(x0, x1)];
    [y0, y1] = [Math.min(y0, y1), Math.max(y0, y1)];
    const differences = dict.lookup(PDFName.of("RD"));
    if (differences) {
      const d = values(differences);
      if (d.length !== 4 || d.some((v) => v < 0))
        throw new Error("Malformed rectangle differences.");
      x0 += d[0];
      y0 += d[1];
      x1 -= d[2];
      y1 -= d[3];
      if (x1 < x0 || y1 < y0)
        throw new Error("Rectangle differences exceed its bounds.");
    }
    geometry = [
      { x: x0, y: y0 },
      { x: x1, y: y1 },
    ];
    kind = subtype === "/Circle" ? "ellipse" : "rectangle";
    const effect = dict.lookup(PDFName.of("BE"));
    if (
      effect instanceof PDFDict &&
      name(effect.lookup(PDFName.of("S"))) === "/C"
    ) {
      if (kind === "ellipse")
        throw new Error("Cloud ellipses are not converted yet.");
      kind = "cloud";
    }
  } else if (subtype === "/Polygon" || subtype === "/PolyLine") {
    geometry = points(dict.lookup(PDFName.of("Vertices")));
    kind = isMeasurement
      ? subtype === "/Polygon"
        ? (options.polygonMeasurement as "area" | "perimeter")
        : "polyline"
      : subtype === "/Polygon"
        ? "polygon"
        : "path";
    if (
      isMeasurement &&
      geometry.length > 3 &&
      geometry[0].x === geometry.at(-1)!.x &&
      geometry[0].y === geometry.at(-1)!.y
    ) {
      geometry.pop();
      if (subtype === "/PolyLine") kind = "perimeter";
    }
    if (dict.has(PDFName.of("LE")) && !isMeasurement)
      throw new Error("Polyline endings remain in the source PDF.");
  } else if (subtype === "/Ink") {
    const ink = dict.lookup(PDFName.of("InkList"));
    if (!(ink instanceof PDFArray) || ink.size() !== 1)
      throw new Error("Multi-stroke ink remains in the source PDF.");
    geometry = points(ink.lookup(0));
    kind = "pen";
  } else
    throw new Error(
      `${subtype.slice(1) || "Unknown"} annotations remain in the source PDF.`,
    );
  if (kind === "area" && !simpleAreaBoundary(geometry))
    throw new Error(
      "Area measurements with crossing, repeated or degenerate boundaries remain in the source PDF; cutouts are not converted.",
    );
  let width = 1,
    dash: number[] = [];
  const border = dict.lookup(PDFName.of("BS"));
  if (border) {
    if (!(border instanceof PDFDict))
      throw new Error("Malformed border style.");
    const style = name(border.lookup(PDFName.of("S"))) || "/S";
    if (!["/S", "/D"].includes(style))
      throw new Error("Unsupported border style remains in the PDF.");
    width = numeric(border.lookup(PDFName.of("W")), 1);
    if (style === "/D")
      dash = border.has(PDFName.of("D"))
        ? values(border.lookup(PDFName.of("D")))
        : [3];
  } else {
    const raw = dict.lookup(PDFName.of("Border"));
    if (raw) {
      if (!(raw instanceof PDFArray) || raw.size() < 3)
        throw new Error("Malformed annotation border.");
      if (numeric(raw.lookup(0)) !== 0 || numeric(raw.lookup(1)) !== 0)
        throw new Error("Rounded borders remain in the PDF.");
      width = numeric(raw.lookup(2));
      if (raw.size() > 3) dash = values(raw.lookup(3));
    }
  }
  let created = "";
  const date = dict.lookup(PDFName.of("CreationDate"));
  if (date instanceof PDFString || date instanceof PDFHexString) {
    try {
      created = date.decodeDate().toISOString();
    } catch {
      /* Original value remains in the source document. */
    }
  }
  const state = text(dict.lookup(PDFName.of("State")));
  if (
    state &&
    !["Accepted", "Rejected", "Completed", "Unmarked", "None"].includes(state)
  )
    throw new Error("Custom review states remain in the source PDF.");
  const status: Markup["status"] =
    state === "Accepted"
      ? "Accepted"
      : state === "Rejected"
        ? "Rejected"
        : state === "Completed"
          ? "Resolved"
          : "Open";
  const interior = color(dict.lookup(PDFName.of("IC")), true);
  return {
    notes,
    markup: markupSchema.parse({
      id,
      page,
      kind,
      points: geometry,
      color: color(dict.lookup(PDFName.of("C"))),
      width: width * userUnit,
      opacity: numeric(dict.lookup(PDFName.of("CA")), 1),
      fillColor: kind === "text-highlight" ? undefined : interior,
      // PolyLine IC fills its endings, never the enclosed path. Absent IC is transparent.
      fillOpacity:
        kind === "text-highlight" || (interior && subtype !== "/PolyLine")
          ? 1
          : 0,
      dash: dash.map((v) => v * userUnit),
      text: text(dict.lookup(PDFName.of("Contents"))),
      subject: text(dict.lookup(PDFName.of("Subj"))) || undefined,
      author: text(dict.lookup(PDFName.of("T"))),
      status,
      layer: "Imported PDF",
      created,
      depthMeters: 0,
      ...(calibration ? { calibration } : {}),
    }),
  };
}
export async function convertNativeAnnotations(
  source: Uint8Array,
  project: Project,
  options: NativeConversionOptions = {},
): Promise<{
  project: Project;
  coverage: AnnotationCoverage;
  converted: number;
}> {
  const pdf = await PDFDocument.load(source),
    digest = await sourceFingerprint(source);
  const next: Project = {
    ...project,
    markups: [...project.markups],
    annotationSources: [...project.annotationSources],
  };
  const known = new Set(
    project.annotationSources.map((s) => `${s.page}:${s.ref}`),
  );
  const reasons = new Map<string, string>();
  const conversionNotes = new Set<string>();
  let converted = 0;
  const inventory = annotationInventory(pdf);
  for (const page of new Set(inventory.entries.map((e) => e.page))) {
    const sheet = pdf.getPage(page);
    const entries = inventory.entries.filter((e) => e.page === page);
    let userUnit: number;
    try {
      userUnit = numeric(sheet.node.lookup(PDFName.of("UserUnit")), 1);
      if (userUnit <= 0) throw new Error("Invalid PDF UserUnit.");
    } catch {
      for (const entry of entries)
        reasons.set(
          `${page}:${entry.ref.toString()}`,
          "Invalid PDF UserUnit; native annotations remain in the PDF.",
        );
      continue;
    }
    const repliedTo = new Set(
      entries.flatMap((e) =>
        e.dict instanceof PDFDict
          ? [e.dict.get(PDFName.of("IRT"))?.toString()].filter(
              (v): v is string => !!v,
            )
          : [],
      ),
    );
    for (const entry of entries) {
      const identity = `${page}:${entry.ref.toString()}`;
      if (known.has(identity)) continue;
      try {
        if (!(entry.ref instanceof PDFRef) || !(entry.dict instanceof PDFDict))
          throw new Error("Unsupported annotation object remains in the PDF.");
        if (
          repliedTo.has(entry.ref.toString()) ||
          entry.dict.has(PDFName.of("IRT"))
        )
          throw new Error("Reply threads remain in the source PDF.");
        const { markup, notes } = convert(
          entry.dict,
          page,
          crypto.randomUUID(),
          userUnit,
          options,
        );
        const popup = entry.dict.get(PDFName.of("Popup"));
        const popupEntry =
          popup instanceof PDFRef
            ? entries.find((e) => e.ref.toString() === popup.toString())
            : undefined;
        if (
          popupEntry &&
          (!(popupEntry.dict instanceof PDFDict) ||
            name(popupEntry.dict.lookup(PDFName.of("Subtype"))) !== "/Popup" ||
            popupEntry.dict.get(PDFName.of("Parent"))?.toString() !==
              entry.ref.toString())
        )
          throw new Error(
            "Unresolved popup ownership remains in the source PDF.",
          );
        for (const note of notes) conversionNotes.add(note);
        next.markups.push(markup);
        next.annotationSources.push({
          page,
          ref: entry.ref.toString(),
          digest,
          scope: "document",
        });
        known.add(identity);
        converted++;
        if (popupEntry) {
          next.annotationSources.push({
            page,
            ref: popupEntry.ref.toString(),
            digest,
            scope: "document",
          });
          known.add(`${page}:${popupEntry.ref.toString()}`);
        }
      } catch (error) {
        reasons.set(
          identity,
          error instanceof Error
            ? error.message
            : "An unsupported annotation was preserved.",
        );
      }
    }
  }
  const preserved = inventory.entries.filter(
    (e) => !known.has(`${e.page}:${e.ref.toString()}`),
  ).length;
  return {
    project: next,
    converted,
    coverage: {
      editable: next.markups.length,
      preserved,
      incomplete: inventory.issues.length > 0,
      reasons: [
        ...inventory.issues,
        ...conversionNotes,
        ...new Set(
          [...reasons]
            .filter(([key]) => !known.has(key))
            .map(([, reason]) => reason),
        ),
      ],
    },
  };
}
