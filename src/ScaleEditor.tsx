import { useState } from "react";
import {
  axisRatioScale,
  calibrate,
  calibrateAxis,
  ratioScale,
  scaleRatios,
  type ScalePage,
  type Point,
  type Scale,
  type Unit,
} from "./model";
import { knownDistance } from "./inputs/known-distance";
import ScalePresets from "./ScalePresets";
import { formatSheetRange, parseSheetRange } from "./inputs/sheet-range";
export default function ScaleEditor({
  scale,
  regionName,
  userUnit,
  rotation,
  points,
  axis,
  pages,
  currentPage,
  onApply,
  onCalibrate,
  onClose,
}: {
  scale?: Scale;
  regionName?: string;
  userUnit: number;
  rotation: number;
  points?: Point[];
  axis: "both" | "horizontal" | "vertical";
  pages: ScalePage[];
  currentPage: number;
  onApply: (
    scale: Scale,
    name: string,
    recalculate: boolean,
    pages: number[],
  ) => void;
  onCalibrate?: () => void;
  onClose: () => void;
}) {
  const ratios = scaleRatios(
    scale ?? ratioScale(48, "ft", userUnit),
    userUnit,
    rotation,
  );
  const initialH = String(Number(ratios.horizontal.toPrecision(12))),
    initialV = String(Number(ratios.vertical.toPrecision(12)));
  const initialSeparate = ratios.horizontal !== ratios.vertical;
  const [lengthFormat, setLengthFormat] = useState(
    scale?.lengthFormat ?? "decimal",
  );
  const [decimalPlaces, setDecimalPlaces] = useState(scale?.decimalPlaces ?? 2);
  const [fractionDenominator, setFractionDenominator] = useState<
    NonNullable<Scale["fractionDenominator"]>
  >(scale?.fractionDenominator ?? 32);
  const [selectedPages, setSelectedPages] = useState([currentPage]);
  // Sheet numbers in the range field are positions in the working sheet order,
  // matching the "Sheet N" labels; source page indexes stay internal.
  const rangeOf = (selected: number[]) =>
    formatSheetRange(
      pages.flatMap((p, index) =>
        selected.includes(p.page) ? [index + 1] : [],
      ),
    );
  const [range, setRange] = useState(() => rangeOf([currentPage])),
    [rangeError, setRangeError] = useState("");
  const selectPages = (selected: number[]) => {
    setSelectedPages(selected);
    setRange(rangeOf(selected));
    setRangeError("");
  };
  const selectRange = () => {
    const parsed = parseSheetRange(range, pages.length);
    if (!parsed.ok) return setRangeError(parsed.message);
    selectPages(parsed.sheets.map((sheet) => pages[sheet - 1].page));
  };
  const [horizontal, setHorizontal] = useState(initialH),
    [vertical, setVertical] = useState(initialV);
  const [separate, setSeparate] = useState(initialSeparate),
    [unit, setUnit] = useState<Unit>(scale?.unit ?? "ft");
  const [name, setName] = useState(regionName ?? ""),
    [known, setKnown] = useState("");
  const [recalculate, setRecalculate] = useState(!scale),
    [error, setError] = useState("");
  const selectedScale = (): Scale => {
    let next: Scale;
    if (points) {
      const length = knownDistance(known, unit);
      if (axis === "both")
        next = calibrate(points[0], points.at(-1)!, length, unit);
      else {
        if (!scale)
          throw new Error("Set an initial scale before calibrating one axis.");
        next = calibrateAxis(
          scale,
          points[0],
          points.at(-1)!,
          length,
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
    return { ...next, lengthFormat, decimalPlaces, fractionDenominator };
  };
  let preview = "";
  if (points && known.trim()) {
    try {
      const ratios = scaleRatios(selectedScale(), userUnit, rotation);
      preview =
        "Drawing scale 1:" +
        Number(ratios.horizontal.toPrecision(6)) +
        (ratios.horizontal !== ratios.vertical
          ? " horizontal, 1:" +
            Number(ratios.vertical.toPrecision(6)) +
            " vertical"
          : "");
    } catch {
      /* Validate when submitted so partial input stays editable. */
    }
  }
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
            const next = selectedScale();
            if (regionName !== undefined && !name.trim())
              throw new Error("Enter a name for the scale region.");
            if (!selectedPages.length && regionName === undefined)
              throw new Error("Select at least one sheet.");
            onApply(next, name.trim(), recalculate, selectedPages);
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
        {onCalibrate && !points && (
          <button
            type="button"
            className="calibrate-action"
            onClick={onCalibrate}
          >
            Calibrate from two points
          </button>
        )}
        <p>
          {points
            ? "Enter the real distance between the endpoints. Use the display units below or enter a dimension such as 10′ 6 1/2″ or 3000 mm."
            : "Enter the drawing ratio. For 1/4 inch = 1 foot, use 48. Horizontal and vertical follow the sheet as currently displayed."}
        </p>
        {points ? (
          <label>
            Known distance
            <input
              autoFocus
              required
              type="text"
              aria-label="Known distance"
              placeholder="10′ 6 1/2″"
              value={known}
              onChange={(e) => {
                setKnown(e.target.value);
                setError("");
              }}
            />
            <output aria-live="polite">{preview}</output>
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
        {!points && (
          <ScalePresets
            current={selectedScale}
            userUnit={userUnit}
            rotation={rotation}
            onSelect={(preset) => {
              setHorizontal(String(preset.horizontal));
              setVertical(String(preset.vertical));
              setSeparate(preset.horizontal !== preset.vertical);
              setUnit(preset.unit);
              setLengthFormat(preset.lengthFormat ?? "decimal");
              setDecimalPlaces(preset.decimalPlaces ?? 2);
              setFractionDenominator(preset.fractionDenominator ?? 32);
            }}
          />
        )}
        {regionName === undefined && pages.length > 1 && (
          <details className="scale-page-selection">
            <summary>
              Apply to other sheets ({selectedPages.length} selected)
            </summary>
            <p>
              The same physical drawing ratio is applied along each selected
              sheet's displayed axes, accounting for its rotation and PDF units.
              Region scales are unchanged.
            </p>
            <div className="scale-axis-actions">
              <button
                type="button"
                onClick={() => selectPages(pages.map((p) => p.page))}
              >
                Select all included sheets
              </button>
              <button type="button" onClick={() => selectPages([currentPage])}>
                Current sheet only
              </button>
            </div>
            <div className="scale-sheet-range">
              <label>
                Sheet range
                <input
                  aria-label="Sheet range"
                  aria-invalid={rangeError ? true : undefined}
                  aria-describedby={
                    rangeError ? "scale-sheet-range-error" : undefined
                  }
                  inputMode="numeric"
                  placeholder="1-3, 5"
                  value={range}
                  onChange={(e) => {
                    setRange(e.target.value);
                    setRangeError("");
                  }}
                  onKeyDown={(e) => {
                    // Enter selects the typed sheets; it must not submit the scale.
                    if (e.key !== "Enter") return;
                    e.preventDefault();
                    selectRange();
                  }}
                />
              </label>
              <button type="button" onClick={selectRange}>
                Select range
              </button>
            </div>
            {rangeError && (
              <p id="scale-sheet-range-error" role="alert">
                {rangeError}
              </p>
            )}
            <div className="scale-page-list">
              {pages.map((p) => (
                <label className="checkbox-label" key={p.page}>
                  <input
                    type="checkbox"
                    aria-label={`Apply scale to ${p.label}`}
                    checked={selectedPages.includes(p.page)}
                    onChange={(e) =>
                      selectPages(
                        e.target.checked
                          ? [...selectedPages, p.page]
                          : selectedPages.filter((n) => n !== p.page),
                      )
                    }
                  />
                  {p.label}
                </label>
              ))}
            </div>
          </details>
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
        {(unit === "ft" || unit === "in") && (
          <label>
            Length format
            <select
              aria-label="Length format"
              value={lengthFormat}
              onChange={(e) =>
                setLengthFormat(e.target.value as "decimal" | "feet-inches")
              }
            >
              <option value="decimal">Decimal</option>
              <option value="feet-inches">Feet and fractional inches</option>
            </select>
          </label>
        )}
        {lengthFormat === "feet-inches" && (unit === "ft" || unit === "in") && (
          <label>
            Fraction precision
            <select
              aria-label="Fraction precision"
              value={fractionDenominator}
              onChange={(e) =>
                setFractionDenominator(
                  Number(e.target.value) as NonNullable<
                    Scale["fractionDenominator"]
                  >,
                )
              }
            >
              {[1, 2, 4, 8, 16, 32, 64].map((n) => (
                <option key={n} value={n}>
                  {n === 1 ? "1 inch" : `1/${n} inch`}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Decimal precision (including area and volume)
          <select
            aria-label="Decimal precision"
            value={decimalPlaces}
            onChange={(e) => setDecimalPlaces(Number(e.target.value))}
          >
            {[0, 1, 2, 3, 4, 5, 6].map((n) => (
              <option key={n} value={n}>
                {n} decimal places
              </option>
            ))}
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
            : selectedPages.length === 1 && selectedPages[0] === currentPage
              ? "Apply to this page"
              : `Apply to ${selectedPages.length} sheets`}
        </button>
      </form>
    </div>
  );
}
