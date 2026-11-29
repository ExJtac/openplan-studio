import {
  PermissionFlag,
  type PDFDocumentProxy,
  type PDFPageProxy,
} from "pdfjs-dist";
export type SearchOptions = { matchCase: boolean; wholeWords: boolean };
export type TextFragment = { str: string; hasEOL: boolean };
export type MatchRange = { item: number; start: number; end: number };
export type TextMatch = {
  page: number;
  ordinal: number;
  ranges: MatchRange[];
  snippet: string;
};
export type SearchHighlights = {
  matches: TextMatch[];
  active: TextMatch | null;
};
type Segment = {
  start: number;
  end: number;
  item: number;
  sourceStart: number;
  sourceEnd: number;
  linear: boolean;
};
const graphemes = new Intl.Segmenter("und", { granularity: "grapheme" });
const wordCharacter = /[\p{L}\p{N}\p{M}_]/u;
/** Normalize once, retaining source offsets even when ligatures expand or accents compose.
 * Ordinary runs share one segment rather than allocating a map entry per character. */
export function indexText(items: TextFragment[]) {
  const chunks: string[] = [],
    segments: Segment[] = [];
  let length = 0,
    lastSpace = false;
  const append = (
    value: string,
    item: number,
    sourceStart: number,
    sourceEnd: number,
    linear: boolean,
  ) => {
    if (!value) return;
    const previous = segments.at(-1);
    if (
      previous &&
      linear &&
      previous.linear &&
      previous.item === item &&
      previous.sourceEnd === sourceStart &&
      previous.end === length
    ) {
      previous.end += value.length;
      previous.sourceEnd = sourceEnd;
    } else
      segments.push({
        start: length,
        end: length + value.length,
        item,
        sourceStart,
        sourceEnd,
        linear,
      });
    chunks.push(value);
    length += value.length;
  };
  items.forEach((item, i) => {
    for (const { segment, index } of graphemes.segment(item.str)) {
      const normalized = segment.normalize("NFKC").replace(/\0/g, "");
      if (/^\s+$/u.test(normalized)) {
        if (!lastSpace)
          append(" ", i, index, index + segment.length, segment === " ");
        lastSpace = true;
      } else if (normalized) {
        append(
          normalized,
          i,
          index,
          index + segment.length,
          normalized === segment,
        );
        lastSpace = false;
      }
    }
    if (item.hasEOL && !lastSpace) {
      append(" ", i, item.str.length, item.str.length, false);
      lastSpace = true;
    }
  });
  return { text: chunks.join(""), segments };
}
export function findTextMatches(
  items: TextFragment[],
  query: string,
  options: SearchOptions,
  page = 0,
  copyAllowed = true,
): TextMatch[] {
  const needle = indexText([{ str: query, hasEOL: false }]).text.trim();
  if (!needle) return [];
  const { text, segments } = indexText(items);
  const expression = new RegExp(
    needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
    options.matchCase ? "gu" : "giu",
  );
  const matches: TextMatch[] = [];
  let cursor = 0;
  for (const found of text.matchAll(expression)) {
    const start = found.index,
      end = start + found[0].length;
    if (
      options.wholeWords &&
      (wordCharacter.test(
        text.slice(Math.max(0, start - 2), start).match(/.$/u)?.[0] ?? "",
      ) ||
        wordCharacter.test(String.fromCodePoint(text.codePointAt(end) ?? 32)))
    )
      continue;
    while (cursor < segments.length && segments[cursor].end <= start) cursor++;
    const ranges: MatchRange[] = [];
    for (let j = cursor; j < segments.length && segments[j].start < end; j++) {
      const s = segments[j];
      const a = s.linear
        ? s.sourceStart + Math.max(start, s.start) - s.start
        : s.sourceStart;
      const b = s.linear
        ? s.sourceStart + Math.min(end, s.end) - s.start
        : s.sourceEnd;
      if (a === b) continue;
      const previous = ranges.at(-1);
      if (previous?.item === s.item && previous.end === a) previous.end = b;
      else ranges.push({ item: s.item, start: a, end: b });
    }
    if (ranges.length)
      matches.push({
        page,
        ordinal: matches.length,
        ranges,
        snippet: copyAllowed
          ? text.slice(Math.max(0, start - 25), Math.min(text.length, end + 60))
          : "Text preview restricted by this PDF",
      });
  }
  return matches;
}
/** Cancel the owned text stream when a search is replaced, canceled or unmounted. */
async function readSearchText(page: PDFPageProxy, signal: AbortSignal) {
  signal.throwIfAborted();
  const reader = page.streamTextContent().getReader();
  let cancellation: Promise<void> | undefined;
  const cancel = () => {
    cancellation ??= reader.cancel(signal.reason).catch(() => {});
  };
  signal.addEventListener("abort", cancel, { once: true });
  const items: TextFragment[] = [];
  try {
    while (true) {
      signal.throwIfAborted();
      const chunk = await reader.read();
      signal.throwIfAborted();
      if (chunk.done) return items;
      for (const item of chunk.value.items) if ("str" in item) items.push(item);
    }
  } finally {
    signal.removeEventListener("abort", cancel);
    if (cancellation) await cancellation;
    reader.releaseLock();
  }
}
export async function searchDocument(
  doc: PDFDocumentProxy,
  pages: number[],
  query: string,
  options: SearchOptions,
  signal: AbortSignal,
  progress: (completed: number) => void,
) {
  const matches: TextMatch[] = [],
    failures: { page: number; message: string }[] = [];
  const permissions = await doc.getPermissions();
  signal.throwIfAborted();
  const copyAllowed = !permissions || permissions.has(PermissionFlag.COPY);
  for (const [i, page] of pages.entries()) {
    signal.throwIfAborted();
    try {
      const source = await doc.getPage(page + 1);
      signal.throwIfAborted();
      const items = await readSearchText(source, signal);
      signal.throwIfAborted();
      for (const match of findTextMatches(
        items,
        query,
        options,
        page,
        copyAllowed,
      ))
        matches.push(match);
    } catch (error) {
      signal.throwIfAborted();
      failures.push({
        page,
        message: error instanceof Error ? error.message : String(error),
      });
    }
    progress(i + 1);
  }
  return { matches, failures };
}
