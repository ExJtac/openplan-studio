import {
  PDFDict,
  PDFHexString,
  PDFName,
  PDFRef,
  PDFString,
  type PDFDocument,
  type PDFObject,
} from "pdf-lib";
import {
  createTargetReader,
  type NavigationTarget,
} from "./navigation/targets";
export type BookmarkTarget = NavigationTarget;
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
export function readOutline(
  pdf: PDFDocument,
  readTarget?: ReturnType<typeof createTargetReader>,
) {
  const entries: Bookmark[] = [],
    warnings = new Set<string>(),
    nodes = new Map<number, { dict: PDFDict; ref: PDFRef | null }>();
  let complete = true;
  const resolve = (v: PDFObject | undefined) =>
    v instanceof PDFRef ? pdf.context.lookup(v) : v;
  const root = resolve(pdf.catalog.get(PDFName.of("Outlines")));
  if (root === undefined)
    return { entries, warnings: [], nodes, complete, root: null };
  if (!(root instanceof PDFDict))
    return {
      entries,
      warnings: ["The PDF bookmark root is malformed."],
      nodes,
      complete: false,
      root: null,
    };
  const target = readTarget ?? createTargetReader(pdf, warnings);
  const seen = new Set<PDFDict>();
  const stack: { raw: PDFObject; parent: number | null; depth: number }[] = [];
  const first = root.get(PDFName.of("First"));
  if (first) stack.push({ raw: first, parent: null, depth: 0 });
  while (stack.length) {
    const { raw, parent, depth } = stack.pop()!;
    const item = resolve(raw);
    if (!(item instanceof PDFDict) || seen.has(item)) {
      complete = false;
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
    // Direct dictionaries are retained here; only the editing owner registers them.
    nodes.set(id, { dict: item, ref: raw instanceof PDFRef ? raw : null });
    entries.push({ id, parent, depth, title, target: target(item) });
    const next = item.get(PDFName.of("Next")),
      child = item.get(PDFName.of("First"));
    if (next) stack.push({ raw: next, parent, depth });
    if (child) stack.push({ raw: child, parent: id, depth: depth + 1 });
  }
  const lastChildren = new Map<number | null, PDFDict>();
  for (const entry of entries)
    lastChildren.set(entry.parent, nodes.get(entry.id)!.dict);
  for (const [id, dict] of [
    [null, root],
    ...[...nodes].map(([id, node]) => [id, node.dict]),
  ] as [number | null, PDFDict][]) {
    const last = dict.get(PDFName.of("Last"));
    if (last && resolve(last) !== lastChildren.get(id)) {
      complete = false;
      warnings.add(
        "A malformed or repeated bookmark branch was skipped. The displayed hierarchy may be incomplete.",
      );
    }
  }
  return { entries, warnings: [...warnings], nodes, complete, root };
}

export function readBookmarks(
  pdf: PDFDocument,
  readTarget?: ReturnType<typeof createTargetReader>,
): BookmarkInventory {
  const { entries, warnings } = readOutline(pdf, readTarget);
  return { entries, warnings };
}
