import { PermissionFlag, TextLayer, type PDFDocumentProxy } from "pdfjs-dist";
import {
  findTextMatches,
  type SearchOptions,
  type TextFragment,
} from "../pdf-search";
import { rangeQuads } from "../text-selection";
import type { CropBox } from "../model";
import type { EditedTarget, NavigationEdit } from "./authoring";
import type { PageLink } from "./targets";

export type LinkCandidate = {
  edit: Extract<NavigationEdit, { kind: "link" }>;
  snippet: string;
};
export type LinkPreview = {
  candidates: LinkCandidate[];
  examined: number;
  skipped: number;
  failures: { page: number; message: string }[];
};
const overlaps = (a: PageLink["rect"], b: PageLink["rect"]) =>
  a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

/** Layout the same PDF text spans used by selection, then measure exact glyph
 * ranges. Each page owns a cancellable text layer and removes its offscreen DOM. */
export async function previewAutomaticLinks({
  doc,
  pages,
  query,
  options,
  target,
  links,
  crops,
  signal,
  progress,
}: {
  doc: PDFDocumentProxy;
  pages: number[];
  query: string;
  options: SearchOptions;
  target: Exclude<EditedTarget, { kind: "group" }>;
  links: (page: number) => { links: PageLink[] };
  crops: Record<string, CropBox>;
  signal: AbortSignal;
  progress: (completed: number) => void;
}): Promise<LinkPreview> {
  if (!query.trim()) throw new Error("Enter the reference text to link.");
  const permissions = await doc.getPermissions();
  signal.throwIfAborted();
  if (permissions && !permissions.has(PermissionFlag.MODIFY_ANNOTATIONS))
    throw new Error("This PDF restricts annotations.");
  const copy = !permissions || permissions.has(PermissionFlag.COPY);
  const result: LinkPreview = {
    candidates: [],
    examined: 0,
    skipped: 0,
    failures: [],
  };
  for (const page of pages) {
    signal.throwIfAborted();
    const container = document.createElement("div");
    container.className = "pdf-text-layer";
    container.setAttribute("aria-hidden", "true");
    container.style.cssText =
      "position:fixed;inset:auto;left:-100000px;top:0;opacity:0;pointer-events:none";
    let layer: TextLayer | undefined;
    const cancel = () => layer?.cancel();
    signal.addEventListener("abort", cancel, { once: true });
    try {
      const source = await doc.getPage(page + 1);
      signal.throwIfAborted();
      const viewport = source.getViewport({ scale: 1, rotation: 0 });
      container.style.setProperty(
        "--total-scale-factor",
        String(viewport.scale * viewport.userUnit),
      );
      container.style.width = `${viewport.width}px`;
      container.style.height = `${viewport.height}px`;
      document.body.append(container);
      const items: TextFragment[] = [];
      const content = source.streamTextContent().pipeThrough(
        new TransformStream({
          transform(chunk, controller) {
            items.push(
              ...chunk.items.filter(
                (item: TextFragment | object): item is TextFragment =>
                  "str" in item,
              ),
            );
            controller.enqueue(chunk);
          },
        }),
      );
      layer = new TextLayer({
        textContentSource: content,
        container,
        viewport,
      });
      await layer.render();
      signal.throwIfAborted();
      if (items.length !== layer.textContentItemsStr.length)
        throw new Error(
          "PDF text layout is incomplete; this sheet was skipped.",
        );
      const occupied = links(page).links.map((link) => link.rect);
      const crop = crops[String(page)];
      const bounds = crop
        ? [crop.x, crop.y, crop.x + crop.width, crop.y + crop.height]
        : source.view;
      const pageCandidates: LinkCandidate[] = [];
      let skipped = 0;
      for (const match of findTextMatches(items, query, options, page, copy)) {
        const ranges = match.ranges.map((fragment) => {
          const node = layer!.textDivs[fragment.item]?.firstChild;
          if (
            !node ||
            node.nodeType !== Node.TEXT_NODE ||
            fragment.end > node.textContent!.length
          )
            throw new Error(
              "A text match could not be laid out; this sheet was skipped.",
            );
          const range = document.createRange();
          range.setStart(node, fragment.start);
          range.setEnd(node, fragment.end);
          return range;
        });
        const quads = rangeQuads(container, ranges, viewport);
        const rect: PageLink["rect"] = [
          Math.min(...quads.map((p) => p.x)),
          Math.min(...quads.map((p) => p.y)),
          Math.max(...quads.map((p) => p.x)),
          Math.max(...quads.map((p) => p.y)),
        ];
        if (
          rect[0] < bounds[0] ||
          rect[1] < bounds[1] ||
          rect[2] > bounds[2] ||
          rect[3] > bounds[3] ||
          occupied.some((other) => overlaps(rect, other))
        ) {
          skipped++;
          continue;
        }
        occupied.push(rect);
        pageCandidates.push({
          snippet: match.snippet,
          edit: {
            kind: "link",
            id: null,
            page,
            label: query.trim(),
            rect,
            quads,
            target,
          },
        });
      }
      result.candidates.push(...pageCandidates);
      result.skipped += skipped;
      result.examined++;
    } catch (error) {
      signal.throwIfAborted();
      result.failures.push({
        page,
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      signal.removeEventListener("abort", cancel);
      layer?.cancel();
      container.remove();
    }
    progress(result.examined + result.failures.length);
  }
  return result;
}
