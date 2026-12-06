import { Download, X } from "lucide-react";
import {
  formatCurveBound,
  quantitySummary,
  type Project,
  type Markup,
} from "./model";
export default function QuantitySummary({
  project,
  markups,
  onClose,
  onExport,
}: {
  project: Project;
  markups: Markup[];
  onClose: () => void;
  onExport: () => void;
}) {
  const summary = quantitySummary(project, markups);
  const exclusions = [
    ...new Set(summary.excluded.map(({ issue }) => issue.reason)),
  ];
  const hasNonCalibrationExclusion = summary.excluded.some(
    ({ issue }) => issue.kind !== "calibration",
  );
  return (
    <div className="modal-backdrop">
      <section
        className="modal quantity-modal"
        role="dialog"
        aria-label="Quantity summary"
      >
        <div className="modal-heading">
          <h2>Quantity summary</h2>
          <button aria-label="Close quantity summary" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <p>
          Totals use the current register filter, including hidden layers.
          Different units and measurement types stay separate. Angles are not
          totaled.
        </p>
        {exclusions.length > 0 && (
          <div className="coverage-warning">
            <p>
              {summary.excluded.length} measurement(s) excluded from totals. The
              CSV identifies each excluded markup.
            </p>
            <ul>
              {exclusions.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          </div>
        )}
        <div className="quantity-table">
          <table>
            <thead>
              <tr>
                <th>TYPE</th>
                <th>LAYER</th>
                <th>TOTAL</th>
                <th>MARKUPS</th>
              </tr>
            </thead>
            <tbody>
              {summary.totals.map((row) => (
                <tr key={JSON.stringify([row.kind, row.layer, row.unit])}>
                  <td>{row.kind === "wall-area" ? "Wall area" : row.kind}</td>
                  <td>{row.layer}</td>
                  <td>
                    {row.curveBounds !== undefined && "≈"}
                    {row.value.toLocaleString("en-US", {
                      maximumFractionDigits: 2,
                    })}{" "}
                    {row.unit}
                    {row.curveBounds !== undefined && (
                      <small className="quantity-curve-bound">
                        {row.kind === "polyline"
                          ? "Curve length tolerance"
                          : "Curve overestimate at most"}{" "}
                        <span className="curve-bound-value">
                          {row.kind === "polyline" && "±"}
                          {formatCurveBound(
                            row.kind === "polyline"
                              ? row.curveBounds.above
                              : row.curveBounds.below,
                            row.unit,
                          )}
                        </span>
                      </small>
                    )}
                  </td>
                  <td>{row.markupIds.length}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!summary.totals.length && (
            <p>
              {hasNonCalibrationExclusion
                ? "No reportable quantities in this view."
                : "No calibrated quantities in this view."}
            </p>
          )}
        </div>
        {summary.totals.some((row) => row.curveBounds !== undefined) && (
          <p>
            Curve estimates and bounds are before numeric and display rounding.
          </p>
        )}
        <button className="primary" onClick={onExport}>
          <Download size={15} />
          Export quantity CSV
        </button>
      </section>
    </div>
  );
}
