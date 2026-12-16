import { imageFrame, resizeImageFrame } from "./image-markup/geometry";
import type { ImageRendition } from "./image-markup/rendition";
import LinkRectangle, { PaperRectangle } from "./navigation/LinkRectangle";
import type { ViewBounds } from "./appearance";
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
  useEffectEvent,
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
  mapMarkupPoints,
  markupArc,
  markupGeometryPoints,
  withSegmentArc,
} from "./model";
import { ellipseFromCorners, type EllipseCutout } from "./ellipse-geometry";
import type { Cutout } from "./polygon-geometry";
import { pointBounds, sheetMarkups } from "./markup-editing";
import { MarkupShape, markupSegmentCommand } from "./MarkupShape";
import { ToolPlacementPreview } from "./tool-preview/ToolPlacementPreview";
import type { ImageAssets } from "./image-markup/assets";
import {
  moveBoxedTextHandle,
  resolveBoxedText,
  type BoxedTextHandle,
} from "./callout/geometry";
import { isBoxedTextKind } from "./callout/markup";
import type { CursorReadout } from "./viewing/live-readout";
import CursorReadoutLayer from "./viewing/CursorReadoutLayer";
import {
  nearestMarkupSnap,
  projectSnapTargets,
  snapClientPoint,
  snapsDrawingTool,
  type SnapTarget,
  type SnapFrame,
} from "./viewing/markup-snapping";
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
import TransformHandles from "./markup-transform/TransformHandles";
import {
  dragTransform,
  rotationStep,
  transformFrame,
  type TransformFrame,
  type TransformHandle,
} from "./markup-transform/handles";
import {
  transformUpdates,
  type SelectionTransform,
} from "./markup-transform/transform";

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
  snapped: boolean,
) {
  if (Array.isArray(cutout))
    return cutout.map((entry, index) => (index === vertex ? point : entry));
  if (vertex === 0) {
    const move = (entry: Point) => ({ x: entry.x + dx, y: entry.y + dy });
    return {
      ...cutout,
      center: snapped ? point : move(cutout.center),
      axisA: move(cutout.axisA),
      axisB: move(cutout.axisB),
    };
  }
  return { ...cutout, [vertex === 1 ? "axisA" : "axisB"]: point };
}

