import type { ViewBounds } from "../appearance";
import {
  snapshotResolutions,
  snapshotRasterSize,
  type SnapshotOptions,
  type SnapshotResolution,
} from "./capture";

export default function SnapshotProperties({
  options,
  area,
  preparing,
  placing,
  busy,
  onOptions,
  onCopy,
  onPlace,
  onCancel,
}: {
  options: SnapshotOptions;
  area?: ViewBounds;
  preparing: boolean;
  placing: boolean;
  busy: boolean;
  onOptions: (options: SnapshotOptions) => void;
  onCopy: () => void;
  onPlace: () => void;
  onCancel: () => void;
}) {
  let size: ReturnType<typeof snapshotRasterSize> | undefined;
  let limit: string | undefined;
  if (area) {
    try {
      size = snapshotRasterSize(area, options.dpi);
    } catch (error) {
      limit = error instanceof Error ? error.message : String(error);
    }
  }
  return (
    <section
      className="properties snapshot-properties"
      aria-label="Snapshot properties"
    >
      <output aria-label="Snapshot placement" className="staged-placement">
        {placing
          ? "Click to center the snapshot on the sheet"
          : preparing
            ? "Capturing snapshot…"
            : area
              ? "Region selected. Drag again to replace it."
              : "Drag a rectangle on the sheet"}
      </output>
      <fieldset disabled={busy || placing}>
        <label>
          Resolution
          <select
            aria-label="Snapshot resolution"
            value={options.dpi}
            onChange={(event) =>
              onOptions({
                ...options,
                dpi: Number(event.target.value) as SnapshotResolution,
              })
            }
          >
            {snapshotResolutions.map((dpi) => (
              <option key={dpi} value={dpi}>
                {dpi} DPI
              </option>
            ))}
          </select>
        </label>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={options.includeMarkups}
            onChange={(event) =>
              onOptions({ ...options, includeMarkups: event.target.checked })
            }
          />
          Include visible OpenPlan markups
        </label>
        {area && size && (
          <output aria-label="Snapshot size">
            {area.width.toFixed(2)} × {area.height.toFixed(2)} pt
            <br />
            {size.width} × {size.height} px
          </output>
        )}
        {limit && <p role="alert">{limit}</p>}
        <div className="snapshot-actions">
          <button disabled={!size} onClick={onCopy}>
            Copy snapshot
          </button>
          <button disabled={!size} onClick={onPlace}>
            Place snapshot
          </button>
        </div>
      </fieldset>
      {!preparing && <button onClick={onCancel}>Cancel snapshot</button>}
      <p className="hint">
        Text and lines become one image at the selected paper size. Measurements
        stay in the source. Paste the image in OpenPlan Studio.
      </p>
    </section>
  );
}
