import { useState } from "react";
import {
  axisRatioScale,
  calibrate,
  calibrateAxis,
  ratioScale,
  type Point,
  type Scale,
  type Unit,
} from "./model";
export default function ScaleEditor({
  scale,
  regionName,
  userUnit,
  rotation,
  points,
  axis,
  onApply,
  onClose,
}: {
  scale?: Scale;
  regionName?: string;
  userUnit: number;
  rotation: number;
  points?: Point[];
  axis: "both" | "horizontal" | "vertical";
  onApply: (scale: Scale, name: string, recalculate: boolean) => void;
  onClose: () => void;
}) {
  const swapped = Math.abs(rotation % 180) === 90;
  const paper = (0.0254 / 72) * userUnit;
  const x = scale?.metersPerPoint ?? paper * 48,
    y = scale?.metersPerPointY ?? x;
  const initialH = String(Number(((swapped ? y : x) / paper).toPrecision(12))),
    initialV = String(Number(((swapped ? x : y) / paper).toPrecision(12)));
  const initialSeparate = x !== y;
  const [horizontal, setHorizontal] = useState(initialH),
    [vertical, setVertical] = useState(initialV);
  const [separate, setSeparate] = useState(initialSeparate),
    [unit, setUnit] = useState<Unit>(scale?.unit ?? "ft");
  const [name, setName] = useState(regionName ?? ""),
    [known, setKnown] = useState("");
  const [recalculate, setRecalculate] = useState(!scale),
    [error, setError] = useState("");
  return (
    <div className="modal-backdrop">
      <form
        className="modal scale-editor"
        role="dialog"
        aria-modal="true"
        aria-label={regionName !== undefined ? "Scale region" : "Page scale"}
        onSubmit={(e) => {
          e.preventDefault();
          setError("");
          try {
            let next: Scale;
            if (points) {
              if (axis === "both")
                next = calibrate(
                  points[0],
                  points.at(-1)!,
                  Number(known),
                  unit,
                );
              else {
                if (!scale)
                  throw new Error(
                    "Set an initial scale before calibrating one axis.",
                  );
                next = calibrateAxis(
                  scale,
                  points[0],
                  points.at(-1)!,
                  Number(known),
                  unit,
                  axis,
                  rotation,
                );
              }
            } else if (
              scale &&
              horizontal === initialH &&
              vertical === initialV &&
              separate === initialSeparate
            )
              next = { ...scale, unit };
            else
              next = separate
                ? axisRatioScale(
                    Number(horizontal),
                    Number(vertical),
                    unit,
                    userUnit,
                    rotation,
                  )
                : ratioScale(Number(horizontal), unit, userUnit);
            if (regionName !== undefined && !name.trim())
              throw new Error("Enter a name for the scale region.");
            onApply(next, name.trim(), recalculate);
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
          }
        }}
      >
        <div className="modal-heading">
          <h2>
            {points
              ? `Calibrate ${axis === "both" ? "known distance" : axis + " axis"}`
              : regionName !== undefined
                ? "Set region scale"
                : "Set page scale"}
          </h2>
          <button
            type="button"
            aria-label="Close scale dialog"
            onClick={onClose}
          >
            ×
          </button>
        </div>
        {regionName !== undefined && (
          <label>
            Region name
            <input
              aria-label="Region name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
        )}
        <p>
          {points
            ? "Enter the real-world distance for the selected points. Axis calibration uses their separation along that displayed axis."
            : "Enter the drawing ratio. For 1/4 inch = 1 foot, use 48. Horizontal and vertical follow the sheet as currently displayed."}
        </p>
        {points ? (
          <label>
            Known distance
            <input
              autoFocus
              required
              type="number"
              min="0.000001"
              step="any"
              value={known}
              onChange={(e) => setKnown(e.target.value)}
            />
          </label>
        ) : (
          <>
            <label>
              {separate
                ? "Horizontal scale denominator (1 : …)"
                : "Scale denominator (1 : …)"}
              <input
                aria-label={
                  separate
                    ? "Horizontal scale denominator"
                    : "Scale denominator (1 : …)"
                }
                required
                type="number"
                min="0.000001"
                step="any"
                value={horizontal}
                onChange={(e) => setHorizontal(e.target.value)}
              />
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={separate}
                onChange={(e) => setSeparate(e.target.checked)}
              />
              Separate horizontal and vertical scales
            </label>
            {separate && (
              <label>
                Vertical scale denominator (1 : …)
                <input
                  aria-label="Vertical scale denominator"
                  required
                  type="number"
                  min="0.000001"
                  step="any"
                  value={vertical}
                  onChange={(e) => setVertical(e.target.value)}
                />
              </label>
            )}
          </>
        )}
        <label>
          Display units
          <select
            aria-label="Display units"
            value={unit}
            onChange={(e) => setUnit(e.target.value as Unit)}
          >
            <option value="ft">Feet</option>
            <option value="in">Inches</option>
            <option value="m">Meters</option>
            <option value="mm">Millimeters</option>
          </select>
        </label>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={recalculate}
            onChange={(e) => setRecalculate(e.target.checked)}
          />
          {regionName !== undefined
            ? "Recalculate measurements using or inside this region"
            : "Recalculate measurements using the page scale"}
        </label>
        <p>
          Existing measurements keep their calibration unless recalculation is
          selected. You can also reassign a selected measurement afterward.
        </p>
        {error && (
          <p role="alert" className="crop-error">
            {error}
          </p>
        )}
        <button className="primary" type="submit">
          {regionName !== undefined
            ? "Apply region scale"
            : "Apply to this page"}
        </button>
      </form>
    </div>
  );
}
