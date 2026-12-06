import { useRef, useState } from "react";
import ModalDialog from "../dialogs/ModalDialog";
import {
  canCloseWall,
  markupScale,
  physicalDistanceText,
  units,
  wallAreaLabels,
  wallDimensionsSchema,
  wallDimensionsError,
  type Markup,
  type Scale,
  type Unit,
  type WallDimensions,
} from "../model";

type DistanceDraft = { text: string; meters: number | null | undefined };
type OpeningDraft = {
  id: string;
  name: string;
  width: DistanceDraft;
  height: DistanceDraft;
  count: string;
};
function displayDistance(
  meters: DistanceDraft["meters"],
  unit: Unit,
): DistanceDraft {
  return {
    meters,
    text:
      meters === null || meters === undefined
        ? ""
        : physicalDistanceText(meters, unit),
  };
}
function readDistance(input: HTMLInputElement, unit: Unit): DistanceDraft {
  const { value: text, valueAsNumber: value } = input;
  if (!text && !input.validity.badInput) return { text, meters: null };
  const meters = value * units[unit];
  return {
    text,
    meters: Number.isFinite(meters) && meters > 0 ? meters : undefined,
  };
}

export function WallAreaProperties({
  markup,
  pageScale,
  disabled,
  onEdit,
}: {
  markup: Markup;
  pageScale?: Scale;
  disabled: boolean;
  onEdit: () => void;
}) {
  const labels = wallAreaLabels(markup, pageScale);
  if (!labels) return null;
  return (
    <fieldset className="wall-area-properties" disabled={disabled}>
      <legend>Wall area</legend>
      <dl className="wall-area-values">
        <dt>Plan run</dt>
        <dd>{labels.run}</dd>
        <dt>Wall height</dt>
        <dd>{labels.height}</dd>
        <dt>Gross wall area</dt>
        <dd>{labels.gross}</dd>
        <dt>Opening deductions</dt>
        <dd>{labels.deduction}</dd>
        <dt>Net wall area</dt>
        <dd>{labels.net}</dd>
      </dl>
      <button onClick={onEdit}>Edit wall dimensions</button>
    </fieldset>
  );
}

