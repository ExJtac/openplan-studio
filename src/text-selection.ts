import type { PageViewport } from "pdfjs-dist";
import type { Point } from "./model";
import { textQuads } from "./text-markup";

/** Measure selected glyph fragments before rotation, then apply each span's
 * actual affine transform. Axis-aligned screen envelopes lose the baseline of
 * rotated lettering. Styles are restored synchronously, before another paint. */
export function selectionQuads(
  root: HTMLElement,
  selection: Selection,
  viewport: PageViewport,
): Point[] {
  return rangeQuads(
    root,
    Array.from({ length: selection.rangeCount }, (_, i) =>
      selection.getRangeAt(i),
    ),
    viewport,
  );
}

export function rangeQuads(
  root: HTMLElement,
  ranges: Range[],
  viewport: PageViewport,
): Point[] {
  const fragments: { range: Range; span: HTMLElement }[] = [];
  for (const selected of ranges) {
    if (!root.contains(selected.commonAncestorContainer))
      throw new Error("Select text within the current PDF page.");
    const common = selected.commonAncestorContainer;
    const walker = document.createTreeWalker(common, NodeFilter.SHOW_TEXT);
    for (
      let node: Node | null =
        common.nodeType === Node.TEXT_NODE ? common : walker.nextNode();
      node;
      node = walker.nextNode()
    ) {
      if (!selected.intersectsNode(node)) continue;
      const span = node.parentElement;
      if (
        !span ||
        span.tagName !== "SPAN" ||
        span.getAttribute("role") !== "presentation"
      )
        continue;
      const start = selected.startContainer === node ? selected.startOffset : 0;
      const end =
        selected.endContainer === node
          ? selected.endOffset
          : node.textContent!.length;
      if (end <= start) continue;
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, end);
      fragments.push({ range, span });
    }
  }
  if (!fragments.length)
    throw new Error("Select PDF text before creating an annotation.");
  const spans = new Map(
    [...new Set(fragments.map((f) => f.span))].map((span) => [
      span,
      {
        value: span.style.getPropertyValue("--rotate"),
        priority: span.style.getPropertyPriority("--rotate"),
        matrix: new DOMMatrix(getComputedStyle(span).transform),
      },
    ]),
  );
  const transform = root.style.getPropertyValue("transform"),
    priority = root.style.getPropertyPriority("transform");
  const points: Point[] = [];
  try {
    root.style.setProperty("transform", "none");
    for (const span of spans.keys()) span.style.setProperty("--rotate", "0deg");
    const origin = root.getBoundingClientRect(),
      unrotated = viewport.clone({ rotation: 0 });
    const measured = new Map(
      [...spans].map(([span, saved]) => {
        const matrix = new DOMMatrix(getComputedStyle(span).transform);
        const rect = span.getBoundingClientRect();
        return [
          span,
          {
            transform: saved.matrix.multiply(matrix.inverse()),
            x: matrix.a < 0 ? rect.right : rect.left,
            y: matrix.d < 0 ? rect.bottom : rect.top,
          },
        ];
      }),
    );
    for (const { range, span } of fragments) {
      const base = measured.get(span)!;
      for (const r of range.getClientRects()) {
        if (!r.width || !r.height) continue;
        for (const [x, y] of [
          [r.left, r.top],
          [r.right, r.top],
          [r.left, r.bottom],
          [r.right, r.bottom],
        ]) {
          const p = new DOMPoint(x - base.x, y - base.y).matrixTransform(
            base.transform,
          );
          const [px, py] = unrotated.convertToPdfPoint(
            base.x - origin.x + p.x,
            base.y - origin.y + p.y,
          );
          points.push({ x: px, y: py });
        }
      }
    }
    textQuads(points);
    return points;
  } finally {
    if (transform) root.style.setProperty("transform", transform, priority);
    else root.style.removeProperty("transform");
    for (const [span, saved] of spans) {
      if (saved.value)
        span.style.setProperty("--rotate", saved.value, saved.priority);
      else span.style.removeProperty("--rotate");
    }
  }
}
