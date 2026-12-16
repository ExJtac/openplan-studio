import { useState } from "react";
import type { Project } from "./model";
import { orderedPages, sourcePageDescription } from "./model";
export default function SheetOrganizer({
  project,
  pageCount,
  busy,
  onChange,
  onExtract,
  onCopy,
  onDuplicate,
  onReplace,
  onCrop,
  onClose,
}: {
  project: Project;
  pageCount: number;
  busy: boolean;
  onChange: (order: number[]) => void;
  onExtract: (pages: number[]) => void;
  onCopy: (pages: number[]) => void;
  onDuplicate: (pages: number[]) => void;
  onReplace: (pages: number[]) => void;
  onCrop: (pages: number[]) => void;
  onClose: () => void;
}) {
  const order = orderedPages(project, pageCount);
  const [chosen, setChosen] = useState<number[]>([]);
  const selected = order.filter((i) => chosen.includes(i));
  const excluded = Array.from({ length: pageCount }, (_, i) => i).filter(
    (i) => !order.includes(i),
  );
  const move = (index: number, offset: number) => {
    const next = [...order];
    [next[index], next[index + offset]] = [next[index + offset], next[index]];
    onChange(next);
  };
  return (
    <div className="modal-backdrop">
      <section
        className="modal sheet-organizer"
        role="dialog"
        aria-modal="true"
        aria-label="Organize sheets"
      >
        <div className="modal-heading">
          <h2>Organize sheets</h2>
          <button
            onClick={onClose}
            disabled={busy}
            aria-label="Close sheet organizer"
          >
            ×
          </button>
        </div>
        <p>
          Reorder sheets or exclude them from the working document. Their
          original pages, markups and scales stay in the project and can be
          restored.
        </p>
        <div className="sheet-selection-actions">
          <button disabled={busy} onClick={() => setChosen(order)}>
            Select all sheets
          </button>
          <button
            disabled={busy}
            onClick={() => setChosen(order.filter((_, i) => i % 2 === 0))}
          >
            Select odd sheets
          </button>
          <button
            disabled={busy}
            onClick={() => setChosen(order.filter((_, i) => i % 2 === 1))}
          >
            Select even sheets
          </button>
          <button disabled={busy} onClick={() => setChosen([])}>
            Clear sheet selection
          </button>
        </div>
        <div className="sheet-order-list">
          {order.map((source, index) => (
            <div
              className="sheet-order-row"
              key={source}
              data-testid={`organizer-source-${source + 1}`}
            >
              <label>
                <input
                  type="checkbox"
                  aria-label={`Select source page ${source + 1}`}
                  checked={chosen.includes(source)}
                  disabled={busy}
                  onChange={(e) =>
                    setChosen(
                      e.target.checked
                        ? [...chosen, source]
                        : chosen.filter((i) => i !== source),
                    )
                  }
                />
                <span>
                  Sheet {index + 1}
                  <small>
                    {sourcePageDescription(project, source)} ·{" "}
                    {project.markups.filter((m) => m.page === source).length}{" "}
                    markups
                  </small>
                </span>
              </label>
              <button
                aria-label={`Move source page ${source + 1} up`}
                disabled={busy || index === 0}
                onClick={() => move(index, -1)}
              >
                ↑
              </button>
              <button
                aria-label={`Move source page ${source + 1} down`}
                disabled={busy || index === order.length - 1}
                onClick={() => move(index, 1)}
              >
                ↓
              </button>
              <button
                aria-label={`Exclude source page ${source + 1}`}
                disabled={busy || order.length === 1}
                onClick={() => onChange(order.filter((i) => i !== source))}
              >
                Exclude
              </button>
            </div>
          ))}
        </div>
        {excluded.length > 0 && (
          <details>
            <summary>{excluded.length} excluded sheets</summary>
            {excluded.map((source) => (
              <div className="sheet-order-row" key={source}>
                <span>
                  {sourcePageDescription(project, source)}
                  {project.sheetRevisions.some(
                    (r) => r.previous === source,
                  ) && <small>Superseded sheet · retained for review</small>}
                </span>
                <button
                  disabled={busy}
                  onClick={() => onChange([...order, source])}
                >
                  Restore source page {source + 1}
                </button>
              </div>
            ))}
          </details>
        )}
        <p>
          Extract selected sheets in this order using the PDF export mode in the
          toolbar. Extraction creates a separate PDF; it does not change the
          project.
        </p>
        <p>
          Excluded sheets are omitted from PDF page navigation. Document-level
          data can remain in exports; exclusion and extraction are not
          redaction.
        </p>
        <div className="modal-actions">
          <button
            disabled={busy || selected.length === 0}
            onClick={() => onCrop(selected)}
          >
            Crop {selected.length} selected{" "}
            {selected.length === 1 ? "sheet" : "sheets"}
          </button>
          <button
            disabled={busy || selected.length === 0}
            onClick={() => onReplace(selected)}
          >
            Replace {selected.length} selected{" "}
            {selected.length === 1 ? "sheet" : "sheets"}
          </button>
          <button
            disabled={busy || !selected.length}
            onClick={() => onCopy(selected)}
          >
            Copy {selected.length} selected{" "}
            {selected.length === 1 ? "page" : "pages"}
          </button>
          <button
            disabled={busy || selected.length === 0}
            onClick={() => onDuplicate(selected)}
          >
            Duplicate {selected.length} selected{" "}
            {selected.length === 1 ? "sheet" : "sheets"}
          </button>
          <button
            className="primary"
            disabled={busy || selected.length === 0}
            onClick={() => onExtract(selected)}
          >
            Extract {selected.length} selected{" "}
            {selected.length === 1 ? "sheet" : "sheets"}
          </button>
          <button disabled={busy} onClick={onClose}>
            Done
          </button>
        </div>
      </section>
    </div>
  );
}
