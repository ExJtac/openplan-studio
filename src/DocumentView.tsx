import LinkRectangle from "./navigation/LinkRectangle";
import LinkLayer from "./navigation/LinkLayer";
import type { PageLink, NavigationTarget } from "./navigation/targets";
import { usePageCanvas } from "./viewing/usePageCanvas";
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
  type RefObject,
} from "react";
import type { PageViewport, PDFDocumentProxy } from "pdfjs-dist";
import type { CaptionPlacement, Markup, Point, Project, Tool } from "./model";
import {
  cutoutMaterial,
  mapCutoutPoints,
  mapMarkupPoints,
  markupArc,
  markupGeometryPoints,
  withSegmentArc,
} from "./model";
import { ellipseFromCorners, type EllipseCutout } from "./ellipse-geometry";
import type { Cutout } from "./polygon-geometry";
import { pointBounds, sheetMarkups } from "./markup-editing";
import { MarkupShape, markupSegmentCommand } from "./MarkupShape";
import {
  fixedVertexCounts,
  vertexTools,
  type CutoutDrawing,
} from "./viewing/drawing-gestures";
import {
  captureCaptionPlacement,
  withCaptionPlacement,
  type CaptionTarget,
} from "./viewing/measurement-captions";

function EllipseOutline({
  shape,
  projectPoint,
  testId,
}: {
  shape: EllipseCutout;
  projectPoint: (point: Point) => Point;
  testId: string;
}) {
  const center = projectPoint(shape.center);
  const a = projectPoint(shape.axisA);
  const b = projectPoint(shape.axisB);
  return (
    <ellipse
      data-testid={testId}
      cx="0"
      cy="0"
      rx="1"
      ry="1"
      transform={`matrix(${a.x - center.x} ${a.y - center.y} ${b.x - center.x} ${b.y - center.y} ${center.x} ${center.y})`}
      vectorEffect="non-scaling-stroke"
      fill="none"
      stroke="#9a5700"
      strokeWidth="1.5"
      strokeDasharray="5 4"
      pointerEvents="none"
    />
  );
}

function moveCutoutHandle(
  cutout: Cutout,
  vertex: number,
  point: Point,
  dx: number,
  dy: number,
) {
  if (Array.isArray(cutout))
    return cutout.map((entry, index) => (index === vertex ? point : entry));
  if (vertex === 0)
    return mapCutoutPoints(cutout, (entry) => ({
      x: entry.x + dx,
      y: entry.y + dy,
    }));
  return { ...cutout, [vertex === 1 ? "axisA" : "axisB"]: point };
}

