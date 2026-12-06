import { Fragment, useLayoutEffect, useRef } from "react";
import { areaBreakdownLabels, type Markup, type Scale } from "../model";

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
  drawing: number | undefined;
  selected: number | undefined;
  onBegin: () => boolean;
  onFinish: () => void;
  onCancel: () => void;
  onSelect: (index: number | undefined) => void;
  onRemove: () => boolean;
}) {
  const add = useRef<HTMLButtonElement>(null);
  const restoreAddFocus = useRef(false);
  const count = markup.cutouts?.length ?? 0;
  const labels = areaBreakdownLabels(markup, pageScale);
  useLayoutEffect(() => {
    if (drawing !== undefined || disabled || !restoreAddFocus.current) return;
    restoreAddFocus.current = false;
    const button = add.current;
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
                    Cutout {index + 1} · {area} clipped footprint
                  </option>
                ))}
              </select>
            </label>
          )}
          {count > 0 && (
            <small>Overlapping footprints are deducted once.</small>
          )}
          <div className="field-row cutout-actions">
            <button
              ref={add}
              onClick={() => {
                if (onBegin()) restoreAddFocus.current = true;
              }}
            >
              Add polygon cutout
            </button>
            {selected !== undefined && (
              <button
                onClick={() => {
                  if (onRemove()) restoreAddFocus.current = true;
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
            Click the cutter corners. Portions outside the measurement are
            clipped. Enter finishes, Backspace removes a corner, and Escape
            cancels.
          </p>
          <output aria-label="Cutout corners">{drawing} placed</output>
          <div className="field-row cutout-actions">
            <button
              className="primary"
              disabled={drawing < 3}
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
