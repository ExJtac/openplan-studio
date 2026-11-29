import type { CombinedDocument } from "./pdf-combine";
export default function InsertReview({
  result,
  busy,
  afterSheet,
  onCancel,
  onConfirm,
}: {
  result: CombinedDocument;
  busy: boolean;
  afterSheet: number;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="modal-backdrop">
      <section
        className="modal insert-review"
        role="dialog"
        aria-modal="true"
        aria-label="Review PDF insertion"
      >
        <div className="modal-heading">
          <h2>Insert PDF sheets</h2>
          <button
            disabled={busy}
            onClick={onCancel}
            aria-label="Cancel PDF insertion"
          >
            ×
          </button>
        </div>
        <p>
          {result.addedPages} {result.addedPages === 1 ? "sheet" : "sheets"}{" "}
          from {result.names.length} PDF{" "}
          {result.names.length === 1 ? "file" : "files"} will be inserted after
          sheet {afterSheet}. You can undo the entire insertion.
        </p>
        <ul>
          {result.names.map((name, i) => (
            <li key={i}>{name}</li>
          ))}
        </ul>
        <p>
          The original files stay intact in Source files and in the saved .ops
          project.
        </p>
        {result.warnings.length > 0 && (
          <div className="import-notes">
            <b>Review before combining</b>
            <ul>
              {result.warnings.map((warning, i) => (
                <li key={i}>{warning}</li>
              ))}
            </ul>
          </div>
        )}
        <div className="modal-actions">
          <button disabled={busy} onClick={onCancel}>
            Cancel
          </button>
          <button className="primary" disabled={busy} onClick={onConfirm}>
            Insert {result.addedPages}{" "}
            {result.addedPages === 1 ? "sheet" : "sheets"}
          </button>
        </div>
      </section>
    </div>
  );
}
