import { useState } from "react";
import { axisRatioScale, ratioScale, scaleSchema, type Unit } from "../model";
import { builtinScalePresets, readScalePresets } from "../scale-presets";
import {
  validateBlankSheets,
  maxBlankSheets,
  paperPresets,
  paperUnitPoints,
  type BlankSheetsOptions,
  type PaperUnit,
} from "./blank-sheets";
export default function BlankSheetsDialog({
  size,
  newProject = false,
  afterSheet,
  busy,
  onCancel,
  onCreate,
}: {
  size?: [number, number];
  newProject?: boolean;
  afterSheet?: number;
  busy: boolean;
  onCancel: () => void;
  onCreate: (options: BlankSheetsOptions) => void;
}) {
  const title = newProject ? "New project" : "Blank sheets";
  const [name, setName] = useState(newProject ? "Untitled" : "Blank sheets");
  const [preset, setPreset] = useState(size ? "current" : "letter");
  // Physical dimensions survive unit changes; editable strings retain partial input.
  const fromPoints = (points: [number, number], unit: PaperUnit) => ({
    points,
    unit,
    fields: points.map((side) =>
      String(Number((side / paperUnitPoints[unit]).toPrecision(12))),
    ),
  });
  const [paper, setPaper] = useState(() =>
    fromPoints(size ?? [612, 792], "in"),
  );
  const {
    unit,
    fields: [width, height],
  } = paper;
  const [scaleId, setScaleId] = useState("");
  const [custom, setCustom] = useState("48");
  const [scaleUnit, setScaleUnit] = useState<Unit>("ft");
  const [presets] = useState(() => {
    try {
      return [...builtinScalePresets, ...readScalePresets(localStorage)];
    } catch {
      return builtinScalePresets;
    }
  });
  const [count, setCount] = useState("1");
  const options: BlankSheetsOptions = {
    name,
    unit,
    width: paper.points[0] / paperUnitPoints[unit],
    height: paper.points[1] / paperUnitPoints[unit],
    count: Number(count),
  };
  let error = "";
  try {
    validateBlankSheets(options);
    if (scaleId === "custom") {
      options.scale = scaleSchema.parse(ratioScale(Number(custom), scaleUnit));
    } else if (scaleId) {
      const preset = presets.find((p) => p.id === scaleId)!;
      const {
        horizontal,
        vertical,
        unit,
        lengthFormat,
        decimalPlaces,
        fractionDenominator,
      } = preset;
      const scale =
        horizontal === vertical
          ? ratioScale(horizontal, unit)
          : axisRatioScale(horizontal, vertical, unit, 1, 0);
      options.scale = {
        ...scale,
        label: preset.name,
        lengthFormat,
        decimalPlaces,
        fractionDenominator,
      };
    }
  } catch (e) {
    error = (e as Error).message;
  }
  const editDimension = (index: 0 | 1, value: string) => {
    const points: [number, number] = [...paper.points];
    const fields = [...paper.fields];
    fields[index] = value;
    points[index] = Number(value) * paperUnitPoints[unit];
    setPaper({ unit, points, fields });
    setPreset("custom");
  };
  const choosePreset = (id: string) => {
    setPreset(id);
    if (id === "current" && size) setPaper(fromPoints(size, "in"));
    else {
      const value = paperPresets.find((p) => p.id === id);
      if (value)
        setPaper(
          fromPoints(
            [
              value.width * paperUnitPoints[value.unit],
              value.height * paperUnitPoints[value.unit],
            ],
            value.unit,
          ),
        );
    }
  };
  const changeUnit = (next: PaperUnit) =>
    setPaper(fromPoints(paper.points, next));
  const ratio = !error ? options.width / options.height : 8.5 / 11;
  return (
    <div className="modal-backdrop">
      <form
        className="modal blank-sheets-modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy && !error) onCreate(options);
        }}
      >
        <div className="modal-heading">
          <h2>{title}</h2>
          <button
            type="button"
            aria-label={
              newProject ? "Cancel new project" : "Cancel blank sheets"
            }
            disabled={busy}
            onClick={onCancel}
          >
            ×
          </button>
        </div>
        <p>
          {afterSheet
            ? `Insert after sheet ${afterSheet}. Existing drawings and scales stay unchanged.`
            : "Set the paper size and drawing scale for all new sheets. You can paste pages from another tab after creating the document."}
        </p>
        <label>
          Document name
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={busy}
          />
        </label>
        <div className="blank-sheets-layout">
          <div
            className="blank-paper-preview"
            aria-label="Paper orientation preview"
          >
            <div
              style={{
                width: Math.min(150, 170 * ratio),
                height: Math.min(170, 150 / ratio),
              }}
            >
              <span>
                {width || "–"} × {height || "–"}
                <br />
                {unit}
              </span>
            </div>
          </div>
          <div className="blank-paper-fields">
            <label>
              Paper size
              <select
                aria-label="Paper size"
                value={preset}
                onChange={(e) => choosePreset(e.target.value)}
                disabled={busy}
              >
                {size && <option value="current">Current sheet</option>}
                {paperPresets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · {p.width} × {p.height} {p.unit}
                  </option>
                ))}
                <option value="custom">Custom</option>
              </select>
            </label>
            <label>
              Paper units
              <select
                aria-label="Paper units"
                value={unit}
                onChange={(e) => changeUnit(e.target.value as PaperUnit)}
                disabled={busy}
              >
                <option value="in">Inches</option>
                <option value="mm">Millimetres</option>
              </select>
            </label>
            <div className="blank-paper-dimensions">
              <label>
                Paper width
                <input
                  type="number"
                  step="any"
                  value={width}
                  onChange={(e) => {
                    editDimension(0, e.target.value);
                  }}
                  disabled={busy}
                />
              </label>
              <label>
                Paper height
                <input
                  type="number"
                  step="any"
                  value={height}
                  onChange={(e) => {
                    editDimension(1, e.target.value);
                  }}
                  disabled={busy}
                />
              </label>
            </div>
            <button
              type="button"
              onClick={() => {
                setPaper({
                  ...paper,
                  points: [paper.points[1], paper.points[0]],
                  fields: [height, width],
                });
                setPreset("custom");
              }}
              disabled={busy}
            >
              Swap orientation
            </button>
            <label>
              Number of sheets
              <input
                type="number"
                min="1"
                max={maxBlankSheets}
                step="1"
                value={count}
                onChange={(e) => setCount(e.target.value)}
                disabled={busy}
              />
            </label>
          </div>
        </div>
        {!afterSheet && (
          <>
            <label>
              Drawing scale
              <select
                aria-label="Drawing scale"
                disabled={busy}
                value={scaleId}
                onChange={(e) => setScaleId(e.target.value)}
              >
                <option value="">Set later</option>
                {presets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
                <option value="custom">Custom ratio…</option>
              </select>
            </label>
            {scaleId === "custom" && (
              <div className="blank-paper-dimensions">
                <label>
                  Scale ratio (1 to)
                  <input
                    type="number"
                    step="any"
                    value={custom}
                    onChange={(e) => setCustom(e.target.value)}
                    disabled={busy}
                  />
                </label>
                <label>
                  Measurement units
                  <select
                    value={scaleUnit}
                    onChange={(e) => setScaleUnit(e.target.value as Unit)}
                    disabled={busy}
                  >
                    <option value="ft">Feet</option>
                    <option value="in">Inches</option>
                    <option value="m">Metres</option>
                    <option value="mm">Millimetres</option>
                  </select>
                </label>
              </div>
            )}
          </>
        )}
        {error && (
          <p role="alert" className="blank-paper-error">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
          <button className="primary" type="submit" disabled={busy || !!error}>
            {afterSheet ? "Prepare blank sheets" : "Create document"}
          </button>
        </div>
      </form>
    </div>
  );
}
