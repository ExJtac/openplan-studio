import { AnnotationMode, type PDFPageProxy, type RenderTask } from "pdfjs-dist";
import type { Box } from "./geometry";
const cache = new WeakMap<PDFPageProxy, Box | null>();
const pending = new WeakMap<PDFPageProxy, Promise<Box | null>>();
/** This owner alone uses PDF.js operation recording. Canonical rotation and
 * serialized rendering prevent a canceled/rotated recording being reused. The
 * renderer's normalized boxes are quantized to 1/256 of each page dimension. */
export function contentBounds(
  page: PDFPageProxy,
  signal: AbortSignal,
): Promise<Box | null> {
  const previous = pending.get(page);
  const task = (async () => {
    await previous?.catch(() => {});
    signal.throwIfAborted();
    if (cache.has(page)) return cache.get(page)!;
    const base = page.getViewport({ scale: 1, rotation: 0 });
    const scale = Math.min(1, 512 / Math.max(base.width, base.height));
    const viewport = page.getViewport({ scale, rotation: 0 });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.ceil(viewport.width));
    canvas.height = Math.max(1, Math.ceil(viewport.height));
    let render: RenderTask | undefined;
    const abort = () => render?.cancel();
    signal.addEventListener("abort", abort, { once: true });
    try {
      page.recordedBBoxes = null;
      render = page.render({
        canvas,
        viewport,
        recordOperations: true,
        annotationMode: AnnotationMode.DISABLE,
      });
      await render.promise;
      signal.throwIfAborted();
      const boxes = page.recordedBBoxes;
      if (
        !boxes ||
        !Number.isInteger(boxes.length) ||
        typeof boxes.minX !== "function"
      )
        throw new Error("The PDF renderer did not supply content bounds.");
      let x1 = Infinity,
        y1 = Infinity,
        x2 = -Infinity,
        y2 = -Infinity;
      for (let i = 0; i < boxes.length; i++)
        if (!boxes.isEmpty(i)) {
          x1 = Math.min(x1, boxes.minX(i));
          y1 = Math.min(y1, boxes.minY(i));
          x2 = Math.max(x2, boxes.maxX(i));
          y2 = Math.max(y2, boxes.maxY(i));
        }
      let result: Box | null = null;
      if (x1 < x2 && y1 < y2) {
        const a = viewport.convertToPdfPoint(
            x1 * canvas.width,
            y1 * canvas.height,
          ),
          b = viewport.convertToPdfPoint(x2 * canvas.width, y2 * canvas.height);
        result = [
          Math.min(a[0], b[0]),
          Math.min(a[1], b[1]),
          Math.max(a[0], b[0]),
          Math.max(a[1], b[1]),
        ];
      }
      cache.set(page, result);
      return result;
    } finally {
      signal.removeEventListener("abort", abort);
      page.recordedBBoxes = null;
      canvas.width = canvas.height = 1;
    }
  })();
  pending.set(page, task);
  void task
    .finally(() => {
      if (pending.get(page) === task) pending.delete(page);
    })
    .catch(() => {});
  return task;
}
