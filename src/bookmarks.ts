import {
  PDFDict,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFString,
  type PDFDocument,
  type PDFObject,
} from "pdf-lib";
import {
  readNamedDestinations,
  resolveDestinationArray,
} from "./pdf-destinations";

export type BookmarkTarget =
  | { kind: "page"; page: number }
  | { kind: "unavailable"; reason: string }
  | { kind: "group" };
export type Bookmark = {
  id: number;
  parent: number | null;
  depth: number;
  title: string;
  target: BookmarkTarget;
};
export type BookmarkInventory = { entries: Bookmark[]; warnings: string[] };

// Outline traversal and destination identity stay in PDF space. Display order
// belongs to the project; an excluded source page must never become another page.
export function readBookmarks(pdf: PDFDocument): BookmarkInventory {
  const entries: Bookmark[] = [],
    warnings = new Set<string>();
  const resolve = (v: PDFObject | undefined) =>
    v instanceof PDFRef ? pdf.context.lookup(v) : v;
  const root = resolve(pdf.catalog.get(PDFName.of("Outlines")));
  if (root === undefined) return { entries, warnings: [] };
  if (!(root instanceof PDFDict))
    return { entries, warnings: ["The PDF bookmark root is malformed."] };
  const pages = pdf.getPages(),
    pageRefs = new Map(pages.map((p, i) => [p.ref.toString(), i]));
  let destinations: ReturnType<typeof readNamedDestinations>;
  try {
    destinations = readNamedDestinations(pdf);
  } catch {
    warnings.add(
      "The PDF destination names are malformed; some bookmark targets cannot be resolved.",
    );
    destinations = {
      named: new Map(),
      legacy: new Map(),
      names: undefined,
      destTree: undefined,
      oldDests: undefined,
    };
  }
  const target = (dict: PDFDict): BookmarkTarget => {
    let raw = dict.get(PDFName.of("Dest"));
    const action = resolve(dict.get(PDFName.of("A")));
    if (raw !== undefined && action !== undefined)
      return {
        kind: "unavailable",
        reason: "Conflicting bookmark destinations",
      };
    if (action !== undefined) {
      if (!(action instanceof PDFDict))
        return { kind: "unavailable", reason: "Malformed bookmark action" };
      if (resolve(action.get(PDFName.of("S"))) !== PDFName.of("GoTo"))
        return {
          kind: "unavailable",
          reason: "External or unsupported action",
        };
      raw = action.get(PDFName.of("D"));
      if (action.has(PDFName.of("Next")))
        warnings.add(
          "Additional bookmark actions are not executed; navigation selects only the local target sheet.",
        );
      if (raw === undefined)
        return { kind: "unavailable", reason: "Missing bookmark destination" };
    }
    if (raw === undefined) return { kind: "group" };
    const destination = resolveDestinationArray(pdf, raw, destinations);
    const first = destination?.size() ? destination.get(0) : undefined;
    const page =
      first instanceof PDFRef
        ? pageRefs.get(first.toString())
        : first instanceof PDFNumber
          ? first.asNumber()
          : undefined;
    return page !== undefined &&
      Number.isInteger(page) &&
      page >= 0 &&
      page < pages.length
      ? { kind: "page", page }
      : { kind: "unavailable", reason: "Unresolved bookmark destination" };
  };
  const seen = new Set<PDFDict>();
  const stack: { raw: PDFObject; parent: number | null; depth: number }[] = [];
  const first = root.get(PDFName.of("First"));
  if (first) stack.push({ raw: first, parent: null, depth: 0 });
  while (stack.length) {
    const { raw, parent, depth } = stack.pop()!;
    const item = resolve(raw);
    if (!(item instanceof PDFDict) || seen.has(item)) {
      warnings.add(
        "A malformed or repeated bookmark branch was skipped. The displayed hierarchy may be incomplete.",
      );
      continue;
    }
    seen.add(item);
    const rawTitle = resolve(item.get(PDFName.of("Title")));
    const title =
      rawTitle instanceof PDFString || rawTitle instanceof PDFHexString
        ? rawTitle.decodeText()
        : "Untitled bookmark";
    if (!(rawTitle instanceof PDFString || rawTitle instanceof PDFHexString))
      warnings.add("Some bookmark titles are missing or malformed.");
    const id = entries.length;
    entries.push({ id, parent, depth, title, target: target(item) });
    const next = item.get(PDFName.of("Next")),
      child = item.get(PDFName.of("First"));
    if (next) stack.push({ raw: next, parent, depth });
    if (child) stack.push({ raw: child, parent: id, depth: depth + 1 });
  }
  return { entries, warnings: [...warnings] };
}
