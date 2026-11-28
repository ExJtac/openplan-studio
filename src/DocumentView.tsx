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
  showRegions,
  onError,
  onEdit,
  onCancel,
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
  showRegions: boolean;
  onError: (error: unknown) => void;
  onEdit: (id: string, points: Point[]) => void;
  onCancel: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    dragging = useRef(false);
  const surface = useRef<SVGSVGElement>(null);
  const edit = useRef<{ markup: Markup; start: Point; vertex?: number } | null>(
    null,
  );
  const previewRef = useRef<Markup | null>(null);
  const [preview, setPreview] = useState<Markup | null>(null);
  const resetEdit = () => {
    edit.current = null;
    previewRef.current = null;
    setPreview(null);
  };
  useEffect(() => {
    resetEdit();
    dragging.current = false;
  }, [tool, page, rotation, doc]);
  useEffect(() => {
    if (edit.current && edit.current.markup.id !== selected) resetEdit();
  }, [selected]);
  const [view, setView] = useState<PageViewport | null>(null);
  const [completed, setCompleted] = useState<{
    doc: PDFDocumentProxy;
    page: number;
    rotation: number;
    zoom: number;
    success: boolean;
  } | null>(null);
  const currentRender =
    completed?.doc === doc &&
    completed.page === page &&
    completed.rotation === rotation &&
    completed.zoom === zoom;
  const loading = !currentRender;
  useEffect(() => {
    let cancelled = false;
    let render: RenderTask | undefined;
    setCompleted(null);
    setView(null);
    void (async () => {
      const p = await doc.getPage(page + 1);
      if (cancelled) return;
      const v = p.getViewport({
        scale: 1,
        rotation: (p.rotate + rotation) % 360,
      });
      setView(v);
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
      if (!cancelled)
        setCompleted({ doc, page, rotation, zoom, success: true });
    })().catch((e) => {
      if (!cancelled) {
        setCompleted({ doc, page, rotation, zoom, success: false });
        onError(e);
      }
    });
    return () => {
      cancelled = true;
      render?.cancel();
    };
  }, [doc, page, rotation, zoom, onError]);
  const projectPoint = (p: Point) => {
    const [x, y] = view!.convertToViewportPoint(p.x, p.y);
    return { x, y };
  };
  const point = (e: { clientX: number; clientY: number }) => {
    const r = surface.current!.getBoundingClientRect();
    const [x, y] = view!.convertToPdfPoint(
      ((e.clientX - r.left) * view!.width) / r.width,
      ((e.clientY - r.top) * view!.height) / r.height,
    );
    return { x, y };
  };
  const startEdit = (
    e: React.PointerEvent<SVGElement>,
    m: Markup,
    vertex?: number,
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    onSelect(m.id);
    // Set after selection's effect has settled: the pointer origin remains canonical PDF space.
    edit.current = { markup: m, start: point(e), vertex };
    surface.current!.setPointerCapture(e.pointerId);
  };
  const selectedShape =
    preview ??
    project.markups.find(
      (m) =>
        m.id === selected &&
        m.page === page &&
        !project.hiddenLayers.includes(m.layer),
    );
  const isClickTool = [
    "select",
    "text",
    "count",
    "area",
    "perimeter",
    "polyline",
    "angle",
    "volume",
    "polygon",
    "path",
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
      {view && currentRender && completed.success && (
        <svg
          ref={surface}
          data-testid="drawing-surface"
          data-source-page={page + 1}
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
            if (edit.current) {
              const { markup, start, vertex } = edit.current;
              const p = point(e);
              const points = markup.points.map((v, i) =>
                vertex === undefined
                  ? { x: v.x + p.x - start.x, y: v.y + p.y - start.y }
                  : i === vertex
                    ? p
                    : v,
              );
              previewRef.current = { ...markup, points };
              setPreview(previewRef.current);
            } else if (dragging.current) onDrag(point(e));
          }}
          onPointerUp={() => {
            if (edit.current) {
              if (previewRef.current)
                onEdit(previewRef.current.id, previewRef.current.points);
              resetEdit();
            }
            if (dragging.current) {
              dragging.current = false;
              onFinish();
            }
          }}
          onPointerCancel={() => {
            dragging.current = false;
            resetEdit();
            onCancel();
          }}
        >
          {showRegions &&
            project.scaleRegions
              .filter((r) => r.page === page)
              .map((r) => {
                const a = projectPoint({ x: r.bounds.x, y: r.bounds.y }),
                  b = projectPoint({
                    x: r.bounds.x + r.bounds.width,
                    y: r.bounds.y + r.bounds.height,
                  });
                const x = Math.min(a.x, b.x),
                  y = Math.min(a.y, b.y);
                return (
                  <g
                    key={r.id}
                    pointerEvents="none"
                    data-testid="scale-region-overlay"
                  >
                    <rect
                      x={x}
                      y={y}
                      width={Math.abs(b.x - a.x)}
                      height={Math.abs(b.y - a.y)}
                      fill="#3178c6"
                      fillOpacity="0.06"
                      stroke="#3178c6"
                      strokeWidth="1"
                      strokeDasharray="5 4"
                    />
                    <text x={x + 5} y={y + 15} fontSize="11" fill="#245b96">
                      {r.name} · {r.scale.label}
                    </text>
                  </g>
                );
              })}
          {project.markups
            .filter(
              (m) => m.page === page && !project.hiddenLayers.includes(m.layer),
            )
            .map((m) => (
              <MarkupShape
                key={m.id}
                markup={preview?.id === m.id ? preview : m}
                projectPoint={projectPoint}
                scale={project.scales[page]}
                selected={selected === m.id}
                onSelect={
                  tool === "select" ? (e) => startEdit(e, m) : undefined
                }
              />
            ))}
          {tool === "select" &&
            selectedShape &&
            selectedShape.points.map((p, i) => {
              if (
                selectedShape.kind === "pen" &&
                i !== 0 &&
                i !== selectedShape.points.length - 1
              )
                return null;
              const v = projectPoint(p);
              return (
                <circle
                  key={i}
                  data-testid={`vertex-${i}`}
                  cx={v.x}
                  cy={v.y}
                  r={4 / zoom}
                  fill="white"
                  stroke="#2563eb"
                  strokeWidth={1 / zoom}
                  style={{ cursor: "crosshair" }}
                  onPointerDown={(e) => startEdit(e, selectedShape, i)}
                />
              );
            })}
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
