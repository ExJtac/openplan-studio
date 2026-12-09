import { ImagePixels } from "./image-markup/ImageShape";
import { imageFrame } from "./image-markup/geometry";
import type { ImageAssets } from "./image-markup/assets";
import type { ImageRendition } from "./image-markup/rendition";
import { useId } from "react";
import { closesMarkupPath } from "./measurement-geometry";
import {
  isTextMarkupKind,
  textQuads,
  quadLine,
  squiggleGeometry,
} from "./text-markup";
import type { Markup, Point, Scale } from "./model";
import {
  label,
  appearanceStyle,
  dimensionLabel,
  isRadialMeasurementKind,
  cutoutMaterial,
  formatCurveBound,
  hasEllipseCutoutGeometry,
  measurement,
  markupArc,
  markupGeometryPoints,
  polylengthLabels,
} from "./model";
import { arcSvgCommands } from "./viewing/arc-segment";
import { resolveBoxedText } from "./callout/geometry";
import { turnedBoxView } from "./box-rotation/geometry";
import { textViewTurn } from "./text-rotation/geometry";
import { BoxedTextInk } from "./callout/CalloutShape";
import { boxedTextMarkup, isBoxedTextKind } from "./callout/markup";
import {
  captionGeometry,
  captionPlacement,
  captionPoints,
  visibleCaptionTargets,
  type CaptionTarget,
} from "./viewing/measurement-captions";
export function markupSegmentCommand(
  markup: Markup,
  index: number,
  project: (p: Point) => Point,
) {
  const next = markup.points[index + 1];
  if (!next) return null;
  const end = project(next);
  if (!markup.segmentArcs?.[index]) return `L ${end.x},${end.y}`;
  const arc = markupArc(markup, index);
  return arc ? arcSvgCommands(arc, project) : null;
}

