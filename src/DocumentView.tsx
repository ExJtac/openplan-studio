import type { SearchHighlights } from "./pdf-search";
import PDFTextLayer, {
  type PDFTextSelection,
  type TextSelectionState,
} from "./PDFTextLayer";
import { selectableUnits, selectMarkup } from "./markup-groups";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Ref,
} from "react";
import type { PDFDocumentProxy, PageViewport, RenderTask } from "pdfjs-dist";
import type { Markup, Point, Project, Tool } from "./model";
import { pointBounds, sheetMarkups } from "./markup-editing";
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
  groupMembers,
  textSelectionRef,
  onTextState,
  searchHighlights,
  onPoint,
  onPlace,
  onDrag,
  onFinish,
  onSelect,
  showRegions,
  onError,
  onEdit,
  onCancel,
  onViewReady,
}: {
  doc: PDFDocumentProxy;
  page: number;
  rotation: number;
  zoom: number;
  project: Project;
  tool: Tool;
  draft: Markup | null;
  selected: string[];
  groupMembers: boolean;
  textSelectionRef: Ref<PDFTextSelection>;
  onTextState: (state: TextSelectionState) => void;
  searchHighlights: SearchHighlights | null;
  onPoint: (p: Point) => void;
  onPlace?: (p: Point) => void;
  onDrag: (p: Point) => void;
  onFinish: () => void;
  onSelect: (ids: string[]) => void;
  showRegions: boolean;
  onError: (error: unknown) => void;
  onEdit: (updates: { id: string; points: Point[] }[]) => void;
  onCancel: () => void;
  onViewReady: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    dragging = useRef(false);
  const surface = useRef<SVGSVGElement>(null);
  const edit = useRef<{
    markups: Markup[];
    start: Point;
    vertex?: number;
  } | null>(null);
  const previewRef = useRef<Markup[]>([]);
  const [preview, setPreview] = useState<Markup[]>([]);
  const marquee = useRef<{
    start: Point;
    end: Point;
    initial: string[];
  } | null>(null);
  const [selectionBox, setSelectionBox] = useState<{
    start: Point;
    end: Point;
  } | null>(null);
  const resetEdit = () => {
    edit.current = null;
    previewRef.current = [];
    setPreview([]);
    marquee.current = null;
    setSelectionBox(null);
  };
  useEffect(() => {
    resetEdit();
    dragging.current = false;
  }, [tool, page, rotation, zoom, doc, project, groupMembers]);
  useEffect(() => {
    if (
      edit.current &&
      edit.current.markups.some((m) => !selected.includes(m.id))
    )
      resetEdit();
  }, [selected]);
  useEffect(() => {
    const cancel = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        resetEdit();
        dragging.current = false;
      }
    };
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, []);
  const [view, setView] = useState<PageViewport | null>(null);
  const [completed, setCompleted] = useState<{
    doc: PDFDocumentProxy;
    page: number;
    rotation: number;
    zoom: number;
    success: boolean;
  } | null>(null);
  const textViewport = useMemo(
    () => view?.clone({ scale: zoom }),
    [view, zoom],
  );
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
  useLayoutEffect(() => {
    if (view) onViewReady();
  }, [view, onViewReady]);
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
    e.preventDefault();
    e.stopPropagation();
    let ids: string[];
    try {
      ids = selectMarkup(project, m, selected, false, groupMembers);
      if (vertex === undefined && (e.shiftKey || e.ctrlKey || e.metaKey)) {
        onSelect(selectMarkup(project, m, selected, true, groupMembers));
        return;
      }
    } catch (error) {
      onError(error);
      return;
    }
    if (vertex === undefined && selected.includes(m.id)) ids = selected;
    if (!selected.includes(m.id)) onSelect(ids);
    edit.current = {
      markups: sheetMarkups(project, page).filter((v) => ids.includes(v.id)),
      start: point(e),
      vertex,
    };
    surface.current!.setPointerCapture(e.pointerId);
  };
  const selectedShape =
    selected.length === 1
      ? (preview.find((m) => m.id === selected[0]) ??
        sheetMarkups(project, page).find((m) => m.id === selected[0]))
      : undefined;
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
          style={tool === "text-select" ? { pointerEvents: "none" } : undefined}
          data-testid="drawing-surface"
          data-source-page={page + 1}
          className={
            "drawing-surface " +
            (tool === "select" && !onPlace ? "" : "crosshair")
          }
          viewBox={`0 0 ${view.width} ${view.height}`}
          onPointerDown={(e) => {
            if (e.button !== 0 || tool === "text-select") return;
            e.preventDefault();
            if (onPlace) {
              onPlace(point(e));
              return;
            }
            if (tool === "select") {
              const p = point(e);
              const initial =
                e.shiftKey || e.ctrlKey || e.metaKey ? selected : [];
              marquee.current = { start: p, end: p, initial };
              onSelect(initial);
              e.currentTarget.setPointerCapture(e.pointerId);
              return;
            }
            e.currentTarget.setPointerCapture(e.pointerId);
            dragging.current = !isClickTool;
            onPoint(point(e));
          }}
          onPointerMove={(e) => {
            if (edit.current) {
              const { markups, start, vertex } = edit.current;
              const p = point(e);
              previewRef.current = markups.map((markup) => ({
                ...markup,
                points: markup.points.map((v, i) =>
                  vertex === undefined
                    ? { x: v.x + p.x - start.x, y: v.y + p.y - start.y }
                    : i === vertex
                      ? p
                      : v,
                ),
              }));
              setPreview(previewRef.current);
            } else if (marquee.current) {
              marquee.current.end = point(e);
              setSelectionBox({ ...marquee.current });
            } else if (dragging.current) onDrag(point(e));
          }}
          onPointerUp={() => {
            if (edit.current) {
              if (previewRef.current.length)
                onEdit(
                  previewRef.current.map((m) => ({
                    id: m.id,
                    points: m.points,
                  })),
                );
              resetEdit();
            }
            if (marquee.current) {
              const { start, end, initial } = marquee.current;
              const b = pointBounds([start, end]);
              const ids =
                start.x === end.x && start.y === end.y
                  ? []
                  : selectableUnits(project, page, groupMembers)
                      .filter((unit) =>
                        unit
                          .flatMap((m) => m.points)
                          .every(
                            (p) =>
                              p.x >= b.left &&
                              p.x <= b.right &&
                              p.y >= b.top &&
                              p.y <= b.bottom,
                          ),
                      )
                      .flatMap((unit) => unit.map((m) => m.id));
              onSelect([...new Set([...initial, ...ids])]);
              resetEdit();
            }
            if (dragging.current) {
              dragging.current = false;
              onFinish();
            }
          }}
          onLostPointerCapture={() => {
            if (edit.current || marquee.current) resetEdit();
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
                markup={preview.find((v) => v.id === m.id) ?? m}
                projectPoint={projectPoint}
                scale={project.scales[page]}
                selected={selected.includes(m.id)}
                onSelect={
                  tool === "select" && !onPlace
                    ? (e) => startEdit(e, m)
                    : undefined
                }
              />
            ))}
          {tool === "select" &&
            !onPlace &&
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
          {selectionBox &&
            (() => {
              const a = projectPoint(selectionBox.start),
                b = projectPoint(selectionBox.end);
              return (
                <rect
                  data-testid="selection-box"
                  x={Math.min(a.x, b.x)}
                  y={Math.min(a.y, b.y)}
                  width={Math.abs(a.x - b.x)}
                  height={Math.abs(a.y - b.y)}
                  fill="#2563eb"
                  fillOpacity=".08"
                  stroke="#2563eb"
                  strokeWidth={1 / zoom}
                  strokeDasharray="4 3"
                  pointerEvents="none"
                />
              );
            })()}
          {draft && (
            <MarkupShape
              markup={draft}
              projectPoint={projectPoint}
              scale={project.scales[page]}
            />
          )}
        </svg>
      )}
      {(tool === "text-select" ||
        searchHighlights?.matches.some((m) => m.page === page)) &&
        textViewport &&
        currentRender &&
        completed.success && (
          <PDFTextLayer
            doc={doc}
            page={page}
            viewport={textViewport}
            selectionRef={textSelectionRef}
            onState={onTextState}
            selectable={tool === "text-select"}
            highlights={searchHighlights}
          />
        )}
    </div>
  );
}
