import { useState } from "react";
import ModalDialog from "../dialogs/ModalDialog";
import type { Markup } from "../model";
import {
  maximumTransformScale,
  minimumTransformScale,
  transformAnchors,
  transformRefusal,
  type SelectionTransform,
  type TransformAnchor,
} from "./transform";
import "./transform.css";

const anchorNames: Record<TransformAnchor, string> = {
  center: "Center",
  "top-left": "Top left",
  "top-right": "Top right",
  "bottom-left": "Bottom left",
  "bottom-right": "Bottom right",
};

export default function TransformDialog({
  marks,
  busy,
  onApply,
  onClose,
}: {
  marks: Markup[];
  busy: boolean;
  // Returns whether the change was made.
  onApply: (transform: SelectionTransform) => boolean;
  onClose: () => void;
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
    <ModalDialog label="Resize and rotate" busy={busy} onDismiss={onClose}>
      <section className="modal transform-dialog">
        <header className="modal-heading">
          <h2>Resize and rotate</h2>
        </header>
        <p>
          {marks.length === 1
            ? "Changes the selected markup."
            : `Changes all ${marks.length} selected markups together.`}{" "}
          Line weights, lettering sizes and measurement scale stay as they are.
        </p>
        <label>
          Size (%)
          <input
            type="number"
            min={minimumTransformScale * 100}
            max={maximumTransformScale * 100}
            step="any"
            value={percent}
            onChange={(e) => setPercent(e.target.value)}
          />
        </label>
        <label>
          Rotation (° clockwise)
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
        <div className="transform-quarter-turns">
          <button
            disabled={busy || !!quarterRefusal}
            onClick={() => onApply({ scale: 1, rotation: -90, anchor })}
          >
            Rotate 90° left
          </button>
          <button
            disabled={busy || !!quarterRefusal}
            onClick={() => onApply({ scale: 1, rotation: 90, anchor })}
          >
            Rotate 90° right
          </button>
        </div>
        {refusal && <p role="alert">{refusal}</p>}
        <div className="modal-actions">
          <button onClick={onClose} disabled={busy} data-modal-initial-focus>
            Close
          </button>
          <button
            className="primary"
            disabled={busy || !!refusal || unchanged}
            onClick={() => {
              if (onApply(transform)) onClose();
            }}
          >
            Apply size and rotation
          </button>
        </div>
      </section>
    </ModalDialog>
  );
}