export function MarkupShape({
  markup: m,
  projectPoint,
  scale,
  selected = false,
  outlineOnly = false,
  imageAssets,
  imagePixels,
  onSelect,
  onSelectCaption,
}: {
  markup: Markup;
  projectPoint: (p: Point) => Point;
  scale?: Scale;
  selected?: boolean;
  outlineOnly?: boolean;
  imageAssets?: ImageAssets;
  imagePixels?: ImageRendition;
  onSelect?: (event: React.PointerEvent<SVGGElement>) => void;
  onSelectCaption?: (
    event: React.PointerEvent<SVGTextElement>,
    target: CaptionTarget,
  ) => void;
}) {
  const patternId = useId();
  const style = appearanceStyle(m);
  const radial = isRadialMeasurementKind(m.kind);
  const approximate = hasEllipseCutoutGeometry(m)
    ? measurement(m, scale)
    : null;
  const polylength =
    m.kind === "polyline" ? polylengthLabels(m, scale) : undefined;
  const p = m.points.map(projectPoint),
    a = p[0],
    b = p.at(-1)!;
  // A turned box is drawn upright at its own origin and then placed.
  const turned =
    m.boxAngle === undefined
      ? undefined
      : turnedBoxView(m.points, m.boxAngle, projectPoint);
  const left = turned ? 0 : Math.min(a.x, b.x),
    top = turned ? 0 : Math.min(a.y, b.y),
    w = turned ? turned.width : Math.abs(a.x - b.x),
    h = turned ? turned.height : Math.abs(a.y - b.y);
  const path = p.map((v) => `${v.x},${v.y}`).join(" ");
  const selectionPoints =
    selected &&
    (m.segmentArcs || turned || isBoxedTextKind(m.kind) || m.kind === "image")
      ? markupGeometryPoints(m).map(projectPoint)
      : p;
  let shape;
  let hitShape;
  switch (m.kind) {
    case "image": {
      const frame = imageFrame(m.points);
      if (!frame.ok || !m.imageAssetId) break;
      const [top, right, bottom] = frame.controls.map(projectPoint);
      const transform = `matrix(${right.x - top.x} ${right.y - top.y} ${bottom.x - top.x} ${bottom.y - top.y} ${top.x} ${top.y})`;
      hitShape = (
        <rect
          transform={transform}
          width={1}
          height={1}
          fill="transparent"
          stroke="none"
          pointerEvents="all"
        />
      );
      shape = (
        <g
          transform={transform}
          data-image-frame={m.imageAssetId}
          opacity={style.opacity}
        >
          <ImagePixels
            id={m.imageAssetId}
            asset={imageAssets?.[m.imageAssetId]}
            pixels={imagePixels}
            crop={m.imageCrop}
            label={m.subject || "Placed image"}
          />
        </g>
      );
      break;
    }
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
          transform={turned?.transform}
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
          transform={turned?.transform}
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
          transform={turned?.transform}
          fill={style.fill ?? "none"}
          fillOpacity={style.fillOpacity}
        />
      );
      break;
    case "text":
      shape = (
        <text
          x={a.x}
          y={a.y}
          fontSize="13"
          stroke="none"
          fill={m.color}
          transform={
            m.textAngle === undefined
              ? undefined
              : `rotate(${textViewTurn(m.points[0], m.textAngle, projectPoint)} ${a.x} ${a.y})`
          }
        >
          {m.text.split("\n").map((line, i) => (
            <tspan key={i} x={a.x} dy={i ? 17 : 0}>
              {line}
            </tspan>
          ))}
        </text>
      );
      break;
    case "callout":
    case "text-box": {
      const geometry = resolveBoxedText(m.kind, m.points);
      if (!geometry.ok) break;
      const entry = boxedTextMarkup(m);
      const box = geometry.box.corners
        .map(projectPoint)
        .map(({ x, y }) => `${x},${y}`)
        .join(" ");
      let leader;
      let arrow;
      if (geometry.leader) {
        const tip = projectPoint(geometry.leader.tip),
          attach = projectPoint(geometry.leader.attach);
        const angle = Math.atan2(tip.y - attach.y, tip.x - attach.x);
        const size = Math.min(
          11,
          Math.hypot(tip.x - attach.x, tip.y - attach.y),
        );
        leader = <line x1={attach.x} y1={attach.y} x2={tip.x} y2={tip.y} />;
        arrow = (
          <path
            d={`M ${tip.x - size * Math.cos(angle - 0.5)} ${tip.y - size * Math.sin(angle - 0.5)} L ${tip.x} ${tip.y} L ${tip.x - size * Math.cos(angle + 0.5)} ${tip.y - size * Math.sin(angle + 0.5)}`}
            strokeDasharray="none"
          />
        );
      }
      shape = (
        <g
          data-callout={m.kind === "callout" ? "true" : undefined}
          data-text-box={m.kind === "text-box" ? "true" : undefined}
        >
          {leader}
          {arrow}
          <polygon
            points={box}
            fill={style.fill ?? "none"}
            fillOpacity={style.fillOpacity}
          />
          {!outlineOnly && entry && (
            <BoxedTextInk
              entry={entry}
              box={geometry.box}
              projectPoint={projectPoint}
            />
          )}
        </g>
      );
      hitShape = (
        <>
          {leader}
          <polygon points={box} fill="transparent" pointerEvents="all" />
        </>
      );
      break;
    }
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
    case "perimeter": {
      const material = cutoutMaterial(m);
      if (material) {
        const mapPoint = (point: Point) =>
          projectPoint(
            material.ok && material.origin
              ? {
                  x: point.x + material.origin.x,
                  y: point.y + material.origin.y,
                }
              : point,
          );
        shape =
          material.ok && material.remaining.length ? (
            <path
              d={material.remaining
                .flat()
                .map(
                  (ring) =>
                    `M ${ring
                      .map(mapPoint)
                      .map((v) => `${v.x},${v.y}`)
                      .join(" L ")} Z`,
                )
                .join(" ")}
              fillRule="evenodd"
              fill={style.fill ?? "none"}
              fillOpacity={style.fillOpacity}
            />
          ) : null;
      } else
        shape = (
          <polygon
            points={path}
            fill={style.fill ?? "none"}
            fillOpacity={style.fillOpacity}
          />
        );
      break;
    }
    case "arc":
    case "polyline":
      shape = m.segmentArcs ? (
        <path
          data-curved-polylength={m.kind === "polyline" ? "" : undefined}
          data-arc-markup={m.kind === "arc" ? "" : undefined}
          fill="none"
          d={`M ${a.x},${a.y} ${p
            .slice(1)
            .map(
              (end, index) =>
                markupSegmentCommand(m, index, projectPoint) ??
                `M ${end.x},${end.y}`,
            )
            .join(" ")}`}
        />
      ) : (
        <polyline points={path} />
      );
      break;
    case "wall-area":
      shape = closesMarkupPath(m) ? (
        <polygon points={path} fill="none" />
      ) : (
        <polyline points={path} fill="none" />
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
    case "radius":
    case "diameter": {
      const center =
        m.kind === "radius" ? a : { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      const dx = length ? (4 * (a.y - b.y)) / length : 0;
      const dy = length ? (4 * (b.x - a.x)) / length : 0;
      shape = (
        <g>
          {length > 0 && <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} />}
          <g strokeDasharray="none">
            <path
              d={`M ${center.x - 4} ${center.y} h 8 M ${center.x} ${center.y - 4} v 8`}
            />
            {length > 0 &&
              (m.kind === "radius" ? [b] : [a, b]).map((edge, i) => (
                <line
                  key={i}
                  x1={edge.x - dx}
                  y1={edge.y - dy}
                  x2={edge.x + dx}
                  y2={edge.y + dy}
                />
              ))}
          </g>
        </g>
      );
      break;
    }
    default:
      shape = <polyline points={path} />;
  }
  return (
    <g
      data-measurement-kind={
        radial || m.kind === "wall-area" ? m.kind : undefined
      }
      fontFamily="sans-serif"
      stroke={m.color}
      strokeWidth={style.width}
      strokeDasharray={style.dash.length ? style.dash.join(" ") : undefined}
      opacity={m.kind === "image" ? undefined : style.opacity}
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
      {approximate?.curveBounds && approximate.curveBounds.above === 0 && (
        <title>{`Ellipse cutout net curve overestimate at most ${formatCurveBound(approximate.curveBounds.below, approximate.unit)} before numeric and display rounding.`}</title>
      )}
      {polylength?.curveBound && (
        <title>{`Curved Polylength tolerance ±${polylength.curveBound} before numeric and display rounding.`}</title>
      )}
      {selected && (
        <rect
          data-image-selection={m.kind === "image" ? true : undefined}
          x={Math.min(...selectionPoints.map((v) => v.x)) - 6}
          y={Math.min(...selectionPoints.map((v) => v.y)) - 10}
          width={Math.max(
            16,
            Math.max(...selectionPoints.map((v) => v.x)) -
              Math.min(...selectionPoints.map((v) => v.x)) +
              12,
          )}
          height={Math.max(
            22,
            Math.max(...selectionPoints.map((v) => v.y)) -
              Math.min(...selectionPoints.map((v) => v.y)) +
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
            : (hitShape ?? shape)}
        </g>
      )}
      {shape}
      {(!radial || m.points.length > 1) &&
        visibleCaptionTargets(m).map((target) => {
          const total = target === "total";
          const { anchor, rotation, alignment } = captionGeometry(
            m,
            target,
            captionPlacement(m, target),
            projectPoint,
          );
          const caption = total
            ? [
                m.showLabel ? m.text : "",
                polylength?.total ?? dimensionLabel(m, scale),
              ]
                .filter(Boolean)
                .join(" · ")
            : (polylength?.segments[target] ??
              label(
                { ...m, kind: "length", points: captionPoints(m, target) },
                scale,
              ));
          return (
            caption && (
              <text
                key={target}
                data-measurement-caption={total ? "total" : "segment"}
                x={anchor.x}
                y={anchor.y}
                transform={
                  rotation
                    ? `rotate(${rotation} ${anchor.x} ${anchor.y})`
                    : undefined
                }
                fontSize={total ? 12 : 11}
                fontWeight={total ? 600 : undefined}
                textAnchor={alignment}
                stroke="white"
                strokeWidth="3"
                paintOrder="stroke"
                fill={m.color}
                pointerEvents={onSelectCaption ? "bounding-box" : undefined}
                style={onSelectCaption ? { cursor: "move" } : undefined}
                onPointerDown={
                  onSelectCaption
                    ? (event) => onSelectCaption(event, target)
                    : undefined
                }
              >
                {caption}
              </text>
            )
          );
        })}
    </g>
  );
}
