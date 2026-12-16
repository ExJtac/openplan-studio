import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { previewQueue } from "./viewing/render-priority";

export default function PageThumbnail({
  doc,
  index,
  rotation,
}: {
  doc: PDFDocumentProxy;
  index: number;
  rotation: number;
}) {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const target = canvas.current!;
    target.width = 0;
    setError(false);
    let pending: AbortController | undefined;
    let disposed = false;
    const observer = new IntersectionObserver((entries) => {
      if (disposed) return;
      if (!entries[entries.length - 1].isIntersecting) {
        pending?.abort();
        pending = undefined;
        return;
      }
      if (pending) return;
      const controller = (pending = new AbortController());
      const { signal } = controller;
      const remove = previewQueue(doc).enqueue(async () => {
        let task: RenderTask | undefined;
        const cancel = () => task?.cancel();
        signal.addEventListener("abort", cancel);
        try {
          const sheet = await doc.getPage(index + 1);
          if (signal.aborted) return;
          const angle = (sheet.rotate + rotation) % 360;
          const base = sheet.getViewport({ scale: 1, rotation: angle });
          const view = sheet.getViewport({
            scale: Math.min(220 / base.width, 150 / base.height),
            rotation: angle,
          });
          target.width = Math.ceil(view.width);
          target.height = Math.ceil(view.height);
          task = sheet.render({ canvas: target, viewport: view });
          await task.promise;
          if (!signal.aborted) observer.disconnect();
        } catch {
          if (!signal.aborted) setError(true);
        } finally {
          signal.removeEventListener("abort", cancel);
        }
      });
      signal.addEventListener("abort", remove, { once: true });
    });
    observer.observe(root.current!);
    return () => {
      disposed = true;
      observer.disconnect();
      pending?.abort();
    };
  }, [doc, index, rotation]);
  return (
    <div className="page-preview" ref={root}>
      <canvas ref={canvas} aria-label={`Preview of page ${index + 1}`} />
      {error && <span>Preview unavailable</span>}
    </div>
  );
}
