import { Download, X } from "lucide-react";
import { quantitySummary, type Project, type Markup } from "./model";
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
        {summary.unscaled.length > 0 && (
          <p className="coverage-warning">
            {summary.unscaled.length} measurement(s) excluded: calibration is
            missing or unresolved. The CSV identifies each excluded markup and
            its reason.
          </p>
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
                  <td>{row.kind}</td>
                  <td>{row.layer}</td>
                  <td>
                    {row.value.toLocaleString("en-US", {
                      maximumFractionDigits: 2,
                    })}{" "}
                    {row.unit}
                  </td>
                  <td>{row.markupIds.length}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!summary.totals.length && (
            <p>No calibrated quantities in this view.</p>
          )}
        </div>
        <button className="primary" onClick={onExport}>
          <Download size={15} />
          Export quantity CSV
        </button>
      </section>
    </div>
  );
}
