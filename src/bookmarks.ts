import {
  PDFArray,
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
  createTargetReader,
  type NavigationTarget,
} from "./navigation/targets";
import type { NamedDestinationInventory } from "./navigation/named-destinations";
import type { CSSProperties } from "react";

export type BookmarkTarget = NavigationTarget;
export type BookmarkStyle = {
  color: [number, number, number] | null;
  bold: boolean;
  italic: boolean;
};
export type Bookmark = {
  id: number;
  parent: number | null;
  depth: number;
  title: string;
  target: BookmarkTarget;
  style?: BookmarkStyle;
};
export type BookmarkInventory = {
  entries: Bookmark[];
  warnings: string[];
  complete?: boolean;
  destinations?: NamedDestinationInventory;
};

const colorKey = PDFName.of("C");
const flagsKey = PDFName.of("F");

function readStyle(dict: PDFDict): BookmarkStyle | undefined {
  if (!dict.has(colorKey) && !dict.has(flagsKey)) return undefined;
  const color = dict.lookup(colorKey);
  const channels =
    color instanceof PDFArray
      ? color.asArray().map((value) => dict.context.lookup(value))
      : [];
  const rgb = channels.map((value) =>
    value instanceof PDFNumber ? value.asNumber() : NaN,
  );
  const value = dict.lookup(flagsKey);
  const flags = value instanceof PDFNumber ? value.asNumber() : 0;
  return {
    color:
      rgb.length === 3 && rgb.every((channel) => channel >= 0 && channel <= 1)
        ? [rgb[0], rgb[1], rgb[2]]
        : null,
    bold: Number.isSafeInteger(flags) && Boolean(flags & 2),
    italic: Number.isSafeInteger(flags) && Boolean(flags & 1),
  };
}

export function setBookmarkStyle(dict: PDFDict, patch: Partial<BookmarkStyle>) {
  if (patch.color === null) dict.delete(colorKey);
  else if (patch.color) {
    if (patch.color.length !== 3 || !patch.color.every((n) => n >= 0 && n <= 1))
      throw new Error("Choose a valid RGB bookmark color.");
    dict.set(colorKey, dict.context.obj(patch.color));
  }
  if (patch.bold !== undefined || patch.italic !== undefined) {
    const value = dict.lookup(flagsKey);
    const original = value instanceof PDFNumber ? value.asNumber() : 0;
    const flags = Number.isSafeInteger(original) ? original : 0;
    const bold = patch.bold ?? Boolean(flags & 2);
    const italic = patch.italic ?? Boolean(flags & 1);
    const next = flags - (flags & 3) + (bold ? 2 : 0) + (italic ? 1 : 0);
    if (next) dict.set(flagsKey, PDFNumber.of(next));
    else dict.delete(flagsKey);
  }
}

export function bookmarkTextCSS(
  style: BookmarkStyle | undefined,
): CSSProperties {
  return {
    color: style?.color
      ? `rgb(${style.color.map((value) => `${value * 100}%`).join(" ")})`
      : undefined,
    fontWeight: style?.bold ? "bold" : undefined,
    fontStyle: style?.italic ? "italic" : undefined,
  };
}

export function bookmarkBranch(entries: Bookmark[], id: number) {
  const branch = new Set([id]);
  for (const entry of entries)
    if (entry.parent !== null && branch.has(entry.parent)) branch.add(entry.id);
  return branch;
}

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
  const rawRoot = pdf.catalog.get(PDFName.of("Outlines"));
  const root = resolve(rawRoot);
  if (rawRoot === undefined)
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
    const style = readStyle(item);
    entries.push({
      id,
      parent,
      depth,
      title,
      target: target(item),
      ...(style && { style }),
    });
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
