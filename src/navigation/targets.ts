import { externalURL } from "../../electron/external-url.mjs";
import {
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFNull,
  PDFNumber,
  PDFRef,
  PDFString,
  type PDFDocument,
  type PDFObject,
} from "pdf-lib";
import {
  readNamedDestinations,
  resolveDestinationArray,
} from "../pdf-destinations";

export type DestinationView =
  | {
      kind: "XYZ";
      left: number | null;
      top: number | null;
      zoom: number | null;
    }
  | { kind: "Fit" | "FitB" }
  | { kind: "FitH" | "FitBH"; top: number | null }
  | { kind: "FitV" | "FitBV"; left: number | null }
  | { kind: "FitR"; left: number; bottom: number; right: number; top: number };
export type PageDestination = {
  kind: "page";
  page: number;
  view: DestinationView;
};
type DestinationDefinitions = ReturnType<typeof readNamedDestinations>;

export type NavigationTarget =
  | {
      kind: "page";
      page: number;
      view: DestinationView | null;
      warning?: string;
    }
  | { kind: "uri"; url: string }
  | { kind: "unavailable"; reason: string }
  | { kind: "group" };

/** Preserve PDF name/byte identity and interpret destination operands once for
 * outlines and page links. No action execution is delegated to PDF content. */
export function createTargetReader(
  pdf: PDFDocument,
  warnings: Set<string>,
  definitions: DestinationDefinitions | null | undefined = undefined,
) {
  const resolve = (value: PDFObject | undefined) =>
    value instanceof PDFRef ? pdf.context.lookup(value) : value;
  const pages = new Map(
    pdf.getPages().map((page, i) => [page.ref.toString(), i]),
  );
  let definitionError = "";
  try {
    if (definitions === undefined) definitions = readNamedDestinations(pdf);
  } catch (error) {
    definitionError = error instanceof Error ? error.message : String(error);
    definitions = null;
    warnings.add(
      "The PDF destination names are malformed; some local targets cannot be resolved.",
    );
  }
  const names = definitions ?? { named: new Map(), legacy: new Map() };
  const destination = (raw: PDFObject | undefined): NavigationTarget => {
    const array = resolveDestinationArray(pdf, raw, names);
    const first = array?.size() ? array.get(0) : undefined;
    const page =
      first instanceof PDFRef
        ? pages.get(first.toString())
        : first instanceof PDFNumber
          ? first.asNumber()
          : undefined;
    if (
      page === undefined ||
      !Number.isInteger(page) ||
      page < 0 ||
      page >= pages.size
    )
      return { kind: "unavailable", reason: "Unresolved local destination" };
    const invalid = (): NavigationTarget => ({
      kind: "page",
      page,
      view: null,
      warning:
        "Destination view is malformed or unsupported; only its sheet can be opened.",
    });
    if (!array || array.size() < 2) return invalid();
    const type = resolve(array.get(1));
    if (!(type instanceof PDFName)) return invalid();
    const kind = type.decodeText();
    const operand = (index: number): number | null | undefined => {
      const value =
        index < array.size() ? resolve(array.get(index)) : undefined;
      if (value === PDFNull) return null;
      return value instanceof PDFNumber && Number.isFinite(value.asNumber())
        ? value.asNumber()
        : undefined;
    };
    let view: DestinationView;
    if ((kind === "Fit" || kind === "FitB") && array.size() === 2)
      view = { kind };
    else if (kind === "XYZ" && array.size() === 5) {
      const left = operand(2),
        top = operand(3),
        zoom = operand(4);
      if (
        left === undefined ||
        top === undefined ||
        zoom === undefined ||
        (zoom !== null && zoom < 0)
      )
        return invalid();
      view = { kind, left, top, zoom: zoom === 0 ? null : zoom };
    } else if ((kind === "FitH" || kind === "FitBH") && array.size() === 3) {
      const top = operand(2);
      if (top === undefined) return invalid();
      view = { kind, top };
    } else if ((kind === "FitV" || kind === "FitBV") && array.size() === 3) {
      const left = operand(2);
      if (left === undefined) return invalid();
      view = { kind, left };
    } else if (kind === "FitR" && array.size() === 6) {
      const left = operand(2),
        bottom = operand(3),
        right = operand(4),
        top = operand(5);
      if (
        [left, bottom, right, top].some((v) => typeof v !== "number") ||
        right! <= left! ||
        top! <= bottom!
      )
        return invalid();
      view = { kind, left: left!, bottom: bottom!, right: right!, top: top! };
    } else return invalid();
    return { kind: "page", page, view };
  };
  const target = (dict: PDFDict): NavigationTarget => {
    let raw = dict.get(PDFName.of("Dest"));
    const action = resolve(dict.get(PDFName.of("A")));
    if (raw !== undefined && action !== undefined)
      return { kind: "unavailable", reason: "Conflicting local destinations" };
    if (action !== undefined) {
      if (!(action instanceof PDFDict))
        return { kind: "unavailable", reason: "Malformed PDF action" };
      if (action.has(PDFName.of("Next")))
        warnings.add(
          "Additional PDF actions are not executed; only the primary destination is followed.",
        );
      if (resolve(action.get(PDFName.of("S"))) === PDFName.of("URI")) {
        const uri = resolve(action.get(PDFName.of("URI")));
        try {
          if (!(uri instanceof PDFString || uri instanceof PDFHexString))
            throw new Error("Malformed PDF URL");
          // Relative URLs require a catalog base; do not guess a filesystem or web base.
          return { kind: "uri", url: externalURL(uri.decodeText()) };
        } catch (error) {
          return {
            kind: "unavailable",
            reason: error instanceof Error ? error.message : String(error),
          };
        }
      }
      if (resolve(action.get(PDFName.of("S"))) !== PDFName.of("GoTo"))
        return {
          kind: "unavailable",
          reason: "External or unsupported action",
        };
      raw = action.get(PDFName.of("D"));
      if (raw === undefined)
        return { kind: "unavailable", reason: "Missing local destination" };
    }
    return raw === undefined ? { kind: "group" } : destination(raw);
  };
  return Object.assign(target, { destination, definitions, definitionError });
}
export type PageLink = {
  regions: { x: number; y: number }[][];
  id: number;
  label: string;
  rect: [number, number, number, number];
  target: NavigationTarget;
};
export function readPageLinks(
  pdf: PDFDocument,
  page: number,
  readTarget?: ReturnType<typeof createTargetReader>,
  warnings = new Set<string>(),
) {
  const target = readTarget ?? createTargetReader(pdf, warnings),
    links: PageLink[] = [];
  const annotations = pdf
    .getPage(page)
    .node.lookupMaybe(PDFName.of("Annots"), PDFArray);
  if (!annotations) return { links, warnings: [...warnings] };
  for (let i = 0; i < annotations.size(); i++) {
    const value = pdf.context.lookup(annotations.get(i));
    if (
      !(value instanceof PDFDict) ||
      value.lookup(PDFName.of("Subtype")) !== PDFName.of("Link")
    )
      continue;
    const flags = value.lookup(PDFName.of("F"));
    if (flags instanceof PDFNumber && flags.asNumber() & (1 | 2 | 32)) continue;
    if (value.has(PDFName.of("OC"))) {
      warnings.add(
        "Links controlled by optional-content visibility are not activated yet.",
      );
      continue;
    }
    if (flags instanceof PDFNumber && flags.asNumber() & (8 | 16)) {
      warnings.add(
        "Links with fixed zoom or rotation flags are not activated yet.",
      );
      continue;
    }
    const rect = value.lookup(PDFName.of("Rect"));
    if (!(rect instanceof PDFArray) || rect.size() !== 4) {
      warnings.add("A link has no valid rectangle.");
      continue;
    }
    const coordinates = rect
      .asArray()
      .map((v) => pdf.context.lookup(v))
      .map((v) => (v instanceof PDFNumber ? v.asNumber() : NaN));
    if (!coordinates.every(Number.isFinite)) {
      warnings.add("A link has no valid rectangle.");
      continue;
    }
    const [x1, y1, x2, y2] = coordinates,
      bounds: PageLink["rect"] = [
        Math.min(x1, x2),
        Math.min(y1, y2),
        Math.max(x1, x2),
        Math.max(y1, y2),
      ];
    if (bounds[0] === bounds[2] || bounds[1] === bounds[3]) continue;
    let regions = [
      [
        { x: bounds[0], y: bounds[1] },
        { x: bounds[2], y: bounds[1] },
        { x: bounds[2], y: bounds[3] },
        { x: bounds[0], y: bounds[3] },
      ],
    ];
    const quad = value.lookup(PDFName.of("QuadPoints"));
    if (quad !== undefined) {
      const numbers =
        quad instanceof PDFArray
          ? quad
              .asArray()
              .map((v) => pdf.context.lookup(v))
              .map((v) => (v instanceof PDFNumber ? v.asNumber() : NaN))
          : [];
      const parsed: typeof regions = [];
      let valid =
        numbers.length > 0 &&
        numbers.length % 8 === 0 &&
        numbers.every(Number.isFinite);
      for (let i = 0; valid && i < numbers.length; i += 8) {
        const points = Array.from({ length: 4 }, (_, j) => ({
          x: numbers[i + j * 2],
          y: numbers[i + j * 2 + 1],
        }));
        const center = {
          x: points.reduce((s, p) => s + p.x, 0) / 4,
          y: points.reduce((s, p) => s + p.y, 0) / 4,
        };
        points.sort(
          (a, b) =>
            Math.atan2(a.y - center.y, a.x - center.x) -
            Math.atan2(b.y - center.y, b.x - center.x),
        );
        const crosses = points.map((a, j) => {
          const b = points[(j + 1) % 4],
            c = points[(j + 2) % 4];
          return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
        });
        valid =
          points.every(
            (p) =>
              p.x >= bounds[0] &&
              p.x <= bounds[2] &&
              p.y >= bounds[1] &&
              p.y <= bounds[3],
          ) && crosses.every((v) => v > 0);
        if (valid) parsed.push(points);
      }
      if (valid) regions = parsed;
      else
        warnings.add(
          "A link has invalid quadrilaterals; its rectangle is used instead.",
        );
    }
    const label = value.lookup(PDFName.of("Contents"));
    links.push({
      id: i,
      label:
        label instanceof PDFString || label instanceof PDFHexString
          ? label.decodeText()
          : `Drawing link ${i + 1}`,
      rect: bounds,
      regions,
      target: target(value),
    });
  }
  return { links, warnings: [...warnings] };
}
