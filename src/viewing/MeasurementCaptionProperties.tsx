import type { PageViewport } from "pdfjs-dist";
import type { Markup } from "../model";
import NumberField from "../inputs/NumberField";
import {
  captionPlacement,
  captionViewportGeometry,
  captureCaptionPlacement,
  hasSegmentCaptions,
  visibleCaptionTargets,
  withCaptionPlacement,
  type CaptionTarget,
} from "./measurement-captions";

export default function MeasurementCaptionProperties({
  markup,
  view,
  selection,
  onSelect,
  onEdit,
}: {
  markup: Markup;
  view?: PageViewport;
  selection: CaptionTarget;
  onSelect: (target: CaptionTarget) => void;
  onEdit: (update: Partial<Markup>) => void;
}) {
  const targets = visibleCaptionTargets(markup);
  const target = targets.includes(selection) ? selection : "total";
  const geometry =
    view && targets.length
      ? captionViewportGeometry(markup, target, view)
      : undefined;
  const angle = geometry ? Number(geometry.rotation.toFixed(2)) : 0;
  return (
    <fieldset className="measurement-captions">
      <legend>Measurement captions</legend>
      <label className="checkbox-label">
        <input
          type="checkbox"
          checked={markup.showCaption !== false}
          onChange={(e) => onEdit({ showCaption: e.target.checked })}
        />
        Show caption
      </label>
      <label className="checkbox-label">
        <input
          type="checkbox"
          checked={markup.showLabel ?? false}
          onChange={(e) => onEdit({ showLabel: e.target.checked })}
        />
        Include label
      </label>
      {hasSegmentCaptions(markup.kind) && (
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={markup.showSegments ?? false}
            onChange={(e) => onEdit({ showSegments: e.target.checked })}
          />
          Show segment lengths
        </label>
      )}
      {view && geometry && (
        <>
          {targets.length > 1 && (
            <label>
              Caption to edit
              <select
                value={target}
                onChange={(event) =>
                  onSelect(
                    event.target.value === "total"
                      ? "total"
                      : Number(event.target.value),
                  )
                }
              >
                <option value="total">Total</option>
                {targets.map((item) =>
                  item === "total" ? null : (
                    <option key={item} value={item}>
                      Segment {item + 1}
                    </option>
                  ),
                )}
              </select>
            </label>
          )}
          <label>
            Caption rotation (° clockwise)
            <NumberField
              key={`${markup.id}:${target}`}
              value={angle}
              step="any"
              min={-180}
              max={180}
              commitOnBlur
              onValue={(value) => {
                if (value === angle) return;
                onEdit({
                  captionPlacements: withCaptionPlacement(
                    markup,
                    target,
                    captureCaptionPlacement(markup, target, view, value),
                  ),
                });
              }}
            />
          </label>
          <button
            disabled={!captionPlacement(markup, target)}
            onClick={() =>
              onEdit({
                captionPlacements: withCaptionPlacement(markup, target),
              })
            }
          >
            Reset caption placement
          </button>
        </>
      )}
    </fieldset>
  );
}
