import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, PageViewport, RenderTask } from "pdfjs-dist";

export type PageScale = number | { width: number; height: number };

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
    status: "rendering" | "ready" | "error";
  } | null>(null);
  useEffect(() => {
    let cancelled = false;
    let render: RenderTask | undefined;
    let view: PageViewport | null = null;
    let zoom = typeof scale === "number" ? scale : 1;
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
      setState({ doc, page, rotation, key, view, zoom, status: "rendering" });
      const ratio = Math.min(
        window.devicePixelRatio * zoom,
        Math.sqrt(16_000_000 / (view.width * view.height)),
      );
      const target = canvas.current!;
      target.width = Math.max(1, Math.ceil(view.width * ratio));
      target.height = Math.max(1, Math.ceil(view.height * ratio));
      render = sheet.render({
        canvas: target,
        viewport: sheet.getViewport({ scale: ratio, rotation: angle }),
      });
      await render.promise;
      if (!cancelled)
        setState({ doc, page, rotation, key, view, zoom, status: "ready" });
    })().catch((error) => {
      if (!cancelled) {
        setState({ doc, page, rotation, key, view, zoom, status: "error" });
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
    ready: current?.status === "ready",
    loading: !current || current.status === "rendering",
  };
}