export default function DocumentView({
  surface,
  doc,
  page,
  rotation,
  zoom,
  project,
  tool,
  draft,
  cutoutDraft,
  selectedCutout,
  selectedSegment,
  arcEditing,
  selected,
  groupMembers,
  textSelectionRef,
  onTextState,
  searchHighlights,
  onHover,
  draftAnchor,
  onPoint,
  onPlace,
  onDrag,
  onFinish,
  onSelect,
  onSelectCaption,
  showRegions,
  onError,
  onEdit,
  onCancel,
  onViewReady,
  links,
  onNavigate,
  onLinkRectangle,
}: {
  surface: RefObject<SVGSVGElement | null>;
  doc: PDFDocumentProxy;
  page: number;
  rotation: number;
  zoom: number;
  project: Project;
  tool: Tool;
  draft: Markup | null;
  cutoutDraft?: CutoutDrawing;
  selectedCutout?: number;
  selectedSegment?: number;
  arcEditing?: { through?: Point; preview?: Markup };
  selected: string[];
  groupMembers: boolean;
  textSelectionRef: Ref<PDFTextSelection>;
  onTextState: (state: TextSelectionState) => void;
  searchHighlights: SearchHighlights | null;
  onHover: (p: Point | null) => void;
  draftAnchor?: Point;
  onPoint: (p: Point) => void;
  onPlace?: (p: Point) => void;
  onDrag: (p: Point) => void;
  onFinish: () => void;
  onSelect: (ids: string[]) => void;
  onSelectCaption: (id: string, target: CaptionTarget) => void;
  showRegions: boolean;
  onError: (error: unknown) => void;
  onEdit: (updates: Map<string, Partial<Markup>>) => void;
  onCancel: () => void;
  onViewReady: (view: PageViewport, page: number, zoom: number) => void;
  links: PageLink[];
  onNavigate: (target: NavigationTarget) => void;
  onLinkRectangle?: (rect: PageLink["rect"]) => void;
}) {
  const dragging = useRef(false);
  const { canvas, view, ready, loading } = usePageCanvas(
    doc,
    page,
    rotation,
    zoom,
    onError,
  );
  const edit = useRef<{
    markups: Markup[];
    start: Point;
    vertex?: number;
    cutout?: number;
    segment?: number;
    caption?: { target: CaptionTarget; placement: CaptionPlacement };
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
  const drawingCutout = cutoutDraft !== undefined;
  const drawingArc = arcEditing !== undefined;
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
  }, [
    tool,
    page,
    rotation,
    zoom,
    doc,
    project,
    groupMembers,
    selectedCutout,
    selectedSegment,
    drawingCutout,
    drawingArc,
  ]);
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
  const textViewport = useMemo(
    () => view?.clone({ scale: zoom }),
    [view, zoom],
  );
  useLayoutEffect(() => {
    if (view) onViewReady(view, page, zoom);
  }, [view, page, zoom, onViewReady]);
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
  const drawingPoint = (e: React.PointerEvent) => {
    const p = point(e);
    if (cutoutDraft?.kind === "ellipse") return p;
    if (!e.shiftKey || !draftAnchor) return p;
    const a = projectPoint(draftAnchor),
      b = projectPoint(p);
    const angle =
      (Math.round(Math.atan2(b.y - a.y, b.x - a.x) / (Math.PI / 4)) * Math.PI) /
      4;
    const distance = Math.hypot(b.x - a.x, b.y - a.y);
    const [x, y] = view!.convertToPdfPoint(
      a.x + distance * Math.cos(angle),
      a.y + distance * Math.sin(angle),
    );
    return { x, y };
  };
  const startEdit = (
    e: React.PointerEvent<SVGElement>,
    m: Markup,
    handle?:
      | { vertex: number; cutout?: number }
      | { caption: CaptionTarget }
      | { segment: number },
  ) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    surface.current?.focus({ preventScroll: true });
    let ids: string[];
    try {
      ids = selectMarkup(project, m, selected, false, groupMembers);
      if (
        (!handle || "caption" in handle) &&
        (e.shiftKey || e.ctrlKey || e.metaKey)
      ) {
        onSelect(selectMarkup(project, m, selected, true, groupMembers));
        return;
      }
    } catch (error) {
      onError(error);
      return;
    }
    let caption: NonNullable<typeof edit.current>["caption"];
    if (handle && "caption" in handle && ids.length === 1) {
      caption = {
        target: handle.caption,
        placement: captureCaptionPlacement(m, handle.caption, view!),
      };
      onSelectCaption(m.id, handle.caption);
    }
    if (!caption && (!handle || "caption" in handle) && selected.includes(m.id))
      ids = selected;
    if (!selected.includes(m.id) || (caption && selected.length !== 1))
      onSelect(ids);
    edit.current = {
      markups: sheetMarkups(project, page).filter((v) => ids.includes(v.id)),
      start: point(e),
      vertex: handle && "vertex" in handle ? handle.vertex : undefined,
      cutout: handle && "vertex" in handle ? handle.cutout : undefined,
      segment: handle && "segment" in handle ? handle.segment : undefined,
      caption,
    };
    surface.current!.setPointerCapture(e.pointerId);
  };
  const selectedShape =
    selected.length === 1
      ? (preview.find((m) => m.id === selected[0]) ??
        sheetMarkups(project, page).find((m) => m.id === selected[0]))
      : undefined;
  const selectedCutter =
    selectedCutout === undefined
      ? undefined
      : selectedShape?.cutouts?.[selectedCutout];
  const selectedEllipse =
    selectedCutter && !Array.isArray(selectedCutter) ? selectedCutter : null;
  const cutterHandles = selectedEllipse
    ? [selectedEllipse.center, selectedEllipse.axisA, selectedEllipse.axisB]
    : Array.isArray(selectedCutter)
      ? selectedCutter
      : [];
  const isClickTool =
    tool === "select" ||
    tool === "text" ||
    tool === "count" ||
    vertexTools.has(tool);
  const selecting =
    tool === "select" && !onPlace && !drawingCutout && !drawingArc;
  const segmentMarkup = arcEditing?.preview ?? selectedShape;
  const segmentCommand =
    view && segmentMarkup && selectedSegment !== undefined
      ? markupSegmentCommand(segmentMarkup, selectedSegment, projectPoint)
      : null;
  const segmentStart =
    segmentCommand && segmentMarkup && selectedSegment !== undefined
      ? projectPoint(segmentMarkup.points[selectedSegment])
      : null;
  const arcMidpoint =
    selectedSegment === undefined
      ? undefined
      : selectedShape?.segmentArcs?.[selectedSegment]?.midpoint;
  const midpointHandle = view && arcMidpoint && projectPoint(arcMidpoint);
  const through =
    view && arcEditing?.through && projectPoint(arcEditing.through);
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
      {view && ready && (
        <svg
          ref={surface}
          style={tool === "text-select" ? { pointerEvents: "none" } : undefined}
          data-testid="drawing-surface"
          tabIndex={-1}
          data-source-page={page + 1}
          className={"drawing-surface " + (selecting ? "" : "crosshair")}
          viewBox={`0 0 ${view.width} ${view.height}`}
          onPointerDown={(e) => {
            if (e.button !== 0 || tool === "text-select" || tool === "hand")
              return;
            e.preventDefault();
            if (cutoutDraft) {
              onPoint(drawingPoint(e));
              return;
            }
            e.currentTarget.focus({ preventScroll: true });
            if (drawingArc) {
              onPoint(point(e));
              return;
            }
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
            onPoint(drawingPoint(e));
          }}
          onPointerMove={(e) => {
            if (edit.current) {
              const { markups, start, vertex, cutout, caption, segment } =
                edit.current;
              const p = point(e);
              const dx = p.x - start.x,
                dy = p.y - start.y;
              previewRef.current =
                dx === 0 && dy === 0
                  ? []
                  : markups.map((markup) => {
                      if (caption)
                        return {
                          ...markup,
                          captionPlacements: withCaptionPlacement(
                            markup,
                            caption.target,
                            {
                              ...caption.placement,
                              offset: {
                                x: caption.placement.offset.x + dx,
                                y: caption.placement.offset.y + dy,
                              },
                            },
                          ),
                        };
                      if (segment !== undefined) {
                        const arc = markup.segmentArcs?.[segment];
                        return arc
                          ? {
                              ...markup,
                              segmentArcs: withSegmentArc(markup, segment, {
                                ...arc,
                                midpoint: {
                                  x: arc.midpoint.x + dx,
                                  y: arc.midpoint.y + dy,
                                },
                              }),
                            }
                          : markup;
                      }
                      if (vertex === undefined)
                        return {
                          ...markup,
                          ...mapMarkupPoints(markup, (v) => ({
                            x: v.x + dx,
                            y: v.y + dy,
                          })),
                        };
                      const replaceVertex = (v: Point, i: number) =>
                        i === vertex ? p : v;
                      if (cutout !== undefined)
                        return {
                          ...markup,
                          cutouts: markup.cutouts?.map((cutter, i) =>
                            i === cutout
                              ? moveCutoutHandle(cutter, vertex, p, dx, dy)
                              : cutter,
                          ),
                        };
                      return {
                        ...markup,
                        points: markup.points.map(replaceVertex),
                      };
                    });
              setPreview(previewRef.current);
            } else if (marquee.current) {
              marquee.current.end = point(e);
              setSelectionBox({ ...marquee.current });
            } else if (dragging.current) onDrag(point(e));
            else if (drawingArc) onHover(point(e));
            else if (cutoutDraft || (isClickTool && draft))
              onHover(drawingPoint(e));
          }}
          onPointerLeave={() => onHover(null)}
          onDoubleClick={(e) => {
            if (
              cutoutDraft ||
              (vertexTools.has(tool) && !fixedVertexCounts[tool])
            ) {
              e.preventDefault();
              onFinish();
            }
          }}
          onPointerUp={() => {
            if (edit.current) {
              const { caption, cutout, vertex, segment } = edit.current;
              if (previewRef.current.length)
                onEdit(
                  new Map(
                    previewRef.current.map((m) => [
                      m.id,
                      caption
                        ? { captionPlacements: m.captionPlacements }
                        : segment !== undefined
                          ? { segmentArcs: m.segmentArcs }
                          : cutout !== undefined
                            ? { cutouts: m.cutouts }
                            : {
                                points: m.points,
                                ...(vertex === undefined &&
                                  m.cutouts && { cutouts: m.cutouts }),
                                ...(vertex === undefined &&
                                  m.segmentArcs && {
                                    segmentArcs: m.segmentArcs,
                                  }),
                              },
                    ]),
                  ),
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
                          .flatMap(markupGeometryPoints)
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
          {links.length > 0 && selecting && (
            <LinkLayer
              links={links}
              project={project}
              view={view}
              onNavigate={onNavigate}
            />
          )}
          {project.markups
            .filter(
              (m) => m.page === page && !project.hiddenLayers.includes(m.layer),
            )
            .map((m) => {
              const candidate =
                preview.find((v) => v.id === m.id) ??
                (arcEditing?.preview?.id === m.id
                  ? arcEditing.preview
                  : undefined);
              const material = candidate && cutoutMaterial(candidate);
              const invalidArc =
                candidate?.segmentArcs &&
                Object.keys(candidate.segmentArcs).some(
                  (index) => !markupArc(candidate, Number(index)),
                );
              // Retain committed geometry during an invalid handle drag.
              const displayed =
                candidate && (!material || material.ok) && !invalidArc
                  ? candidate
                  : m;
              return (
                <MarkupShape
                  key={m.id}
                  markup={displayed}
                  projectPoint={projectPoint}
                  scale={project.scales[page]}
                  selected={selected.includes(m.id)}
                  onSelect={selecting ? (e) => startEdit(e, m) : undefined}
                  onSelectCaption={
                    selecting
                      ? (e, caption) => startEdit(e, m, { caption })
                      : undefined
                  }
                />
              );
            })}
          {selecting &&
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
                  onPointerDown={(e) =>
                    startEdit(e, selectedShape, { vertex: i })
                  }
                />
              );
            })}
          {(selecting || drawingArc) && segmentStart && (
            <path
              data-testid="selected-polylength-segment"
              d={`M ${segmentStart.x},${segmentStart.y} ${segmentCommand}`}
              fill="none"
              stroke="#2563eb"
              strokeWidth={1.5 / zoom}
              strokeDasharray={`${5 / zoom} ${4 / zoom}`}
              pointerEvents="none"
            />
          )}
          {selecting &&
            selectedShape &&
            selectedSegment !== undefined &&
            midpointHandle && (
              <circle
                data-testid="arc-midpoint-handle"
                cx={midpointHandle.x}
                cy={midpointHandle.y}
                r={5 / zoom}
                fill="#fff6c9"
                stroke="#9a5700"
                strokeWidth={1.5 / zoom}
                style={{ cursor: "crosshair" }}
                onPointerDown={(e) =>
                  startEdit(e, selectedShape, { segment: selectedSegment })
                }
              >
                <title>Move arc midpoint</title>
              </circle>
            )}
          {through && (
            <circle
              data-testid="arc-through-point"
              cx={through.x}
              cy={through.y}
              r={4 / zoom}
              fill={arcEditing?.preview ? "#2563eb" : "#9a5700"}
              pointerEvents="none"
            />
          )}
          {selecting && selectedEllipse && (
            <EllipseOutline
              shape={selectedEllipse}
              projectPoint={projectPoint}
              testId="selected-cutout-outline"
            />
          )}
          {selecting && Array.isArray(selectedCutter) && (
            <polygon
              data-testid="selected-cutout-outline"
              points={selectedCutter
                .map(projectPoint)
                .map(({ x, y }) => `${x},${y}`)
                .join(" ")}
              fill="none"
              stroke="#9a5700"
              strokeWidth={1.5 / zoom}
              strokeDasharray={`${5 / zoom} ${4 / zoom}`}
              pointerEvents="none"
            />
          )}
          {selecting &&
            selectedShape &&
            selectedCutout !== undefined &&
            cutterHandles.map((p, i) => {
              const v = projectPoint(p);
              return (
                <circle
                  key={i}
                  data-testid={`cutout-vertex-${i}`}
                  cx={v.x}
                  cy={v.y}
                  r={4 / zoom}
                  fill="#fff6c9"
                  stroke="#9a5700"
                  strokeWidth={1.5 / zoom}
                  style={{ cursor: "crosshair" }}
                  onPointerDown={(e) =>
                    startEdit(e, selectedShape, {
                      vertex: i,
                      cutout: selectedCutout,
                    })
                  }
                >
                  {selectedEllipse && (
                    <title>
                      {i === 0
                        ? "Move ellipse center"
                        : `Ellipse radius handle ${i}`}
                    </title>
                  )}
                </circle>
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
          {cutoutDraft?.kind === "ellipse" &&
            cutoutDraft.points.length === 2 && (
              <EllipseOutline
                shape={ellipseFromCorners(
                  cutoutDraft.points[0],
                  cutoutDraft.points[1],
                )}
                projectPoint={projectPoint}
                testId="cutout-draft"
              />
            )}
          {cutoutDraft?.kind === "polygon" && cutoutDraft.points.length > 0 && (
            <path
              data-testid="cutout-draft"
              d={`M ${cutoutDraft.points
                .map(projectPoint)
                .map((p) => `${p.x},${p.y}`)
                .join(" L ")}${cutoutDraft.points.length > 2 ? " Z" : ""}`}
              fill="none"
              stroke="#9a5700"
              strokeWidth={2 / zoom}
              strokeDasharray="4 3"
              pointerEvents="none"
            />
          )}
          {onLinkRectangle && (
            <LinkRectangle view={view} onComplete={onLinkRectangle} />
          )}
        </svg>
      )}
      {(tool === "text-select" ||
        searchHighlights?.matches.some((m) => m.page === page)) &&
        textViewport &&
        ready && (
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
