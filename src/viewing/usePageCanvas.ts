import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, PageViewport, RenderTask } from "pdfjs-dist";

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

/** The page viewport owns PDF-to-paper geometry; both editors and review panes
 * use the same bounded renderer and cancel work when their view changes. */
export function usePageCanvas(
  doc: PDFDocumentProxy,
  page: number,
  rotation: number,
  scale: PageScale,
  onError: (error: unknown) => void,
) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const key =
    typeof scale === "number"
      ? `zoom:${scale}`
      : `fit:${scale.width}:${scale.height}`;
  const [state, setState] = useState<{
    doc: PDFDocumentProxy;
    page: number;
    rotation: number;
    key: string;
    view: PageViewport | null;
    zoom: number;
    raster: RasterSize | null;
    status: "rendering" | "ready" | "error";
  } | null>(null);
  useEffect(() => {
    let cancelled = false;
    let render: RenderTask | undefined;
    let view: PageViewport | null = null;
    let zoom = typeof scale === "number" ? scale : 1;
    let raster: RasterSize | null = null;
    void (async () => {
      const sheet = await doc.getPage(page + 1);
      if (cancelled) return;
      const angle = (sheet.rotate + rotation) % 360;
      view = sheet.getViewport({ scale: 1, rotation: angle });
      if (typeof scale !== "number")
        zoom = Math.max(
          0.01,
          Math.min(4, scale.width / view.width, scale.height / view.height),
        );
      const density = window.devicePixelRatio;
      const ratio = Math.min(
        density * zoom,
        Math.sqrt(16_000_000 / (view.width * view.height)),
      );
      const pixels = rasterPixels(view, ratio);
      // A raster at full device resolution is shown one canvas pixel per
      // device pixel. A bounded raster is stretched over the paper instead.
      raster =
        ratio === density * zoom
          ? { width: pixels.width / density, height: pixels.height / density }
          : null;
      setState({
        doc,
        page,
        rotation,
        key,
        view,
        zoom,
        raster,
        status: "rendering",
      });
      const target = canvas.current!;
      target.width = pixels.width;
      target.height = pixels.height;
      render = sheet.render({
        canvas: target,
        viewport: sheet.getViewport({ scale: ratio, rotation: angle }),
      });
      await render.promise;
      if (!cancelled)
        setState({
          doc,
          page,
          rotation,
          key,
          view,
          zoom,
          raster,
          status: "ready",
        });
    })().catch((error) => {
      if (!cancelled) {
        setState({
          doc,
          page,
          rotation,
          key,
          view,
          zoom,
          raster,
          status: "error",
        });
        onError(error);
      }
    });
    return () => {
      cancelled = true;
      render?.cancel();
    };
  }, [doc, page, rotation, key, onError]);
  const geometry =
    state?.doc === doc && state.page === page && state.rotation === rotation
      ? state
      : null;
  const current = geometry?.key === key ? geometry : null;
  return {
    canvas,
    // Paper geometry is independent of raster resolution. Keep it during a
    // zoom render so scroll anchoring never sees the placeholder sheet size.
    view: geometry?.view ?? null,
    zoom: current?.zoom ?? 1,
    // CSS size of the canvas for the current scale, or null while the canvas
    // must fill the paper: before its first raster and above the pixel bound.
    raster: current?.raster ?? null,
    ready: current?.status === "ready",
    loading: !current || current.status === "rendering",
  };
}
