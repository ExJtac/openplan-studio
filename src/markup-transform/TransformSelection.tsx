import { useState } from "react";
import type { Markup } from "../model";
import {
  transformAnchors,
  transformRefusal,
  type SelectionTransform,
  type TransformAnchor,
} from "./transform";

const anchorNames: Record<TransformAnchor, string> = {
  center: "Center",
  "top-left": "Top left",
  "top-right": "Top right",
  "bottom-left": "Bottom left",
  "bottom-right": "Bottom right",
};

export default function TransformSelection({
  marks,
  disabled,
  onApply,
}: {
  marks: Markup[];
  disabled: boolean;
  onApply: (transform: SelectionTransform) => void;
}) {
  const [percent, setPercent] = useState("100");
  const [degrees, setDegrees] = useState("0");
  const [anchor, setAnchor] = useState<TransformAnchor>("center");
  const number = (text: string) => (text.trim() ? Number(text) : NaN);
  const transform = {
    scale: number(percent) / 100,
    rotation: number(degrees),
    anchor,
  };
  const refusal = transformRefusal(marks, transform);
  const quarterRefusal = transformRefusal(marks, { scale: 1, rotation: 90 });
  const unchanged = transform.scale === 1 && transform.rotation % 360 === 0;
  return (
    <span
      className="transform-selection"
      role="group"
      aria-label="Transform selection"
    >
      <label>
        Size (%)
        <input
          type="number"
          min={1}
          max={10000}
          step="any"
          value={percent}
          onChange={(e) => setPercent(e.target.value)}
        />
      </label>
      <label>
        Rotate (° clockwise)
        <input
          type="number"
          min={-360}
          max={360}
          step="any"
          value={degrees}
          onChange={(e) => setDegrees(e.target.value)}
        />
      </label>
      <label>
        Fixed point
        <select
          value={anchor}
          onChange={(e) => setAnchor(e.target.value as TransformAnchor)}
        >
          {transformAnchors.map((name) => (
            <option key={name} value={name}>
              {anchorNames[name]}
            </option>
          ))}
        </select>
      </label>
      <button
        disabled={disabled || !!refusal || unchanged}
        onClick={() => {
          onApply(transform);
          setPercent("100");
          setDegrees("0");
        }}
      >
        Apply size and rotation
      </button>
      <button
        disabled={disabled || !!quarterRefusal}
        onClick={() => onApply({ scale: 1, rotation: -90, anchor })}
      >
        Rotate 90° left
      </button>
      <button
        disabled={disabled || !!quarterRefusal}
        onClick={() => onApply({ scale: 1, rotation: 90, anchor })}
      >
        Rotate 90° right
      </button>
      {refusal && <small role="alert">{refusal}</small>}
    </span>
  );
}