export default function WallDimensionsDialog({
  markup,
  pageScale,
  busy,
  onApply,
  onClose,
}: {
  markup: Markup & { wall: WallDimensions };
  pageScale?: Scale;
  busy: boolean;
  onApply: (value: WallDimensions) => void;
  onClose: () => void;
}) {
  const [unit, setUnit] = useState<Unit>(
    () => markupScale(markup, pageScale)?.unit ?? "m",
  );
  const [height, setHeight] = useState(() =>
    displayDistance(markup.wall.heightMeters, unit),
  );
  const [closed, setClosed] = useState(markup.wall.closed);
  const [openings, setOpenings] = useState<OpeningDraft[]>(() =>
    markup.wall.openings.map((opening) => ({
      id: opening.id,
      name: opening.name,
      width: displayDistance(opening.widthMeters, unit),
      height: displayDistance(opening.heightMeters, unit),
      count: String(opening.count),
    })),
  );
  const addOpeningButton = useRef<HTMLButtonElement>(null);
  const pendingOpeningFocus = useRef<string | null>(null);
  const updateOpening = (id: string, update: Partial<OpeningDraft>) =>
    setOpenings((current) =>
      current.map((row) => (row.id === id ? { ...row, ...update } : row)),
    );
  const convert = (draft: DistanceDraft, target: Unit) =>
    draft.meters === undefined ? draft : displayDistance(draft.meters, target);
  const changeUnits = (target: Unit) => {
    setHeight((draft) => convert(draft, target));
    setOpenings((current) =>
      current.map((row) => ({
        ...row,
        width: convert(row.width, target),
        height: convert(row.height, target),
      })),
    );
    setUnit(target);
  };
  const parsed = wallDimensionsSchema.safeParse({
    heightMeters: height.meters,
    closed,
    openings: openings.map((row) => ({
      id: row.id,
      name: row.name,
      widthMeters: row.width.meters,
      heightMeters: row.height.meters,
      count: Number(row.count),
    })),
  });
  const labels = parsed.success
    ? wallAreaLabels({ ...markup, wall: parsed.data }, pageScale)
    : null;
  const dimensionError = wallDimensionsError(labels?.issue);
  const canApply = parsed.success && !busy && !dimensionError;
  const closable = canCloseWall(markup.points);
  const distanceProps = { type: "number", min: "0", step: "any" } as const;

  return (
    <ModalDialog label="Edit wall dimensions" busy={busy} onDismiss={onClose}>
      <form
        className="modal wall-dimensions-modal"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (canApply && parsed.success) onApply(parsed.data);
        }}
      >
        <h2>Edit wall dimensions</h2>
        <fieldset className="wall-dimensions-fields" disabled={busy}>
          <div className="wall-measurement-inputs">
            <label>
              Wall height
              <input
                data-modal-initial-focus
                {...distanceProps}
                value={height.text}
                aria-invalid={height.meters === undefined}
                onChange={(event) =>
                  setHeight(readDistance(event.currentTarget, unit))
                }
              />
            </label>
            <label>
              Dimension units
              <select
                value={unit}
                onChange={(event) => changeUnits(event.target.value as Unit)}
              >
                {(Object.keys(units) as Unit[]).map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="wall-close-path">
            <input
              type="checkbox"
              checked={closed}
              disabled={!closable}
              onChange={(event) => setClosed(event.currentTarget.checked)}
            />
            Close wall run
          </label>
          {!closable && (
            <p>
              A closed run needs three distinct corners and separate first and
              last points.
            </p>
          )}
          <p>
            Rectangular openings deduct width × height × count. Leave wall
            height blank if it is unknown.
          </p>
          {openings.map((row, index) => (
            <fieldset className="wall-opening" key={row.id}>
              <legend>Opening {index + 1}</legend>
              <label>
                Opening name
                <input
                  ref={(input) => {
                    if (input && pendingOpeningFocus.current === row.id) {
                      pendingOpeningFocus.current = null;
                      input.focus();
                    }
                  }}
                  value={row.name}
                  onChange={(event) =>
                    updateOpening(row.id, { name: event.target.value })
                  }
                />
              </label>
              <div className="wall-opening-inputs">
                <label>
                  Width
                  <input
                    {...distanceProps}
                    value={row.width.text}
                    onChange={(event) =>
                      updateOpening(row.id, {
                        width: readDistance(event.currentTarget, unit),
                      })
                    }
                  />
                </label>
                <label>
                  Height
                  <input
                    {...distanceProps}
                    value={row.height.text}
                    onChange={(event) =>
                      updateOpening(row.id, {
                        height: readDistance(event.currentTarget, unit),
                      })
                    }
                  />
                </label>
                <label>
                  Count
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={row.count}
                    onChange={(event) =>
                      updateOpening(row.id, { count: event.target.value })
                    }
                  />
                </label>
              </div>
              <button
                type="button"
                onClick={() => {
                  addOpeningButton.current?.focus();
                  setOpenings((current) =>
                    current.filter((item) => item.id !== row.id),
                  );
                }}
              >
                Remove opening {index + 1}
              </button>
            </fieldset>
          ))}
          <button
            ref={addOpeningButton}
            type="button"
            className="wall-add-opening"
            onClick={() => {
              const id = crypto.randomUUID();
              pendingOpeningFocus.current = id;
              setOpenings((current) => [
                ...current,
                {
                  id,
                  name: "",
                  width: displayDistance(null, unit),
                  height: displayDistance(null, unit),
                  count: "1",
                },
              ]);
            }}
          >
            Add opening
          </button>
        </fieldset>
        {!parsed.success && (
          <p role="alert">
            Enter a positive wall height or leave it blank. Each opening needs a
            name, positive dimensions, and a whole count of at least one.
          </p>
        )}
        {dimensionError && <p role="alert">{dimensionError}</p>}
        {labels && (
          <dl className="wall-area-values">
            <dt>Plan run</dt>
            <dd>{labels.run}</dd>
            <dt>Gross wall area</dt>
            <dd>{labels.gross}</dd>
            <dt>Opening deductions</dt>
            <dd>{labels.deduction}</dd>
            <dt>Net wall area</dt>
            <dd>{labels.net}</dd>
          </dl>
        )}
        <div className="modal-actions">
          <button type="button" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={!canApply}>
            Apply wall dimensions
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
