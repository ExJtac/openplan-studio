import { Fragment, useLayoutEffect, useRef } from "react";
import { areaBreakdownLabels, type Markup, type Scale } from "../model";
import type { CutoutDrawing, CutoutKind } from "./drawing-gestures";

export default function CutoutProperties({
  markup,
  pageScale,
  disabled,
  drawing,
  selected,
  onBegin,
  onFinish,
  onCancel,
  onSelect,
  onRemove,
}: {
  markup: Markup;
  pageScale?: Scale;
  disabled: boolean;
  drawing?: CutoutDrawing;
  selected: number | undefined;
  onBegin: (kind: CutoutKind) => boolean;
  onFinish: () => void;
  onCancel: () => void;
  onSelect: (index: number | undefined) => void;
  onRemove: () => boolean;
}) {
  const addPolygon = useRef<HTMLButtonElement>(null);
  const addEllipse = useRef<HTMLButtonElement>(null);
  const restoreAddFocus = useRef<CutoutKind | null>(null);
  const count = markup.cutouts?.length ?? 0;
  const labels = areaBreakdownLabels(markup, pageScale);
  const selectedCutter =
    selected === undefined ? undefined : markup.cutouts?.[selected];
  const selectedEllipse = selectedCutter && !Array.isArray(selectedCutter);
  const begin = (kind: CutoutKind) => {
    if (onBegin(kind)) restoreAddFocus.current = kind;
  };
  useLayoutEffect(() => {
    if (drawing !== undefined || disabled || !restoreAddFocus.current) return;
    const button = (
      restoreAddFocus.current === "ellipse" ? addEllipse : addPolygon
    ).current;
    restoreAddFocus.current = null;
    if (
      button &&
      button.ownerDocument.activeElement === button.ownerDocument.body
    )
      button.focus();
  }, [drawing, count, disabled]);
  return (
    <fieldset className="cutout-properties" disabled={disabled}>
      <legend>Cutouts</legend>
      <dl className="cutout-values">
        <dt>Gross area</dt>
        <dd>{labels.gross}</dd>
        <dt>Total cutout deduction</dt>
        <dd>{labels.deduction}</dd>
        <dt>Net area</dt>
        <dd>{labels.net}</dd>
        {labels.netVolume !== undefined && (
          <>
            <dt>Net volume</dt>
            <dd>{labels.netVolume}</dd>
          </>
        )}
      </dl>
      {labels.hasEllipses && (
        <div className="cutout-accuracy">
          <p>Ellipse deductions are approximate.</p>
          {labels.curveOverestimate && (
            <p>
              Net area curve overestimate at most{" "}
              <span className="curve-bound-value">
                {labels.curveOverestimate}
              </span>
              .
            </p>
          )}
          {labels.volumeCurveOverestimate && (
            <p>
              Net volume curve overestimate at most{" "}
              <span className="curve-bound-value">
                {labels.volumeCurveOverestimate}
              </span>
              .
            </p>
          )}
          {labels.curveOverestimate && (
            <p>Curve bounds are before numeric and display rounding.</p>
          )}
        </div>
      )}
      {drawing === undefined ? (
        <Fragment key="summary">
          {count > 0 && (
            <label>
              Selected cutout
              <select
                value={selected ?? ""}
                onChange={(event) => {
                  const index = event.target.value;
                  onSelect(index === "" ? undefined : Number(index));
                }}
              >
                <option value="">None</option>
                {labels.clippedFootprints.map((area, index) => (
                  <option value={index} key={index}>
                    {Array.isArray(markup.cutouts?.[index])
                      ? "Cutout"
                      : "Ellipse cutout"}{" "}
                    {index + 1} · {area} clipped footprint
                  </option>
                ))}
              </select>
            </label>
          )}
          {count > 0 && (
            <small>Overlapping footprints are deducted once.</small>
          )}
          {selectedEllipse && (
            <small>
              Drag the center to move the ellipse or move either radius handle
              to reshape it.
            </small>
          )}
          <div className="field-row cutout-actions">
            <button ref={addPolygon} onClick={() => begin("polygon")}>
              Add polygon cutout
            </button>
            <button ref={addEllipse} onClick={() => begin("ellipse")}>
              Add ellipse cutout
            </button>
            {selected !== undefined && (
              <button
                onClick={() => {
                  if (onRemove())
                    restoreAddFocus.current = selectedEllipse
                      ? "ellipse"
                      : "polygon";
                }}
              >
                Remove selected cutout
              </button>
            )}
          </div>
        </Fragment>
      ) : (
        <Fragment key="drawing">
          <p className="cutout-instructions">
            {drawing.kind === "ellipse"
              ? "Click two opposite corners of the ellipse bounds."
              : "Click the cutter corners."}{" "}
            Portions outside the measurement are clipped. Enter finishes,
            Backspace removes a corner, and Escape cancels.
          </p>
          <output aria-label="Cutout corners">
            {drawing.points.length} placed
          </output>
          <div className="field-row cutout-actions">
            <button
              className="primary"
              disabled={
                drawing.points.length < (drawing.kind === "ellipse" ? 2 : 3)
              }
              onClick={onFinish}
            >
              Finish cutout
            </button>
            <button onClick={onCancel}>Cancel cutout</button>
          </div>
        </Fragment>
      )}
    </fieldset>
  );
}
