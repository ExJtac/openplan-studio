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
function convert(
  dict: PDFDict,
  page: number,
  id: string,
  userUnit: number,
): Markup {
  const flags = numeric(dict.lookup(PDFName.of("F")), 0);
  if (flags & ~4)
    throw new Error(
      "Annotations with visibility, locking or other special flags remain in the PDF.",
    );
  if (dict.has(PDFName.of("OC")))
    throw new Error("Native optional-content layers remain in the PDF.");
  if (
    dict.has(PDFName.of("Measure")) ||
    name(dict.lookup(PDFName.of("IT"))) === "/LineDimension"
  )
    throw new Error(
      "Native measurement scales are not converted yet; measurement annotations remain in the PDF.",
    );
  const subtype = name(dict.lookup(PDFName.of("Subtype")));
  let kind: Markup["kind"];
  let geometry: Point[];
  if (subtype === "/Line") {
    geometry = points(dict.lookup(PDFName.of("L")));
    kind = "line";
    const endings = dict.lookup(PDFName.of("LE"));
    if (endings) {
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
    kind = subtype === "/Polygon" ? "polygon" : "path";
    if (dict.has(PDFName.of("LE")))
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
  return markupSchema.parse({
    id,
    page,
    kind,
    points: geometry,
    color: color(dict.lookup(PDFName.of("C"))),
    width: width * userUnit,
    opacity: numeric(dict.lookup(PDFName.of("CA")), 1),
    fillColor: color(dict.lookup(PDFName.of("IC")), true),
    fillOpacity: 1,
    dash: dash.map((v) => v * userUnit),
    text: text(dict.lookup(PDFName.of("Contents"))),
    subject: text(dict.lookup(PDFName.of("Subj"))) || undefined,
    author: text(dict.lookup(PDFName.of("T"))),
    status,
    layer: "Imported PDF",
    created,
    depthMeters: 0,
  });
}
export async function convertNativeAnnotations(
  source: Uint8Array,
  project: Project,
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
        const markup = convert(entry.dict, page, crypto.randomUUID(), userUnit);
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
        ...new Set(
          [...reasons]
            .filter(([key]) => !known.has(key))
            .map(([, reason]) => reason),
        ),
      ],
    },
  };
}
