import { useId, useRef, useEffect, useState } from "react";
import type { PageViewport } from "pdfjs-dist";
import type { Point } from "../model";
import type { SnapTarget } from "./markup-snapping";

export function gridTarget(
  view: PageViewport,
  spacing: number,
  point: Point,
): SnapTarget | null {
  const x = Math.round(point.x / spacing) * spacing;
  const y = Math.round(point.y / spacing) * spacing;
  if (x < 0 || x > view.width || y < 0 || y > view.height) return null;
  const [px, py] = view.convertToPdfPoint(x, y);
  return { point: { x: px, y: py }, kind: "grid" };
}

export function DrawingGrid({
  spacing,
  zoom,
}: {
  spacing: number;
  zoom: number;
}) {
  const id = useId();
  // At low zoom show every nth line to keep the plan readable.
  const step = spacing * Math.max(1, Math.ceil(5 / (spacing * zoom)));
  return (
    <g pointerEvents="none" aria-hidden="true" data-testid="paper-grid">
      <defs>
        <pattern
          id={id}
          patternUnits="userSpaceOnUse"
          width={step}
          height={step}
        >
          <path
            d={"M0 " + step + " V0 H" + step}
            fill="none"
            stroke="#176d9c"
            strokeOpacity=".34"
            strokeWidth={1.5 / zoom}
          />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={"url(#" + id + ")"} />
    </g>
  );
}

export function GridDialog({
  spacing,
  onApply,
  onClose,
}: {
  spacing: number;
  onApply: (points: number) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [unit, setUnit] = useState("in");
  const [value, setValue] = useState(String(Number((spacing / 72).toFixed(8))));
  const points = (Number(value) * 72) / (unit === "in" ? 1 : 25.4);
  const valid = points >= 72 / 25.4 - 1e-7 && points <= 72 * 24;
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      role="dialog"
      aria-label="Grid spacing"
      className="grid-dialog"
      onCancel={onClose}
    >
      <form
        className="modal blank-sheets-modal"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) onApply(points);
        }}
      >
        <h2>Grid spacing</h2>
        <p>
          From the top left of the displayed sheet. Spacing uses paper
          dimensions and stays independent of drawing scale.
        </p>
        <label>
          Spacing
          <input
            type="number"
            step="any"
            autoFocus
            required
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </label>
        <label>
          Paper units
          <select
            value={unit}
            onChange={(e) => {
              const next = e.target.value;
              if (value)
                setValue(
                  String(
                    Number(
                      ((points / 72) * (next === "in" ? 1 : 25.4)).toFixed(8),
                    ),
                  ),
                );
              setUnit(next);
            }}
          >
            <option value="in">Inches</option>
            <option value="mm">Millimeters</option>
          </select>
        </label>
        {!valid && (
          <p role="alert">Choose a spacing between 1 mm and 24 inches.</p>
        )}
        <p>
          At low zoom some grid lines are hidden. Snap to Grid still uses the
          exact spacing.
        </p>
        <div className="modal-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" disabled={!valid}>
            Apply and show grid
          </button>
        </div>
      </form>
    </dialog>
  );
}
