import { Ruler } from "lucide-react";
import {
  calibrationDescription,
  markupScale,
  measurementKinds,
  type Markup,
  type Project,
  type ScaleRegion,
  type Unit,
} from "./model";
export default function ScaleControls({
  project,
  page,
  disabled,
  scope,
  onScope,
  onSelection,
  highlight,
  onHighlight,
  selected,
  onReassign,
  onUnit,
  onAdd,
  onEdit,
  onCalibrate,
  onDelete,
  onRedraw,
}: {
  project: Project;
  page: number;
  disabled: boolean;
  scope: string;
  onScope: (value: string) => void;
  onSelection: (policy: "strict" | "pdf") => void;
  highlight: boolean;
  onHighlight: (value: boolean) => void;
  selected?: Markup;
  onReassign: () => void;
  onUnit: (unit: Unit) => void;
  onAdd: () => void;
  onEdit: (region?: ScaleRegion) => void;
  onCalibrate: (
    region: ScaleRegion | undefined,
    axis: "both" | "horizontal" | "vertical",
  ) => void;
  onDelete: (region: ScaleRegion) => void;
  onRedraw: (region: ScaleRegion) => void;
}) {
  const regions = project.scaleRegions.filter((r) => r.page === page),
    scale = project.scales[page];
  const selectedScale = selected
    ? markupScale(selected, project.scales[selected.page])
    : undefined;
  return (
    <div className="scale-panel">
      <div className="section-label">
        <Ruler size={15} />
        MEASUREMENT SCALES
      </div>
      <label>
        Measurement scale
        <select
          aria-label="Measurement scale source"
          value={scope}
          disabled={disabled}
          onChange={(e) => onScope(e.target.value)}
        >
          <option value="auto">Automatic by region</option>
          <option value="page">Page default</option>
          {scope.startsWith("region:") &&
            !regions.some((r) => `region:${r.id}` === scope) && (
              <option value={scope}>Selected region unavailable</option>
            )}
          {regions.map((r) => (
            <option key={r.id} value={`region:${r.id}`}>
              {r.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Automatic region rule
        <select
          aria-label="Automatic region rule"
          value={project.regionSelection[page] ?? "strict"}
          disabled={disabled}
          onChange={(e) => onSelection(e.target.value as "strict" | "pdf")}
        >
          <option value="strict">Require one region</option>
          <option value="pdf">PDF order and first point</option>
        </select>
      </label>
      <p>
        {project.regionSelection[page] === "pdf"
          ? "The last region containing the first measurement point supplies the scale, including measurements crossing its boundary."
          : "A measurement must stay inside one region and touch no other region. Crossings and overlaps need an explicit scale choice."}
      </p>
      {project.viewportSources[page]?.entries
        .filter((e) => e.reason)
        .map((e) => (
          <p className="coverage-warning" key={e.index}>
            {e.name}: {e.reason}
          </p>
        ))}
      {selected &&
        measurementKinds.has(selected.kind) &&
        selected.kind !== "count" && (
          <div className="measurement-calibration">
            <p>
              {calibrationDescription(selected, project.scales[selected.page])}
            </p>
            <button disabled={disabled} onClick={onReassign}>
              Recalculate selected measurement
            </button>
            <label>
              Measurement display units
              <select
                aria-label="Measurement display units"
                value={selectedScale?.unit ?? "ft"}
                disabled={disabled || !selectedScale}
                onChange={(e) => onUnit(e.target.value as Unit)}
              >
                <option value="ft">Feet</option>
                <option value="in">Inches</option>
                <option value="m">Meters</option>
                <option value="mm">Millimeters</option>
              </select>
            </label>
          </div>
        )}
      <div className="scale-value">{scale?.label ?? "Not calibrated"}</div>
      <p>
        {scale
          ? `Page default in ${scale.unit}. Verify against a known dimension.`
          : "Set a page scale or a region scale before measuring distances or areas."}
      </p>
      <button disabled={disabled} onClick={() => onEdit()}>
        Set drawing scale
      </button>
      <button
        disabled={disabled}
        onClick={() => onCalibrate(undefined, "both")}
      >
        Calibrate two points
      </button>
      <div className="scale-axis-actions">
        <button
          disabled={disabled || !scale}
          onClick={() => onCalibrate(undefined, "horizontal")}
        >
          Calibrate horizontal
        </button>
        <button
          disabled={disabled || !scale}
          onClick={() => onCalibrate(undefined, "vertical")}
        >
          Calibrate vertical
        </button>
      </div>
      <div className="section-label">SCALE REGIONS</div>
      <button disabled={disabled} onClick={onAdd}>
        Add scale region
      </button>
      <label className="checkbox-label">
        <input
          type="checkbox"
          checked={highlight}
          onChange={(e) => onHighlight(e.target.checked)}
        />
        Show scale regions
      </label>
      {regions.map((r) => (
        <div
          className="scale-region-row"
          key={r.id}
          data-testid={`scale-region-${r.id}`}
        >
          <b>{r.name}</b>
          <p>
            {r.scale.label} · {r.scale.unit}
          </p>
          <div className="scale-axis-actions">
            <button
              aria-label={`Edit scale region ${r.name}`}
              disabled={disabled}
              onClick={() => onEdit(r)}
            >
              Edit scale
            </button>
            <button
              aria-label={`Delete scale region ${r.name}`}
              disabled={disabled}
              onClick={() => onDelete(r)}
            >
              Delete
            </button>
          </div>
          <button
            aria-label={`Redraw boundary of ${r.name}`}
            disabled={disabled}
            onClick={() => onRedraw(r)}
          >
            Redraw boundary
          </button>
          <button
            aria-label={`Calibrate scale region ${r.name}`}
            disabled={disabled}
            onClick={() => onCalibrate(r, "both")}
          >
            Calibrate region
          </button>
          <div className="scale-axis-actions">
            <button
              aria-label={`Calibrate horizontal scale in ${r.name}`}
              disabled={disabled}
              onClick={() => onCalibrate(r, "horizontal")}
            >
              Horizontal
            </button>
            <button
              aria-label={`Calibrate vertical scale in ${r.name}`}
              disabled={disabled}
              onClick={() => onCalibrate(r, "vertical")}
            >
              Vertical
            </button>
          </div>
        </div>
      ))}
      <p>
        New measurements capture a fixed calibration. Moving them or editing a
        scale keeps existing quantities until you recalculate.
      </p>
    </div>
  );
}
