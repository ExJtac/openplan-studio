import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { MarkupShape } from "../MarkupShape";
import { usePageCanvas } from "../viewing/usePageCanvas";
import type { ReviewDocument } from "./session";
import {
  paperPosition,
  reviewCenter,
  reviewScroll,
  reviewPadding,
  type ReviewCenter,
  type ReviewSize,
} from "./review-navigation";

export type ReviewMetrics = { zoom: number; fit: number };
export default function ReviewPane({
  side,
  document,
  page,
  rotation,
  zoom,
  center,
  showMarkups,
  onCenter,
  onMetrics,
}: {
  side: "left" | "right";
  document: ReviewDocument;
  page: number;
  rotation: number;
  zoom: number | null;
  center: ReviewCenter;
  showMarkups: boolean;
  onCenter: (side: "left" | "right", center: ReviewCenter) => void;
  onMetrics: (side: "left" | "right", metrics: ReviewMetrics) => void;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<ReviewSize>({ width: 1, height: 1 });
  const [error, setError] = useState("");
  const reportError = useCallback(
    (error: unknown) =>
      setError(error instanceof Error ? error.message : String(error)),
    [],
  );
  useLayoutEffect(() => {
    const element = viewport.current!;
    const observer = new ResizeObserver(([entry]) => {
      // Rounded client dimensions can make the fitted plane overflow a
      // fractional viewport and change the scrollbars the observer measures.
      const { width, height } = entry.contentRect;
      setSize({ width, height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const result = usePageCanvas(
    document.doc,
    page,
    (document.project.rotations[page] ?? 0) + rotation,
    zoom ?? {
      width: size.width - 2 * reviewPadding,
      height: size.height - 2 * reviewPadding,
    },
    reportError,
  );
  const { view } = result;
  const paper = {
    width: (view?.width ?? 1) * result.zoom,
    height: (view?.height ?? 1) * result.zoom,
  };
  const position = paperPosition(paper, size);
  const applied = useRef({ left: 0, top: 0 });
  const drag = useRef<{
    x: number;
    y: number;
    left: number;
    top: number;
  } | null>(null);
  useEffect(() => setError(""), [document.doc, page, rotation, zoom]);
  useLayoutEffect(() => {
    const element = viewport.current;
    if (!view || !element) return;
    const target = reviewScroll(center, paper, size);
    element.scrollTo(target.left, target.top);
    applied.current = { left: element.scrollLeft, top: element.scrollTop };
    onMetrics(side, {
      zoom: result.zoom,
      fit: Math.max(
        0.01,
        Math.min(
          4,
          (size.width - 48) / view.width,
          (size.height - 48) / view.height,
        ),
      ),
    });
  }, [
    view,
    result.zoom,
    center.x,
    center.y,
    size.width,
    size.height,
    side,
    onMetrics,
  ]);
  return (
    <div className="review-viewer">
      <div
        className="review-viewport"
        ref={viewport}
        tabIndex={0}
        aria-label={`${side === "left" ? "Left" : "Right"} drawing viewport`}
        onScroll={(event) => {
          if (!view) return;
          const element = event.currentTarget;
          const scroll = { left: element.scrollLeft, top: element.scrollTop };
          if (
            Math.abs(scroll.left - applied.current.left) < 1 &&
            Math.abs(scroll.top - applied.current.top) < 1
          )
            return;
          applied.current = scroll;
          onCenter(side, reviewCenter(scroll, paper, size));
        }}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          event.currentTarget.focus({ preventScroll: true });
          drag.current = {
            x: event.clientX,
            y: event.clientY,
            left: event.currentTarget.scrollLeft,
            top: event.currentTarget.scrollTop,
          };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (drag.current)
            event.currentTarget.scrollTo(
              drag.current.left + drag.current.x - event.clientX,
              drag.current.top + drag.current.y - event.clientY,
            );
        }}
        onPointerUp={(event) => {
          drag.current = null;
          if (event.currentTarget.hasPointerCapture(event.pointerId))
            event.currentTarget.releasePointerCapture(event.pointerId);
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
      >
        <div
          className="review-plane"
          style={{ width: position.width, height: position.height }}
        >
          <div
            className="review-paper"
            data-testid={`review-paper-${side}`}
            data-source-page={page + 1}
            data-paper-width={view?.width}
            data-paper-height={view?.height}
            data-zoom={result.zoom}
            style={{
              left: position.left,
              top: position.top,
              width: paper.width,
              height: paper.height,
            }}
          >
            <canvas
              ref={result.canvas}
              style={{
                ...result.raster,
                visibility: result.ready ? "visible" : "hidden",
              }}
            />
            {result.ready && view && (
              <svg
                data-testid={`review-surface-${side}`}
                viewBox={`0 0 ${view.width} ${view.height}`}
                aria-label={`${side} sheet markups`}
              >
                {showMarkups &&
                  document.project.markups
                    .filter(
                      (markup) =>
                        markup.page === page &&
                        !document.project.hiddenLayers.includes(markup.layer),
                    )
                    .map((markup) => (
                      <MarkupShape
                        key={markup.id}
                        markup={markup}
                        imageAssets={document.project.imageAssets}
                        scale={document.project.scales[page]}
                        projectPoint={(point) => {
                          const [x, y] = view.convertToViewportPoint(
                            point.x,
                            point.y,
                          );
                          return { x, y };
                        }}
                      />
                    ))}
              </svg>
            )}
          </div>
        </div>
      </div>
      {(result.loading || error) && (
        <div className="review-render-feedback">
          {result.loading && (
            <div className="review-render-status" role="status">
              Rendering {side} sheet…
            </div>
          )}
          {error && (
            <div className="review-render-status" role="alert">
              {error}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
