import { previewQueue } from "./render-priority";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from "pdfjs-dist";

export type PageScale = number | { width: number; height: number };
export type RasterSize = { width: number; height: number };

/** Whole canvas pixels that lie inside the paper at `ratio` canvas pixels per
 * paper unit. Rounding down keeps the raster inside the exact paper box, so it
 * can be shown unstretched without adding overflow; the tolerance keeps a
 * product that is a whole number apart from floating-point error whole. */
export function rasterPixels(
  paper: { width: number; height: number },
  ratio: number,
): RasterSize {
  return {
    width: Math.max(1, Math.floor(paper.width * ratio + 1e-6)),
    height: Math.max(1, Math.floor(paper.height * ratio + 1e-6)),
  };
}

type Raster = {
  doc: PDFDocumentProxy;
  page: number;
  angle: number;
  ratio: number;
  canvas: HTMLCanvasElement;
};

// Keep at most the displayed sheet and one previous sheet in this viewer.
// A zoom changes layout immediately, but only the effective raster scale
// changes the PDF.js render. A completed sheet stays visible while sharpening.
export function usePageCanvas(
  doc: PDFDocumentProxy,
  page: number,
  rotation: number,
  scale: PageScale,
  onError: (error: unknown) => void,
) {
  const host = useRef<HTMLDivElement>(null);
  const [source, setSource] = useState<{
    doc: PDFDocumentProxy;
    page: number;
    sheet?: PDFPageProxy;
  }>();
  const [display, setDisplay] = useState<Raster & { pending?: boolean }>();
  const [failed, setFailed] = useState(false);
  const cache = useMemo(() => new Map<number, Raster>(), [doc]);

  useEffect(() => {
    let active = true;
    void doc.getPage(page + 1).then(
      (sheet) => {
        if (active) setSource({ doc, page, sheet });
      },
      (error) => {
        if (active) {
          setSource({ doc, page });
          onError(error);
        }
      },
    );
    return () => {
      active = false;
    };
  }, [doc, page, onError]);

  const current =
    source?.doc === doc && source.page === page ? source : undefined;
  // Hold priority across the asynchronous page lookup and React commit.
  useLayoutEffect(() => {
    if (!current) return previewQueue(doc).hold();
  }, [doc, current]);
  const sheet = current?.sheet;
  const angle = ((sheet?.rotate ?? 0) + rotation) % 360;
  const view = useMemo(
    () => sheet?.getViewport({ scale: 1, rotation: angle }) ?? null,
    [sheet, angle],
  );
  const zoom =
    typeof scale === "number"
      ? scale
      : view
        ? Math.max(
            0.01,
            Math.min(4, scale.width / view.width, scale.height / view.height),
          )
        : 1;
  const density = window.devicePixelRatio;
  const ratio = view
    ? Math.min(
        density * zoom,
        Math.sqrt(16_000_000 / (view.width * view.height)),
      )
    : 0;
  const shown =
    view &&
    display?.doc === doc &&
    display.page === page &&
    display.angle === angle
      ? display
      : undefined;

  useLayoutEffect(() => {
    if (!view || !sheet) return;
    setFailed(false);
    const cached = cache.get(page);
    const preview = cached?.angle === angle ? cached : undefined;
    if (preview) {
      cache.delete(page);
      cache.set(page, preview);
      setDisplay(preview);
      if (preview.ratio === ratio) return;
    }
    // Evict before allocating a new canvas, including on rapid page changes.
    if (cache.size >= 2) {
      const oldest = cache.keys().next().value!;
      cache.get(oldest)!.canvas.width = 0;
      cache.delete(oldest);
    }
    let active = true;
    let task: RenderTask | undefined;
    const release = previewQueue(doc).hold();
    const paint = async () => {
      const canvas = document.createElement("canvas");
      try {
        const size = rasterPixels(view, ratio);
        canvas.width = size.width;
        canvas.height = size.height;
        task = sheet.render({
          canvas,
          viewport: sheet.getViewport({ scale: ratio, rotation: angle }),
        });
        const next = { doc, page, angle, ratio, canvas };
        // Show progressive PDF.js output only for a new sheet. During zoom
        // the last complete raster is a better preview than partial strokes.
        if (!preview) setDisplay({ ...next, pending: true });
        await task.promise;
        if (!active) return;
        cache.delete(page);
        cache.set(page, next);
        setDisplay(next);
      } catch (error) {
        if (active) {
          if (!preview) setDisplay(undefined);
          setFailed(true);
          onError(error);
        }
      } finally {
        if (cache.get(page)?.canvas !== canvas) canvas.width = 0;
        task = undefined;
        release();
      }
    };
    const timer = preview ? window.setTimeout(paint, 90) : undefined;
    if (!preview) void paint();
    return () => {
      active = false;
      clearTimeout(timer);
      task?.cancel();
      release();
    };
  }, [doc, sheet, page, angle, view, ratio, cache, onError]);

  useLayoutEffect(() => {
    const node = host.current!;
    if (!shown) {
      node.replaceChildren();
      return;
    }
    const { canvas } = shown;
    const exact = shown.ratio === density * zoom;
    canvas.style.width = exact ? canvas.width / density + "px" : "";
    canvas.style.height = exact ? canvas.height / density + "px" : "";
    if (node.firstChild !== canvas) node.replaceChildren(canvas);
    return () => {
      // Release a superseded zoom buffer once its replacement is committed.
      if (!shown.pending && cache.get(shown.page)?.canvas !== canvas)
        canvas.width = 0;
    };
  }, [shown, density, zoom, cache]);

  return {
    host,
    view,
    zoom,
    ready: !!shown && !shown.pending,
    loading: !current || (!!sheet && !failed && (!shown || !!shown.pending)),
  };
}
