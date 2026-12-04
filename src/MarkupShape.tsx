import { useId } from "react";
import {
  isTextMarkupKind,
  textQuads,
  quadLine,
  squiggleGeometry,
} from "./text-markup";
import type { Markup, Point, Scale } from "./model";
import { label, appearanceStyle } from "./model";
export function MarkupShape({
  markup: m,
  projectPoint,
  scale,
  selected = false,
  onSelect,
}: {
  markup: Markup;
  projectPoint: (p: Point) => Point;
  scale?: Scale;
  selected?: boolean;
  onSelect?: (event: React.PointerEvent<SVGGElement>) => void;
}) {
  const patternId = useId();
  const style = appearanceStyle(m);
  const p = m.points.map(projectPoint),
    a = p[0],
    b = p.at(-1)!;
  const left = Math.min(a.x, b.x),
    top = Math.min(a.y, b.y),
    w = Math.abs(a.x - b.x),
    h = Math.abs(a.y - b.y);
  const path = p.map((v) => `${v.x},${v.y}`).join(" ");
  let shape;
  switch (m.kind) {
    case "text-highlight":
    case "underline":
    case "strikeout":
    case "squiggle":
      shape = textQuads(p).map((q, i) => {
        if (m.kind === "text-highlight")
          return (
            <polygon
              key={i}
              points={[q[0], q[1], q[3], q[2]]
                .map((v) => `${v.x},${v.y}`)
                .join(" ")}
              stroke="none"
              fill={style.fill ?? m.color}
              fillOpacity={style.fillOpacity}
            />
          );
        if (m.kind === "squiggle") {
          const wave = squiggleGeometry(q, style.width),
            id = `${patternId}-${i}`,
            h = wave.amplitude + style.width;
          return (
            <g key={i} transform={`matrix(${wave.matrix.join(" ")})`}>
              <defs>
                <pattern
                  id={id}
                  patternUnits="userSpaceOnUse"
                  width={wave.period}
                  height={h * 2}
                  y={-h}
                >
                  <path
                    d={`M 0 ${h} Q ${wave.period / 4} ${h - wave.amplitude * 2} ${wave.period / 2} ${h} T ${wave.period} ${h}`}
                    fill="none"
                  />
                </pattern>
              </defs>
              <rect
                x={0}
                y={-h}
                width={wave.length}
                height={h * 2}
                fill={`url(#${id})`}
                stroke="none"
              />
            </g>
          );
        }
        const [from, to] = quadLine(q, m.kind === "strikeout" ? 0.5 : 0.94);
        return <line key={i} x1={from.x} y1={from.y} x2={to.x} y2={to.y} />;
      });
      break;
    case "rectangle":
    case "highlight":
      shape = (
        <rect
          x={left}
          y={top}
          width={w}
          height={h}
          fill={style.fill ?? "none"}
          fillOpacity={style.fillOpacity}
        />
      );
      break;
    case "cloud": {
      const pts: Point[] = [];
      const stepsX = Math.max(1, Math.ceil(w / 18)),
        stepsY = Math.max(1, Math.ceil(h / 18));
      for (let i = 0; i < stepsX; i++)
        pts.push({ x: left + (i * w) / stepsX, y: top });
      for (let i = 0; i < stepsY; i++)
        pts.push({ x: left + w, y: top + (i * h) / stepsY });
      for (let i = 0; i < stepsX; i++)
        pts.push({ x: left + w - (i * w) / stepsX, y: top + h });
      for (let i = 0; i < stepsY; i++)
        pts.push({ x: left, y: top + h - (i * h) / stepsY });
      shape = (
        <path
          d={
            "M" +
            pts
              .map((v, i) => {
                const n = pts[(i + 1) % pts.length];
                return `${i === 0 ? `${v.x} ${v.y}` : ""} Q ${(v.x + n.x) / 2 + (n.y - v.y) * 0.35} ${(v.y + n.y) / 2 - (n.x - v.x) * 0.35} ${n.x} ${n.y}`;
              })
              .join(" ") +
            " Z"
          }
          fill={style.fill ?? "none"}
          fillOpacity={style.fillOpacity}
        />
      );
      break;
    }
    case "ellipse":
      shape = (
        <ellipse
          cx={left + w / 2}
          cy={top + h / 2}
          rx={w / 2}
          ry={h / 2}
          fill={style.fill ?? "none"}
          fillOpacity={style.fillOpacity}
        />
      );
      break;
    case "text":
      shape = (
        <text x={a.x} y={a.y} fontSize="13" stroke="none" fill={m.color}>
          {m.text.split("\n").map((line, i) => (
            <tspan key={i} x={a.x} dy={i ? 17 : 0}>
              {line}
            </tspan>
          ))}
        </text>
      );
      break;
    case "count":
      shape = (
        <g>
          <circle cx={a.x} cy={a.y} r="9" fill={m.color} />
          <text
            x={a.x}
            y={a.y + 4}
            textAnchor="middle"
            fontSize="11"
            fill="white"
            stroke="none"
          >
            1
          </text>
        </g>
      );
      break;
    case "polygon":
    case "area":
    case "volume":
    case "perimeter":
      shape = (
        <polygon
          points={path}
          fill={style.fill ?? "none"}
          fillOpacity={style.fillOpacity}
        />
      );
      break;
    case "arrow": {
      const angle = Math.atan2(b.y - a.y, b.x - a.x),
        size = 11;
      shape = (
        <g>
          <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
          <path
            d={`M ${b.x - size * Math.cos(angle - 0.5)} ${b.y - size * Math.sin(angle - 0.5)} L ${b.x} ${b.y} L ${b.x - size * Math.cos(angle + 0.5)} ${b.y - size * Math.sin(angle + 0.5)}`}
          />
        </g>
      );
      break;
    }
    default:
      shape = <polyline points={path} />;
  }
  const caption =
    m.showCaption !== false &&
    ["length", "polyline", "area", "perimeter", "angle", "volume"].includes(
      m.kind,
    )
      ? [m.showLabel ? m.text : "", label(m, scale)].filter(Boolean).join(" · ")
      : "";
  return (
    <g
      stroke={m.color}
      strokeWidth={style.width}
      strokeDasharray={style.dash.length ? style.dash.join(" ") : undefined}
      opacity={style.opacity}
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      onPointerDown={
        onSelect
          ? (e) => {
              e.stopPropagation();
              onSelect(e);
            }
          : undefined
      }
      style={{
        cursor: onSelect ? "pointer" : undefined,
        mixBlendMode: style.blendMode,
      }}
    >
      {selected && (
        <rect
          x={Math.min(...p.map((v) => v.x)) - 6}
          y={Math.min(...p.map((v) => v.y)) - 10}
          width={Math.max(
            16,
            Math.max(...p.map((v) => v.x)) -
              Math.min(...p.map((v) => v.x)) +
              12,
          )}
          height={Math.max(
            22,
            Math.max(...p.map((v) => v.y)) -
              Math.min(...p.map((v) => v.y)) +
              20,
          )}
          stroke="#2563eb"
          strokeWidth="1"
          strokeDasharray="4 3"
        />
      )}
      {onSelect && (
        <g
          opacity="0"
          strokeWidth={Math.max(10, m.width)}
          pointerEvents="stroke"
        >
          {isTextMarkupKind(m.kind)
            ? textQuads(p).map((q, i) => (
                <polygon
                  key={i}
                  points={[q[0], q[1], q[3], q[2]]
                    .map((v) => `${v.x},${v.y}`)
                    .join(" ")}
                  fill="transparent"
                  stroke="none"
                  pointerEvents="all"
                />
              ))
            : shape}
        </g>
      )}
      {shape}
      {m.showCaption !== false &&
        m.showSegments &&
        ["polyline", "perimeter", "area", "volume"].includes(m.kind) &&
        [
          ...m.points.slice(1).map((point, i) => [m.points[i], point]),
          ...(["perimeter", "area", "volume"].includes(m.kind) &&
          m.points.length > 2
            ? [[m.points.at(-1)!, m.points[0]]]
            : []),
        ].map((points, i) => {
          const start = projectPoint(points[0]),
            end = projectPoint(points[1]);
          const vertical =
            Math.abs(end.y - start.y) > Math.abs(end.x - start.x);
          return (
            <text
              key={i}
              data-measurement-caption="segment"
              x={(start.x + end.x) / 2 + (vertical ? 8 : 0)}
              y={(start.y + end.y) / 2 + (vertical ? 4 : 15)}
              fontSize="11"
              textAnchor={vertical ? "start" : "middle"}
              stroke="white"
              strokeWidth="3"
              paintOrder="stroke"
              fill={m.color}
            >
              {label({ ...m, kind: "length", points }, scale)}
            </text>
          );
        })}
      {caption && (
        <text
          data-measurement-caption="total"
          x={(a.x + b.x) / 2 + 5}
          y={(a.y + b.y) / 2 - 8}
          fontSize="12"
          fontWeight="600"
          stroke="white"
          strokeWidth="3"
          paintOrder="stroke"
          fill={m.color}
        >
          {caption}
        </text>
      )}
    </g>
  );
}
