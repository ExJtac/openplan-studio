import { useRef, useState } from "react";
import type { PageViewport } from "pdfjs-dist";
import type { PageLink } from "./targets";
export default function LinkRectangle({
  view,
  onComplete,
}: {
  view: PageViewport;
  onComplete: (rect: PageLink["rect"]) => void;
}) {
  const start = useRef<number[] | null>(null),
    [box, setBox] = useState<number[] | null>(null);
  const point = (e: React.PointerEvent<SVGRectElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return [
      Math.max(
        0,
        Math.min(view.width, ((e.clientX - r.left) * view.width) / r.width),
      ),
      Math.max(
        0,
        Math.min(view.height, ((e.clientY - r.top) * view.height) / r.height),
      ),
    ];
  };
  return (
    <g>
      <rect
        aria-label="Draw PDF link rectangle"
        width={view.width}
        height={view.height}
        fill="transparent"
        style={{ cursor: "crosshair" }}
        onPointerDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (e.button !== 0) return;
          start.current = point(e);
          setBox([...start.current, ...start.current]);
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          e.stopPropagation();
          if (start.current) setBox([...start.current, ...point(e)]);
        }}
        onPointerCancel={(e) => {
          e.stopPropagation();
          start.current = null;
          setBox(null);
        }}
        onPointerUp={(e) => {
          e.stopPropagation();
          if (!start.current) return;
          const a = start.current,
            b = point(e);
          start.current = null;
          setBox(null);
          e.currentTarget.releasePointerCapture(e.pointerId);
          if (Math.abs(a[0] - b[0]) < 2 || Math.abs(a[1] - b[1]) < 2) return;
          const p = view.convertToPdfPoint(...(a as [number, number])),
            q = view.convertToPdfPoint(...(b as [number, number]));
          onComplete([
            Math.min(p[0], q[0]),
            Math.min(p[1], q[1]),
            Math.max(p[0], q[0]),
            Math.max(p[1], q[1]),
          ]);
        }}
        onClick={(e) => e.stopPropagation()}
      />
      {box && (
        <rect
          x={Math.min(box[0], box[2])}
          y={Math.min(box[1], box[3])}
          width={Math.abs(box[2] - box[0])}
          height={Math.abs(box[3] - box[1])}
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
