import { Fragment, useLayoutEffect, useRef, type RefObject } from "react";
import { polylengthLabels, type Markup, type Scale } from "../model";

export default function CurvedPolylengthProperties({
  surface,
  markup,
  pageScale,
  disabled,
  segment,
  drawing,
  onSelect,
  onBegin,
  onApply,
  onCancel,
  onRestore,
}: {
  surface: RefObject<SVGSVGElement | null>;
  markup: Markup;
  pageScale?: Scale;
  disabled: boolean;
  segment?: number;
  drawing?: { pinned: boolean; valid: boolean; preview?: Markup };
  onSelect: (segment?: number) => void;
  onBegin: () => boolean;
  onApply: () => void;
  onCancel: () => void;
  onRestore: () => boolean;
}) {
  const curveButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const dedicated = markup.kind === "arc";
  const labels = dedicated ? undefined : polylengthLabels(markup, pageScale);
  const curved = segment !== undefined && !!markup.segmentArcs?.[segment];
  const preview =
    !dedicated &&
    drawing?.preview &&
    polylengthLabels(drawing.preview, pageScale);
  const curveBound = (preview || labels)?.curveBound;
  useLayoutEffect(() => {
    if (drawing || disabled || !restoreFocus.current) return;
    restoreFocus.current = false;
    const button = curveButton.current;
    if (!button) return;
    const { activeElement, body } = button.ownerDocument;
    if (activeElement === body || activeElement === surface.current)
      button.focus();
  }, [drawing, disabled, curved, surface]);
  return (
    <fieldset className="polylength-segments" disabled={disabled}>
      <legend>{dedicated ? "Arc geometry" : "Polylength segments"}</legend>
      {drawing ? (
        <Fragment key="drawing">
          <p>
            Move over the sheet to preview a curve. Click the through point,
            then apply.
          </p>
          <output aria-label="Arc draft">
            {drawing.pinned
              ? drawing.valid
                ? "Through point placed"
                : "Choose a point off the segment line"
              : "Choose a through point"}
          </output>
          {preview && segment !== undefined && (
            <dl className="cutout-values">
              <dt>Segment</dt>
              <dd>{preview.segments[segment]}</dd>
              <dt>Total</dt>
              <dd>{preview.total}</dd>
            </dl>
          )}
          <div className="field-row cutout-actions">
            <button
              className="primary"
              disabled={!drawing.valid}
              onClick={onApply}
            >
              Apply curve
            </button>
            <button onClick={onCancel}>Cancel curve</button>
          </div>
        </Fragment>
      ) : (
        <Fragment key="properties">
          {!dedicated && (
            <label>
              Segment
              <select
                value={segment ?? ""}
                onChange={(e) => {
                  const value = e.currentTarget.value;
                  onSelect(value === "" ? undefined : Number(value));
                }}
              >
                <option value="">Choose a segment</option>
                {markup.points.slice(1).map((_, index) => (
                  <option key={index} value={index}>
                    Segment {index + 1} ·{" "}
                    {markup.segmentArcs?.[index] ? "Curved" : "Straight"}
                  </option>
                ))}
              </select>
            </label>
          )}
          {segment !== undefined && (
            <>
              {labels && (
                <dl className="cutout-values">
                  <dt>Length</dt>
                  <dd>{labels.segments[segment]}</dd>
                </dl>
              )}
              {curved && (
                <small>
                  {dedicated
                    ? "Drag the endpoints or midpoint to reshape the arc. Refit through a point to set a new circular sweep."
                    : "Drag the midpoint handle to reshape this curve."}
                </small>
              )}
              <div className="field-row cutout-actions">
                <button
                  ref={curveButton}
                  onClick={() => {
                    if (onBegin()) restoreFocus.current = true;
                  }}
                >
                  {curved ? "Refit through point" : "Curve through point"}
                </button>
                {curved && !dedicated && (
                  <button
                    onClick={() => {
                      if (onRestore()) restoreFocus.current = true;
                    }}
                  >
                    Restore straight
                  </button>
                )}
              </div>
            </>
          )}
        </Fragment>
      )}
      {curveBound !== undefined && (
        <p>
          Total curve length tolerance{" "}
          <span className="curve-bound-value">±{curveBound}</span> before
          numeric and display rounding.
        </p>
      )}
    </fieldset>
  );
}
