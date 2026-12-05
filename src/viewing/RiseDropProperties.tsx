import { useLayoutEffect, useRef, useState } from "react";
import {
  markupScale,
  physicalDistanceText,
  polylengthLabels,
  units,
  type Markup,
  type Scale,
  type Unit,
} from "../model";

type Draft = { unit: Unit; text: string; meters: number | null };

export default function RiseDropProperties({
  markup,
  pageScale,
  disabled,
  onApply,
}: {
  markup: Markup;
  pageScale?: Scale;
  disabled: boolean;
  onApply: (meters: number) => boolean;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const restoreEditFocus = useRef(false);
  const savedMeters = markup.riseDropMeters ?? 0;
  const labels = polylengthLabels(markup, pageScale);
  useLayoutEffect(() => {
    if (draft || !restoreEditFocus.current) return;
    restoreEditFocus.current = false;
    const button = editButton.current;
    if (
      button &&
      button.ownerDocument.activeElement === button.ownerDocument.body
    )
      button.focus();
  }, [draft, savedMeters]);
  const start = () => {
    const preferred = markupScale(markup, pageScale)?.unit ?? "m";
    const unit = Number.isFinite(savedMeters / units[preferred])
      ? preferred
      : "m";
    setDraft({
      unit,
      text: physicalDistanceText(savedMeters, unit),
      meters: savedMeters,
    });
  };
  const showSummary = () => {
    restoreEditFocus.current = true;
    setDraft(null);
  };
  const apply = (meters: number) => {
    if (onApply(meters)) showSummary();
  };
  return (
    <fieldset className="rise-drop-properties" disabled={disabled}>
      <legend>Rise/drop</legend>
      <dl className="rise-drop-values">
        <dt>Plan length</dt>
        <dd>{labels.plan}</dd>
        <dt>Vertical travel</dt>
        <dd>{labels.riseDrop}</dd>
        <dt>Total</dt>
        <dd>{labels.total}</dd>
      </dl>
      {draft ? (
        <form
          className="rise-drop-editor"
          onSubmit={(event) => {
            event.preventDefault();
            if (draft.meters !== null) apply(draft.meters);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              showSummary();
            }
          }}
        >
          <div className="field-row rise-drop-fields">
            <label>
              Total vertical travel
              <input
                autoFocus
                type="number"
                min="0"
                step="any"
                aria-invalid={draft.meters === null}
                value={draft.text}
                onChange={(event) => {
                  const { value: text, valueAsNumber: distance } =
                    event.currentTarget;
                  setDraft({
                    ...draft,
                    text,
                    meters:
                      Number.isFinite(distance) && distance >= 0
                        ? distance * units[draft.unit]
                        : null,
                  });
                }}
              />
            </label>
            <label>
              Rise/drop units
              <select
                value={draft.unit}
                onChange={(event) => {
                  const unit = event.target.value as Unit;
                  setDraft({
                    ...draft,
                    unit,
                    text:
                      draft.meters === null
                        ? draft.text
                        : physicalDistanceText(draft.meters, unit),
                  });
                }}
              >
                {(Object.keys(units) as Unit[]).map((unit) => (
                  <option
                    key={unit}
                    disabled={
                      draft.meters !== null &&
                      !Number.isFinite(draft.meters / units[unit])
                    }
                  >
                    {unit}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {draft.meters === null && (
            <span role="alert">Enter a finite distance of zero or more.</span>
          )}
          <div className="field-row rise-drop-actions">
            <button
              type="submit"
              className="primary"
              disabled={draft.meters === null}
            >
              Apply rise/drop
            </button>
            <button type="button" onClick={showSummary}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="field-row rise-drop-actions">
          <button ref={editButton} onClick={start}>
            Edit rise/drop
          </button>
          {savedMeters > 0 && (
            <button onClick={() => apply(0)}>Reset rise/drop</button>
          )}
        </div>
      )}
    </fieldset>
  );
}
