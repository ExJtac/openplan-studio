import type { DuplicatedSheets } from "./duplicate-sheets";
export default function DuplicateSheetsReview({
  result,
  busy,
  onCancel,
  onConfirm,
}: {
  result: DuplicatedSheets;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const count = result.pages.length;
  return (
    <div className="modal-backdrop">
      <section
        className="modal insert-review"
        role="dialog"
        aria-modal="true"
        aria-label="Review sheet duplication"
      >
        <div className="modal-heading">
          <h2>Duplicate {count === 1 ? "sheet" : "sheets"}</h2>
          <button
            disabled={busy}
            onClick={onCancel}
            aria-label="Cancel sheet duplication"
          >
            ×
          </button>
        </div>
        <p>
          {count} {count === 1 ? "copy" : "copies"} will appear after the last
          selected sheet, in the selected sheets’ working order.
        </p>
        <p>
          Copies have independent markups, groups, crops and scales. Each copy
          retains its original file and page association. You can undo the
          entire operation.
        </p>
        {result.warnings.length > 0 && (
          <div className="import-notes">
            <b>Review before duplicating</b>
            <ul>
              {result.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          </div>
        )}
        <div className="modal-actions">
          <button disabled={busy} onClick={onCancel}>
            Cancel
          </button>
          <button className="primary" disabled={busy} onClick={onConfirm}>
            Create {count} {count === 1 ? "copy" : "copies"}
          </button>
        </div>
      </section>
    </div>
  );
}
