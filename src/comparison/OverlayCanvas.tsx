import { useLayoutEffect, useRef, useState } from "react";
import { overlayBounds, rasterSize, type Matrix, type Point } from "./geometry";
import type { SheetRaster } from "./render";
import type { Markup } from "../model";
import { MarkupShape } from "../MarkupShape";

export type PaintedLayer = {
  raster: SheetRaster;
  canvas: HTMLCanvasElement;
  matrix: Matrix;
  opacity: number;
  visible: boolean;
};
export function OverlayCanvas({
  layers,
  zoom,
  marks = [],
  focus,
  selectedMark,
}: {
  layers: PaintedLayer[];
  zoom: number;
  marks?: Markup[];
  selectedMark?: string;
  focus?: {
    x: number;
    y: number;
    width: number;
    height: number;
    index: number;
  };
}) {
  const host = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 1, height: 1 });
  const drag = useRef<{
    x: number;
    y: number;
    left: number;
    top: number;
  } | null>(null);
  useLayoutEffect(() => {
    const element = host.current!;
    const observer = new ResizeObserver(() =>
      setSize({ width: element.clientWidth, height: element.clientHeight }),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const bounds = overlayBounds(
    layers.map((l) => ({ paper: l.raster.paper, matrix: l.matrix })),
  );
  const fit = Math.max(
      0.001,
      Math.min(
        (size.width - 48) / bounds.width,
        (size.height - 48) / bounds.height,
      ),
    ),
    scale = fit * zoom;
  const width = bounds.width * scale,
    height = bounds.height * scale;
  useLayoutEffect(() => {
    if (!focus || !host.current) return;
    host.current.scrollTo(
      Math.max(24, (size.width - width) / 2) +
        (focus.x + focus.width / 2 - bounds.x) * scale -
        size.width / 2,
      Math.max(24, (size.height - height) / 2) +
        (focus.y + focus.height / 2 - bounds.y) * scale -
        size.height / 2,
    );
  }, [focus, scale, size.width, size.height]);
  useLayoutEffect(() => {
    const target = canvas.current!,
      dimensions = rasterSize(
        { width, height },
        window.devicePixelRatio * 72,
        4_000_000,
      );
    target.width = dimensions.width;
    target.height = dimensions.height;
    const context = target.getContext("2d")!;
    context.fillStyle = "white";
    context.fillRect(0, 0, target.width, target.height);
    const sx = target.width / bounds.width,
      sy = target.height / bounds.height;
    context.setTransform(sx, 0, 0, sy, -bounds.x * sx, -bounds.y * sy);
    for (const layer of layers) {
      if (!layer.visible) continue;
      context.save();
      context.transform(...layer.matrix);
      context.globalAlpha = layer.opacity;
      context.globalCompositeOperation = "multiply";
      context.drawImage(
        layer.canvas,
        0,
        0,
        layer.raster.paper.width,
        layer.raster.paper.height,
      );
      context.restore();
    }
  }, [layers, width, height, bounds.x, bounds.y, bounds.width, bounds.height]);
  return (
    <div
      className="overlay-viewport"
      ref={host}
      aria-label="Overlay drawing viewport"
      tabIndex={0}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.focus({ preventScroll: true });
        drag.current = {
          x: e.clientX,
          y: e.clientY,
          left: e.currentTarget.scrollLeft,
          top: e.currentTarget.scrollTop,
        };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (drag.current)
          e.currentTarget.scrollTo(
            drag.current.left + drag.current.x - e.clientX,
            drag.current.top + drag.current.y - e.clientY,
          );
      }}
      onPointerUp={(e) => {
        drag.current = null;
        if (e.currentTarget.hasPointerCapture(e.pointerId))
          e.currentTarget.releasePointerCapture(e.pointerId);
      }}
      onLostPointerCapture={() => {
        drag.current = null;
      }}
      onPointerCancel={() => {
        drag.current = null;
      }}
    >
      <div
        className="overlay-plane"
        style={{
          width: Math.max(size.width, width + 48),
          height: Math.max(size.height, height + 48),
        }}
      >
        <canvas
          ref={canvas}
          data-testid="overlay-canvas"
          data-paper-width={bounds.width}
          data-paper-height={bounds.height}
          style={{
            width,
            height,
            left: Math.max(24, (size.width - width) / 2),
            top: Math.max(24, (size.height - height) / 2),
          }}
        />
        {marks.length > 0 && (
          <svg
            className="difference-clouds"
            aria-label="Difference clouds"
            viewBox={`0 0 ${bounds.width} ${bounds.height}`}
            style={{
              width,
              height,
              left: Math.max(24, (size.width - width) / 2),
              top: Math.max(24, (size.height - height) / 2),
            }}
          >
            {marks.map((mark) => (
              <MarkupShape
                key={mark.id}
                markup={mark}
                selected={mark.id === selectedMark}
                projectPoint={(p) => ({ x: p.x, y: bounds.height - p.y })}
              />
            ))}
          </svg>
        )}
      </div>
    </div>
  );
}
export function PointPicker({
  title,
  raster,
  canvas: source,
  points,
  onPoint,
  zoom,
}: {
  title: string;
  raster: SheetRaster;
  canvas: HTMLCanvasElement;
  points: Point[];
  onPoint: (p: Point) => void;
  zoom: number;
}) {
  const target = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const c = target.current!;
    c.width = source.width;
    c.height = source.height;
    c.getContext("2d")!.drawImage(source, 0, 0);
  }, [source]);
  return (
    <div className="overlay-point-picker">
      <h3>{title}</h3>
      <div className="overlay-anchor-scroll">
        <div
          className="overlay-anchor-paper"
          style={{
            width: `${zoom * 100}%`,
            aspectRatio: raster.paper.width / raster.paper.height,
          }}
        >
          <canvas ref={target} />
          <svg
            data-testid={
              title.startsWith("Reference")
                ? "reference-anchors"
                : "moving-anchors"
            }
            viewBox={`0 0 ${raster.paper.width} ${raster.paper.height}`}
            aria-label={title}
            onClick={(e) => {
              const box = e.currentTarget.getBoundingClientRect();
              onPoint({
                x: ((e.clientX - box.left) / box.width) * raster.paper.width,
                y: ((e.clientY - box.top) / box.height) * raster.paper.height,
              });
            }}
          >
            {points.map((p, i) => (
              <g key={i}>
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={raster.paper.width / 100}
                  fill="white"
                  stroke="#c63838"
                  strokeWidth={raster.paper.width / 400}
                />
                <text
                  x={p.x}
                  y={p.y}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={raster.paper.width / 60}
                  fill="#902222"
                >
                  {i + 1}
                </text>
              </g>
            ))}
          </svg>
        </div>
      </div>
    </div>
  );
}
