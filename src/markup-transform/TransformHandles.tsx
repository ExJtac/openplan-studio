import type { PointerEvent } from "react";
import {
  frameGeometry,
  transformedOutline,
  type TransformHandle,
} from "./handles";
import type { DisplayedBounds, SelectionTransform } from "./transform";

const labels: Record<TransformHandle, string> = {
  "top-left": "Resize selection from the top left",
  "top-right": "Resize selection from the top right",
  "bottom-right": "Resize selection from the bottom right",
  "bottom-left": "Resize selection from the bottom left",
  rotate: "Rotate selection",
};

function readout({ scale, rotation }: SelectionTransform, rotating: boolean) {
  return rotating
    ? `${Number(rotation.toFixed(1))}°`
    : `${Number((scale * 100).toFixed(1))}%`;
}

// The frame around the selection: four corners that resize it and one handle
// that turns it. Drawn in the sheet's rendered view. Its outline is solid so it
// reads apart from the dashed box each selected markup draws for itself.
export default function TransformHandles({
  bounds,
  zoom,
  dragging,
  onStart,
}: {
  bounds: DisplayedBounds;
  zoom: number;
  dragging?: { handle: TransformHandle; transform: SelectionTransform };
  onStart: (event: PointerEvent<SVGElement>, handle: TransformHandle) => void;
}) {
  const stroke = { stroke: "#2563eb", strokeWidth: 1 / zoom };
  const dash = `${4 / zoom} ${3 / zoom}`;
  if (dragging) {
    const outline = transformedOutline(bounds, dragging.transform);
    const top = outline.reduce((a, b) => (b.y < a.y ? b : a));
    return (
      <g pointerEvents="none" data-testid="transform-preview">
        <polygon
          points={outline.map((p) => `${p.x},${p.y}`).join(" ")}
          fill="none"
          strokeDasharray={dash}
          {...stroke}
        />
        <text
          data-testid="transform-readout"
          x={top.x}
          y={top.y - 6 / zoom}
          fontSize={12 / zoom}
          textAnchor="middle"
          fill="#1e3a8a"
          stroke="white"
          strokeWidth={3 / zoom}
          paintOrder="stroke"
        >
          {readout(dragging.transform, dragging.handle === "rotate")}
        </text>
      </g>
    );
  }
  const { outline, rotate, corners } = frameGeometry(bounds, zoom);
  const half = 4 / zoom;
  return (
    <g data-testid="transform-frame">
      <rect
        x={outline.left}
        y={outline.top}
        width={outline.right - outline.left}
        height={outline.bottom - outline.top}
        fill="none"
        pointerEvents="none"
        {...stroke}
      />
      <line
        x1={rotate.from.x}
        y1={rotate.from.y}
        x2={rotate.to.x}
        y2={rotate.to.y}
        pointerEvents="none"
        {...stroke}
      />
      {corners.map(({ name, point }) => (
        <rect
          key={name}
          data-testid={`transform-${name}`}
          aria-label={labels[name]}
          x={point.x - half}
          y={point.y - half}
          width={half * 2}
          height={half * 2}
          fill="white"
          {...stroke}
          strokeWidth={1.5 / zoom}
          style={{
            cursor:
              name === "top-left" || name === "bottom-right"
                ? "nwse-resize"
                : "nesw-resize",
          }}
          onPointerDown={(event) => onStart(event, name)}
        >
          <title>{labels[name]}</title>
        </rect>
      ))}
      <circle
        data-testid="transform-rotate"
        aria-label={labels.rotate}
        cx={rotate.to.x}
        cy={rotate.to.y}
        r={5 / zoom}
        fill="white"
        {...stroke}
        strokeWidth={1.5 / zoom}
        style={{ cursor: "grab" }}
        onPointerDown={(event) => onStart(event, "rotate")}
      >
        <title>{labels.rotate}</title>
      </circle>
    </g>
  );
}
