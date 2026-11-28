import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, PageViewport, RenderTask } from "pdfjs-dist";
import type { Markup, Point, Project, Tool } from "./model";
import { MarkupShape } from "./MarkupShape";
export default function DocumentView({
  doc,
  page,
  rotation,
  zoom,
  project,
  tool,
  draft,
  selected,
  onPoint,
  onDrag,
  onFinish,
  onSelect,
  onReady,
  onError,
}: {
  doc: PDFDocumentProxy;
  page: number;
  rotation: number;
  zoom: number;
  project: Project;
  tool: Tool;
  draft: Markup | null;
  selected: string | null;
  onPoint: (p: Point) => void;
  onDrag: (p: Point) => void;
  onFinish: () => void;
  onSelect: (id: string | null) => void;
  onReady: (userUnit: number) => void;
  onError: (error: unknown) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    dragging = useRef(false);
  const [view, setView] = useState<PageViewport | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    let render: RenderTask | undefined;
    setLoading(true);
    setView(null);
    void (async () => {
      const p = await doc.getPage(page + 1);
      if (cancelled) return;
      const v = p.getViewport({
        scale: 1,
        rotation: (p.rotate + rotation) % 360,
      });
      setView(v);
      onReady(p.userUnit);
      const ratio = Math.min(
        window.devicePixelRatio * zoom,
        Math.sqrt(16_000_000 / (v.width * v.height)),
      );
      const c = canvas.current!;
      c.width = Math.ceil(v.width * ratio);
      c.height = Math.ceil(v.height * ratio);
      render = p.render({
        canvas: c,
        viewport: p.getViewport({
          scale: ratio,
          rotation: (p.rotate + rotation) % 360,
        }),
      });
      await render.promise;
      if (!cancelled) setLoading(false);
    })().catch((e) => {
      if (!cancelled) {
        setLoading(false);
        onError(e);
      }
    });
    return () => {
      cancelled = true;
      render?.cancel();
    };
  }, [doc, page, rotation, zoom, onReady, onError]);
  const projectPoint = (p: Point) => {
    const [x, y] = view!.convertToViewportPoint(p.x, p.y);
    return { x, y };
  };
  const point = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const [x, y] = view!.convertToPdfPoint(
      ((e.clientX - r.left) * view!.width) / r.width,
      ((e.clientY - r.top) * view!.height) / r.height,
    );
    return { x, y };
  };
  const isClickTool = [
    "select",
    "text",
    "count",
    "area",
    "perimeter",
    "polyline",
    "angle",
    "volume",
  ].includes(tool);
  return (
    <div
      className="sheet"
      data-testid="sheet"
      style={{
        width: (view?.width ?? 800) * zoom,
        height: (view?.height ?? 600) * zoom,
      }}
    >
      <canvas ref={canvas} />
      {loading && <div className="rendering">Rendering page…</div>}
      {view && !loading && (
        <svg
          data-testid="drawing-surface"
          className={
            "drawing-surface " + (tool === "select" ? "" : "crosshair")
          }
          viewBox={`0 0 ${view.width} ${view.height}`}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            if (tool === "select") {
              onSelect(null);
              return;
            }
            e.currentTarget.setPointerCapture(e.pointerId);
            dragging.current = !isClickTool;
            onPoint(point(e));
          }}
          onPointerMove={(e) => {
            if (dragging.current) onDrag(point(e));
          }}
          onPointerUp={() => {
            if (dragging.current) {
              dragging.current = false;
              onFinish();
            }
          }}
          onPointerCancel={() => {
            dragging.current = false;
          }}
        >
          {project.markups
            .filter(
              (m) => m.page === page && !project.hiddenLayers.includes(m.layer),
            )
            .map((m) => (
              <MarkupShape
                key={m.id}
                markup={m}
                projectPoint={projectPoint}
                scale={project.scales[page]}
                selected={selected === m.id}
                onSelect={tool === "select" ? () => onSelect(m.id) : undefined}
              />
            ))}
          {draft && (
            <MarkupShape
              markup={draft}
              projectPoint={projectPoint}
              scale={project.scales[page]}
            />
          )}
        </svg>
      )}
    </div>
  );
}