export default function DocumentView({
  surface,
  doc,
  page,
  rotation,
  zoom,
  project,
  snapping,
  tool,
  draft,
  draftImagePixels,
  stagedPlacementPoints,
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
  cursorReadout,
  onPoint,
  onPlace,
  placementPreview,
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
  snapshotRectangle,
}: {
  surface: RefObject<SVGSVGElement | null>;
  doc: PDFDocumentProxy;
  page: number;
  rotation: number;
  zoom: number;
  project: Project;
  snapping?: {
    workspace: RefObject<HTMLDivElement | null>;
    guide: SnapTarget | null;
    onGuide: (target: SnapTarget | null) => void;
    parentId?: string;
  };
  tool: Tool;
  draft: Markup | null;
  draftImagePixels?: ImageRendition;
  stagedPlacementPoints?: Point[];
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
  cursorReadout?: CursorReadout;
  onPoint: (p: Point) => void;
  onPlace?: (p: Point) => void;
  placementPreview?: { markups: Markup[]; imageAssets?: ImageAssets };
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
  snapshotRectangle?: {
    selection?: ViewBounds;
    onComplete: (bounds: ViewBounds) => void;
  };
}) {
  const dragging = useRef(false);
  const calibrationPress = useRef<{ x: number; y: number } | null>(null);
  const {
    host: rasterHost,
    view,
    ready,
    loading,
  } = usePageCanvas(doc, page, rotation, zoom, onError);
  const edit = useRef<{
    markups: Markup[];
    start: Point;
    vertex?: number;
    cutout?: number;
    segment?: number;
    boxedTextHandle?: BoxedTextHandle;
    imageCorner?: true;
    control?: { point: Point; relative: boolean; markupId: string };
    caption?: { target: CaptionTarget; placement: CaptionPlacement };
  } | null>(null);
  const previewRef = useRef<Markup[]>([]);
  const [preview, setPreview] = useState<Markup[]>([]);
  // A drag of the selection frame: one resize or rotation of every selected
  // markup, committed as a single edit on release.
  const frameEdit = useRef<{
    markups: Markup[];
    frame: TransformFrame;
    handle: TransformHandle;
    start: Point;
    updates: Map<string, Partial<Markup>>;
  } | null>(null);
  const [frameDrag, setFrameDrag] = useState<{
    handle: TransformHandle;
    transform: SelectionTransform;
  } | null>(null);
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
  const snapEnabled = snapping !== undefined;
  const visibleMarkups = useMemo(
    () => sheetMarkups(project, page),
    [project, page],
  );
  const snapCandidates = useMemo(() => {
    if (!snapEnabled || !view || !ready) return [];
    return projectSnapTargets(
      visibleMarkups,
      (point) => {
        const [x, y] = view.convertToViewportPoint(point.x, point.y);
        return { x, y };
      },
      view.width,
      view.height,
    );
  }, [snapEnabled, view, ready, visibleMarkups]);
  const clearGuide = () => snapping?.onGuide(null);
  const resetEdit = () => {
    edit.current = null;
    frameEdit.current = null;
    setFrameDrag(null);
    previewRef.current = [];
    setPreview([]);
    marquee.current = null;
    setSelectionBox(null);
  };
  const cancelInterruptedDrag = () => {
    if (!dragging.current) return;
    dragging.current = false;
    onCancel();
  };
  const cancelDragAfterViewChange = useEffectEvent(cancelInterruptedDrag);
  useEffect(() => {
    resetEdit();
    cancelDragAfterViewChange();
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
    snapEnabled,
  ]);
  useEffect(() => () => cancelDragAfterViewChange(), []);
  useEffect(() => {
    if (
      (edit.current ?? frameEdit.current)?.markups.some(
        (m) => !selected.includes(m.id),
      )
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
  const pointerSample = (e: { clientX: number; clientY: number }) => {
    const rect = surface.current!.getBoundingClientRect();
    const scaleX = rect.width / view!.width;
    const scaleY = rect.height / view!.height;
    const [x, y] = view!.convertToPdfPoint(
      ((e.clientX - rect.left) * view!.width) / rect.width,
      ((e.clientY - rect.top) * view!.height) / rect.height,
    );
    return {
      pdf: { x, y },
      client: { x: e.clientX, y: e.clientY },
      frame: { left: rect.left, top: rect.top, scaleX, scaleY },
    };
  };
  const point = (e: { clientX: number; clientY: number }) =>
    pointerSample(e).pdf;
  const resolvePoint = (
    sample: ReturnType<typeof pointerSample>,
    aimed = sample.pdf,
    excluded = snapping?.parentId ? [snapping.parentId] : [],
  ) => {
    const workspace = snapping?.workspace.current;
    if (!snapping) return { point: aimed, snapped: false };
    let target: SnapTarget | null = null;
    if (workspace && snapCandidates.length) {
      const rect = workspace.getBoundingClientRect();
      const left = rect.left + workspace.clientLeft;
      const top = rect.top + workspace.clientTop;
      const clip = {
        left,
        top,
        right: left + workspace.clientWidth,
        bottom: top + workspace.clientHeight,
      };
      const frame: SnapFrame = { ...sample.frame, clip };
      const { x, y } = sample.client;
      if (
        x >= clip.left &&
        x <= clip.right &&
        y >= clip.top &&
        y <= clip.bottom
      ) {
        const client =
          aimed === sample.pdf
            ? sample.client
            : snapClientPoint(projectPoint(aimed), frame);
        target = nearestMarkupSnap(client, snapCandidates, frame, excluded);
      }
    }
    snapping.onGuide(target);
    return { point: target?.point ?? aimed, snapped: target !== null };
  };
  const drawingPoint = (e: React.PointerEvent, allowSnap: boolean) => {
    const sample = pointerSample(e);
    const p = sample.pdf;
    if (tool === "image" && draftAnchor) {
      clearGuide();
      return p;
    }
    if (
      tool !== "arc" &&
      !isBoxedTextKind(tool) &&
      cutoutDraft?.kind !== "ellipse" &&
      e.shiftKey &&
      draftAnchor
    ) {
      clearGuide();
      const a = projectPoint(draftAnchor),
        b = projectPoint(p);
      const angle =
        Math.round(Math.atan2(b.y - a.y, b.x - a.x) / (Math.PI / 4)) *
        (Math.PI / 4);
      const distance = Math.hypot(b.x - a.x, b.y - a.y);
      const [x, y] = view!.convertToPdfPoint(
        a.x + distance * Math.cos(angle),
        a.y + distance * Math.sin(angle),
      );
      return { x, y };
    }
    return allowSnap ? resolvePoint(sample).point : p;
  };
  const editAt = (e: React.PointerEvent) => {
    const current = edit.current!;
    const {
      markups,
      start,
      vertex,
      cutout,
      caption,
      segment,
      control,
      boxedTextHandle,
      imageCorner,
    } = current;
    const sample = pointerSample(e);
    let dx = sample.pdf.x - start.x,
      dy = sample.pdf.y - start.y;
    if (dx === 0 && dy === 0) {
      clearGuide();
      return [];
    }
    const aimed = control?.relative
      ? { x: control.point.x + dx, y: control.point.y + dy }
      : sample.pdf;
    const result =
      control && !imageCorner
        ? resolvePoint(
            sample,
            aimed,
            markups.map((markup) => markup.id),
          )
        : { point: aimed, snapped: false };
    const p = result.point;
    if (result.snapped && control) {
      if (p.x === control.point.x && p.y === control.point.y) return [];
      if (control.relative) {
        dx = p.x - control.point.x;
        dy = p.y - control.point.y;
      }
    }
    return markups.map((markup) => {
      if (caption)
        return {
          ...markup,
          captionPlacements: withCaptionPlacement(markup, caption.target, {
            ...caption.placement,
            offset: {
              x: caption.placement.offset.x + dx,
              y: caption.placement.offset.y + dy,
            },
          }),
        };
      const snappedControl = result.snapped && markup.id === control?.markupId;
      if (imageCorner && markup.kind === "image") {
        const frame = imageFrame(markup.points);
        return frame.ok
          ? { ...markup, points: resizeImageFrame(frame, p) }
          : markup;
      }
      if (boxedTextHandle && isBoxedTextKind(markup.kind)) {
        const geometry = resolveBoxedText(markup.kind, markup.points);
        return geometry.ok
          ? {
              ...markup,
              points: moveBoxedTextHandle(geometry, boxedTextHandle, p),
            }
          : markup;
      }
      if (segment !== undefined) {
        const arc = markup.segmentArcs?.[segment];
        return arc
          ? {
              ...markup,
              segmentArcs: withSegmentArc(markup, segment, {
                ...arc,
                midpoint: snappedControl
                  ? p
                  : { x: arc.midpoint.x + dx, y: arc.midpoint.y + dy },
              }),
            }
          : markup;
      }
      if (vertex === undefined)
        return {
          ...markup,
          ...mapMarkupPoints(markup, (v) => ({ x: v.x + dx, y: v.y + dy })),
        };
      if (cutout !== undefined)
        return {
          ...markup,
          cutouts: markup.cutouts?.map((cutter, i) =>
            i === cutout
              ? moveCutoutHandle(cutter, vertex, p, dx, dy, snappedControl)
              : cutter,
          ),
        };
      return {
        ...markup,
        points: markup.points.map((v, i) => (i === vertex ? p : v)),
      };
    });
  };
  const startEdit = (
    e: React.PointerEvent<SVGElement>,
    m: Markup,
    handle?:
      | { vertex: number; cutout?: number }
      | { caption: CaptionTarget }
      | { segment: number }
      | { boxedText: BoxedTextHandle }
      | { imageCorner: true },
  ) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    surface.current?.focus({ preventScroll: true });
    clearGuide();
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
    const vertex = handle && "vertex" in handle ? handle.vertex : undefined;
    const cutout = handle && "vertex" in handle ? handle.cutout : undefined;
    const segment = handle && "segment" in handle ? handle.segment : undefined;
    const boxedTextHandle =
      handle && "boxedText" in handle ? handle.boxedText : undefined;
    const imageCorner =
      handle && "imageCorner" in handle ? handle.imageCorner : undefined;
    let control: NonNullable<typeof edit.current>["control"];
    if (imageCorner) {
      const frame = imageFrame(m.points);
      if (!frame.ok) return;
      control = { point: frame.corners[2], relative: true, markupId: m.id };
    } else if (boxedTextHandle && isBoxedTextKind(m.kind)) {
      const geometry = resolveBoxedText(m.kind, m.points);
      if (!geometry.ok) return;
      const anchor =
        boxedTextHandle === "tip"
          ? geometry.leader?.tip
          : boxedTextHandle === "box"
            ? geometry.box.center
            : geometry.box.corners[2];
      if (!anchor) return;
      control = {
        point: anchor,
        relative: true,
        markupId: m.id,
      };
    } else if (segment !== undefined) {
      const arc = m.segmentArcs?.[segment];
      if (arc)
        control = { point: arc.midpoint, relative: true, markupId: m.id };
    } else if (vertex !== undefined) {
      const cutter = cutout === undefined ? undefined : m.cutouts?.[cutout];
      if (cutter && !Array.isArray(cutter)) {
        const anchors = [cutter.center, cutter.axisA, cutter.axisB];
        control = {
          point: anchors[vertex],
          relative: vertex === 0,
          markupId: m.id,
        };
      } else {
        control = {
          point: (cutter ?? m.points)[vertex],
          relative: false,
          markupId: m.id,
        };
      }
    }
    edit.current = {
      markups: visibleMarkups.filter((v) => ids.includes(v.id)),
      start: point(e),
      vertex,
      cutout,
      segment,
      boxedTextHandle,
      imageCorner,
      control,
      caption,
    };
    surface.current!.setPointerCapture(e.pointerId);
  };
  const viewPoint = (e: { clientX: number; clientY: number }) => {
    const rect = surface.current!.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) * view!.width) / rect.width,
      y: ((e.clientY - rect.top) * view!.height) / rect.height,
    };
  };
  const selectionFrame = useMemo(() => {
    if (!view) return undefined;
    const markups = visibleMarkups.filter((m) => selected.includes(m.id));
    const frame = transformFrame(markups, view);
    return frame && { markups, frame };
  }, [view, visibleMarkups, selected]);
  const startFrameEdit = (
    e: React.PointerEvent<SVGElement>,
    handle: TransformHandle,
  ) => {
    if (e.button !== 0 || !selectionFrame) return;
    e.preventDefault();
    e.stopPropagation();
    surface.current?.focus({ preventScroll: true });
    clearGuide();
    frameEdit.current = {
      ...selectionFrame,
      handle,
      start: viewPoint(e),
      updates: new Map(),
    };
    surface.current!.setPointerCapture(e.pointerId);
  };
  const frameAt = (e: React.PointerEvent) => {
    const current = frameEdit.current!;
    const transform = dragTransform(
      current.handle,
      current.frame.bounds,
      current.start,
      viewPoint(e),
      e.shiftKey ? rotationStep : undefined,
    );
    let updates: typeof current.updates;
    try {
      updates = transformUpdates(current.markups, view!, transform);
    } catch {
      // Keep the last valid preview while the pointer asks for bad geometry.
      return;
    }
    current.updates = updates;
    previewRef.current = current.markups.map((m) => ({
      ...m,
      ...updates.get(m.id),
    }));
    setPreview(previewRef.current);
    setFrameDrag({ handle: current.handle, transform });
  };
  const selectedShape =
    selected.length === 1
      ? (preview.find((m) => m.id === selected[0]) ??
        visibleMarkups.find((m) => m.id === selected[0]))
      : undefined;
  const committedImage =
    selectedShape?.kind === "image"
      ? visibleMarkups.find((markup) => markup.id === selectedShape.id)
      : undefined;
  const previewImageFrame = committedImage && imageFrame(selectedShape!.points);
  const imageHandleFrame = previewImageFrame?.ok
    ? previewImageFrame
    : committedImage && imageFrame(committedImage.points);
  const imageHandle =
    view && imageHandleFrame?.ok
      ? projectPoint(imageHandleFrame.corners[2])
      : undefined;
  const committedBoxedText =
    selectedShape && isBoxedTextKind(selectedShape.kind)
      ? visibleMarkups.find((m) => m.id === selectedShape.id)
      : undefined;
  const previewBoxedText =
    selectedShape && isBoxedTextKind(selectedShape.kind)
      ? resolveBoxedText(selectedShape.kind, selectedShape.points)
      : null;
  const selectedBoxedText = previewBoxedText?.ok
    ? previewBoxedText
    : committedBoxedText && isBoxedTextKind(committedBoxedText.kind)
      ? resolveBoxedText(committedBoxedText.kind, committedBoxedText.points)
      : null;
  const boxedHandles: [BoxedTextHandle, string, Point][] = [];
  if (selectedBoxedText?.ok) {
    if (selectedBoxedText.leader) {
      boxedHandles.push(
        ["tip", "Move leader tip", selectedBoxedText.leader.tip],
        ["box", "Move text box", selectedBoxedText.box.center],
      );
    }
    boxedHandles.push([
      "corner",
      "Resize text box",
      selectedBoxedText.box.corners[2],
    ]);
  }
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
  const snapLocation =
    view && snapping?.guide && projectPoint(snapping.guide.point);
  const snapsTool = snapsDrawingTool(tool);
  const readoutAt =
    view && ready && cursorReadout?.lines.length
      ? projectPoint(cursorReadout.at)
      : null;
  return (
    <div
      className="sheet"
      data-testid="sheet"
      style={{
        width: (view?.width ?? 800) * zoom,
        height: (view?.height ?? 600) * zoom,
      }}
    >
      <div ref={rasterHost} style={{ display: "contents" }} />
      {loading && (
        <div className="rendering" role="status">
          <span>Rendering page…</span>
        </div>
      )}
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
              const p = drawingPoint(e, true);
              clearGuide();
              onPoint(p);
              return;
            }
            e.currentTarget.focus({ preventScroll: true });
            if (drawingArc || onPlace) {
              const p = resolvePoint(pointerSample(e)).point;
              clearGuide();
              (onPlace ?? onPoint)(p);
              return;
            }
            if (tool === "select") {
              clearGuide();
              const p = point(e);
              const initial =
                e.shiftKey || e.ctrlKey || e.metaKey ? selected : [];
              marquee.current = { start: p, end: p, initial };
              onSelect(initial);
              e.currentTarget.setPointerCapture(e.pointerId);
              return;
            }
            if (tool === "calibrate") {
              if (draft) {
                onDrag(drawingPoint(e, snapsTool));
                clearGuide();
                onFinish();
                return;
              }
              calibrationPress.current = { x: e.clientX, y: e.clientY };
            }
            e.currentTarget.setPointerCapture(e.pointerId);
            dragging.current = !isClickTool;
            const p = drawingPoint(e, snapsTool);
            clearGuide();
            onPoint(p);
          }}
          onPointerMove={(e) => {
            if (frameEdit.current) frameAt(e);
            else if (edit.current) {
              previewRef.current = editAt(e);
              setPreview(previewRef.current);
            } else if (marquee.current) {
              marquee.current.end = point(e);
              setSelectionBox({ ...marquee.current });
            } else if (tool === "calibrate" && draft) {
              onDrag(drawingPoint(e, snapsTool));
            } else if (dragging.current) {
              const sample = pointerSample(e);
              onDrag(snapsTool ? resolvePoint(sample).point : sample.pdf);
            } else if (drawingArc)
              onHover(resolvePoint(pointerSample(e)).point);
            else if (
              cutoutDraft ||
              (isClickTool && (draft || stagedPlacementPoints?.length))
            )
              onHover(drawingPoint(e, !!cutoutDraft || snapsTool));
            // A placement owner shows its result at the resolved pointer.
            else if (onPlace) onHover(resolvePoint(pointerSample(e)).point);
            else if (snapEnabled && snapsTool) drawingPoint(e, true);
          }}
          onPointerLeave={() => {
            clearGuide();
            onHover(null);
          }}
          onDoubleClick={(e) => {
            if (
              cutoutDraft ||
              (vertexTools.has(tool) && !fixedVertexCounts[tool])
            ) {
              e.preventDefault();
              onFinish();
            }
          }}
          onPointerUp={(e) => {
            if (frameEdit.current) {
              const { updates } = frameEdit.current;
              if (updates.size) onEdit(updates);
              resetEdit();
            }
            if (edit.current) {
              const { caption, cutout, vertex, segment, control } =
                edit.current;
              const final =
                control && (snapEnabled || edit.current.imageCorner)
                  ? editAt(e)
                  : previewRef.current;
              if (final.length)
                onEdit(
                  new Map(
                    final.map((m) => [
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
              if (tool === "calibrate") {
                const start = calibrationPress.current;
                calibrationPress.current = null;
                clearGuide();
                // A click pins the start while a drag finishes on release.
                if (
                  start &&
                  Math.hypot(e.clientX - start.x, e.clientY - start.y) < 3
                )
                  return;
                onDrag(drawingPoint(e, snapsTool));
              } else if (snapEnabled && snapsTool)
                onDrag(resolvePoint(pointerSample(e)).point);
              onFinish();
            }
            clearGuide();
          }}
          onLostPointerCapture={() => {
            clearGuide();
            cancelInterruptedDrag();
            if (edit.current || frameEdit.current || marquee.current)
              resetEdit();
          }}
          onPointerCancel={() => {
            clearGuide();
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
          {visibleMarkups.map((m) => {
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
            const invalidImage =
              candidate?.kind === "image" && !imageFrame(candidate.points).ok;
            const invalidBoxedText =
              candidate &&
              isBoxedTextKind(candidate.kind) &&
              !resolveBoxedText(candidate.kind, candidate.points).ok;
            // Retain committed geometry during an invalid handle drag.
            const displayed =
              candidate &&
              (!material || material.ok) &&
              !invalidArc &&
              !invalidImage &&
              !invalidBoxedText
                ? candidate
                : m;
            return (
              <MarkupShape
                key={m.id}
                markup={displayed}
                imageAssets={project.imageAssets}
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
            selectionFrame &&
            selectedCutout === undefined &&
            selectedSegment === undefined &&
            (frameDrag || !preview.length) && (
              <TransformHandles
                bounds={selectionFrame.frame.bounds}
                zoom={zoom}
                dragging={frameDrag ?? undefined}
                onStart={startFrameEdit}
              />
            )}
          {selecting &&
            selectedShape &&
            selectedShape.kind !== "image" &&
            !isBoxedTextKind(selectedShape.kind) &&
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
          {selecting && committedImage && imageHandle && (
            <circle
              data-testid="image-corner-handle"
              aria-label="Resize image"
              cx={imageHandle.x}
              cy={imageHandle.y}
              r={5 / zoom}
              fill="white"
              stroke="#2563eb"
              strokeWidth={1.5 / zoom}
              style={{ cursor: "crosshair" }}
              onPointerDown={(event) =>
                startEdit(event, committedImage, { imageCorner: true })
              }
            />
          )}
          {selecting &&
            committedBoxedText &&
            boxedHandles.map(([handle, label, point]) => {
              const position = projectPoint(point);
              return (
                <circle
                  key={handle}
                  data-testid={`${committedBoxedText.kind}-${handle}-handle`}
                  aria-label={label}
                  cx={position.x}
                  cy={position.y}
                  r={5 / zoom}
                  fill="white"
                  stroke="#2563eb"
                  strokeWidth={1.5 / zoom}
                  style={{ cursor: handle === "box" ? "move" : "crosshair" }}
                  onPointerDown={(event) =>
                    startEdit(event, committedBoxedText, { boxedText: handle })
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
          {stagedPlacementPoints?.map((point, index) => {
            const p = projectPoint(point);
            return (
              <circle
                key={index}
                data-testid={`${tool}-placement-point`}
                cx={p.x}
                cy={p.y}
                r={4 / zoom}
                fill="white"
                stroke="#2563eb"
                strokeWidth={1.5 / zoom}
                pointerEvents="none"
                aria-hidden="true"
              />
            );
          })}
          {placementPreview && (
            <ToolPlacementPreview
              markups={placementPreview.markups}
              imageAssets={placementPreview.imageAssets}
              projectPoint={projectPoint}
              scale={project.scales[page]}
            />
          )}
          {draft && (
            <MarkupShape
              markup={draft}
              imagePixels={draftImagePixels}
              outlineOnly={isBoxedTextKind(draft.kind)}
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
          {snapLocation && snapping?.guide && (
            <rect
              data-testid="markup-snap-guide"
              data-target-kind={snapping.guide.kind}
              aria-hidden="true"
              x={snapLocation.x - 4 / zoom}
              y={snapLocation.y - 4 / zoom}
              width={8 / zoom}
              height={8 / zoom}
              transform={
                snapping.guide.kind === "midpoint"
                  ? `rotate(45 ${snapLocation.x} ${snapLocation.y})`
                  : undefined
              }
              fill="white"
              fillOpacity=".8"
              stroke="#075ba8"
              strokeWidth="1.5"
              vectorEffect="non-scaling-stroke"
              pointerEvents="none"
            />
          )}
          {onLinkRectangle && (
            <LinkRectangle view={view} onComplete={onLinkRectangle} />
          )}
          {snapshotRectangle && (
            <PaperRectangle
              view={view}
              label="Draw snapshot rectangle"
              selection={snapshotRectangle.selection}
              onComplete={snapshotRectangle.onComplete}
            />
          )}
        </svg>
      )}
      {readoutAt && (
        <CursorReadoutLayer
          readout={cursorReadout!}
          x={readoutAt.x * zoom}
          y={readoutAt.y * zoom}
        />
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
