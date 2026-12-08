import { useRef, useState, type PointerEvent } from "react";
import type { PageViewport } from "pdfjs-dist";
import type { ViewBounds } from "../appearance";
import type { Point } from "../model";
import type { PageLink } from "./targets";

function between(a: Point, b: Point): ViewBounds {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  };
}

export function PaperRectangle({
  view,
  label,
  selection,
  minimumSize = 2,
  onComplete,
}: {
  view: Pick<PageViewport, "width" | "height">;
  label: string;
  selection?: ViewBounds;
  minimumSize?: number;
  onComplete: (bounds: ViewBounds) => void;
}) {
  const drag = useRef<{ pointer: number; start: Point } | null>(null);
  const [preview, setPreview] = useState<ViewBounds | null>(null);
  const point = (event: PointerEvent<SVGRectElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(
        0,
        Math.min(
          view.width,
          ((event.clientX - rect.left) * view.width) / rect.width,
        ),
      ),
      y: Math.max(
        0,
        Math.min(
          view.height,
          ((event.clientY - rect.top) * view.height) / rect.height,
        ),
      ),
    };
  };
  const clear = (event: PointerEvent<SVGRectElement>) => {
    if (drag.current?.pointer !== event.pointerId) return;
    drag.current = null;
    setPreview(null);
  };
  const box = preview ?? selection;
  return (
    <g>
      <rect
        aria-label={label}
        width={view.width}
        height={view.height}
        fill="transparent"
        style={{ cursor: "crosshair" }}
        onPointerDown={(event) => {
          event.stopPropagation();
          if (event.button !== 0 || drag.current) return;
          event.preventDefault();
          event.currentTarget.ownerSVGElement?.focus({ preventScroll: true });
          const start = point(event);
          drag.current = { pointer: event.pointerId, start };
          setPreview(between(start, start));
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          event.stopPropagation();
          if (drag.current?.pointer === event.pointerId)
            setPreview(between(drag.current.start, point(event)));
        }}
        onPointerCancel={(event) => {
          event.stopPropagation();
          clear(event);
        }}
        onLostPointerCapture={clear}
        onPointerUp={(event) => {
          event.stopPropagation();
          if (drag.current?.pointer !== event.pointerId) return;
          const selected = between(drag.current.start, point(event));
          clear(event);
          if (event.currentTarget.hasPointerCapture(event.pointerId))
            event.currentTarget.releasePointerCapture(event.pointerId);
          if (selected.width >= minimumSize && selected.height >= minimumSize)
            onComplete(selected);
        }}
        onClick={(event) => event.stopPropagation()}
      />
      {box && (
        <rect
          x={box.x}
          y={box.y}
          width={box.width}
          height={box.height}
          fill="#3178c6"
          fillOpacity="0.12"
          stroke="#3178c6"
          strokeWidth="1"
          pointerEvents="none"
        />
      )}
    </g>
  );
}

export default function LinkRectangle({
  view,
  onComplete,
}: {
  view: PageViewport;
  onComplete: (rect: PageLink["rect"]) => void;
}) {
  return (
    <PaperRectangle
      view={view}
      label="Draw PDF link rectangle"
      onComplete={({ x, y, width, height }) => {
        const [left, top] = view.convertToPdfPoint(x, y);
        const [right, bottom] = view.convertToPdfPoint(x + width, y + height);
        onComplete([
          Math.min(left, right),
          Math.min(top, bottom),
          Math.max(left, right),
          Math.max(top, bottom),
        ]);
      }}
    />
  );
}
