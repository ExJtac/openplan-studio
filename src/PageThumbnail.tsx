import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
export default function PageThumbnail({
  doc,
  index,
  rotation,
}: {
  doc: PDFDocumentProxy;
  index: number;
  rotation: number;
}) {
  const root = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(false),
    [error, setError] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "100px" },
    );
    observer.observe(root.current!);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    let task: RenderTask | undefined;
    setError(false);
    void (async () => {
      const p = await doc.getPage(index + 1);
      if (cancelled) return;
      const base = p.getViewport({
        scale: 1,
        rotation: (p.rotate + rotation) % 360,
      });
      const view = p.getViewport({
        scale: Math.min(220 / base.width, 150 / base.height),
        rotation: (p.rotate + rotation) % 360,
      });
      const c = canvas.current!;
      c.width = Math.ceil(view.width);
      c.height = Math.ceil(view.height);
      task = p.render({ canvas: c, viewport: view });
      await task.promise;
    })().catch(() => {
      if (!cancelled) setError(true);
    });
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, index, rotation, visible]);
  return (
    <div className="page-preview" ref={root}>
      <canvas ref={canvas} aria-label={`Preview of page ${index + 1}`} />
      {error && <span>Preview unavailable</span>}
    </div>
  );
}
