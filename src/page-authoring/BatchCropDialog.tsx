import { useEffect, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { openPDF } from "../pdf";
import { pageNumber, sourcePageDescription } from "../model";
import { PaperPreview } from "./PaperPreview";
import { transformBox } from "./paper-geometry";
import {
  reviewBatchCrop,
  type BatchCropPreparation,
  type BatchCropOptions,
  type PaperMargins,
} from "./batch-crop";

const sides = ["left", "top", "right", "bottom"] as const;
export default function BatchCropDialog({
  prepared,
  busy,
  onClose,
  onApply,
}: {
  prepared: BatchCropPreparation;
  busy: boolean;
  onClose: () => void;
  onApply: (options: BatchCropOptions) => void;
}) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null),
    [loadError, setLoadError] = useState("");
  const [active, setActive] = useState(0),
    [unit, setUnit] = useState<"in" | "mm">("in");
  const [mode, setMode] = useState<BatchCropOptions["mode"]>("margins");
  const [margins, setMargins] = useState<PaperMargins>(
    prepared.sheets[0].margins,
  );
  const [draft, setDraft] = useState<
    Partial<Record<(typeof sides)[number], string>>
  >({});
  const [linked, setLinked] = useState(false);
  useEffect(() => {
    let cancelled = false,
      opened: PDFDocumentProxy | undefined;
    void openPDF(prepared.preview)
      .then(async (result) => {
        opened = result;
        if (cancelled) await result.loadingTask.destroy();
        else setDoc(result);
      })
      .catch((e) => {
        if (!cancelled)
          setLoadError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      cancelled = true;
      if (opened) void opened.loadingTask.destroy();
    };
  }, [prepared]);
  const factor = unit === "in" ? 72 : 72 / 25.4;
  const invalid =
    mode === "margins" &&
    sides.some((side) => {
      const value = draft[side];
      return (
        value !== undefined &&
        (!value.trim() || !Number.isFinite(Number(value)) || Number(value) < 0)
      );
    });
  const options: BatchCropOptions =
    mode === "margins" ? { mode, margins } : { mode };
  const reviewed = reviewBatchCrop(prepared, options),
    sheet = reviewed[active];
  const errors = reviewed.filter((s) => s.error).length;
  const size = (width: number, height: number) =>
    `${(width / factor).toFixed(3)} × ${(height / factor).toFixed(3)} ${unit}`;
  const shown = sheet.crop
    ? transformBox(sheet.crop, sheet.frame.transform)
    : null;
  return (
    <div className="modal-backdrop">
      <section
        className="modal batch-crop-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Crop selected sheets"
      >
        <div className="modal-heading">
          <h2>Crop {prepared.sheets.length} selected sheets</h2>
          <button
            disabled={busy}
            onClick={onClose}
            aria-label="Close batch crop"
          >
            ×
          </button>
        </div>
        <p>
          Margins are measured from each full sheet’s displayed edges,
          accounting for rotation and physical paper size. Cropping retains
          original content, markups, scales and quantities.
        </p>
        <div className="batch-crop-settings">
          <label>
            Crop operation
            <select
              aria-label="Crop operation"
              value={mode}
              disabled={busy}
              onChange={(e) =>
                setMode(e.target.value as BatchCropOptions["mode"])
              }
            >
              <option value="margins">Apply shared physical margins</option>
              <option value="source">Restore each source crop</option>
              <option value="media">Show each full sheet</option>
            </select>
          </label>
          <label>
            Units
            <select
              aria-label="Batch crop units"
              value={unit}
              disabled={busy || invalid}
              onChange={(e) => {
                setUnit(e.target.value as "in" | "mm");
                setDraft({});
              }}
            >
              <option value="in">Inches</option>
              <option value="mm">Millimetres</option>
            </select>
          </label>
        </div>
        {mode === "margins" && (
          <fieldset disabled={busy} className="batch-crop-margins">
            <legend>Margins from full paper edges</legend>
            {sides.map((side) => (
              <label key={side}>
                {side[0].toUpperCase() + side.slice(1)}
                <input
                  aria-label={`Batch ${side} margin`}
                  inputMode="decimal"
                  value={
                    draft[side] ??
                    String(Number((margins[side] / factor).toFixed(6)))
                  }
                  onChange={(e) => {
                    const value = e.target.value;
                    setDraft(
                      linked
                        ? Object.fromEntries(sides.map((s) => [s, value]))
                        : { ...draft, [side]: value },
                    );
                    const n = Number(value) * factor;
                    if (value.trim() && Number.isFinite(n) && n >= 0)
                      setMargins(
                        linked
                          ? { left: n, top: n, right: n, bottom: n }
                          : { ...margins, [side]: n },
                      );
                  }}
                />
              </label>
            ))}
            <label className="batch-link">
              <input
                type="checkbox"
                checked={linked}
                onChange={(e) => {
                  setLinked(e.target.checked);
                  setDraft({});
                  if (e.target.checked) {
                    const n = Math.max(...Object.values(margins));
                    setMargins({ left: n, top: n, right: n, bottom: n });
                  }
                }}
              />
              Equal margins
            </label>
            <button
              type="button"
              onClick={() => {
                setMargins(sheet.margins);
                setDraft({});
                setLinked(false);
              }}
            >
              Use preview sheet’s current margins
            </button>
          </fieldset>
        )}
        {invalid && (
          <p role="alert">
            Enter a nonnegative finite number for every margin.
          </p>
        )}
        {errors > 0 && !invalid && (
          <p role="alert">
            {errors} selected {errors === 1 ? "sheet would" : "sheets would"}{" "}
            have no visible area. Adjust margins before applying.
          </p>
        )}
        {loadError && <p role="alert">Preview unavailable: {loadError}</p>}
        <div className="batch-crop-review">
          <div className="batch-crop-list">
            <table>
              <caption>Review all selected sheets</caption>
              <thead>
                <tr>
                  <th>Sheet</th>
                  <th>Proposed size</th>
                </tr>
              </thead>
              <tbody>
                {reviewed.map((item, index) => {
                  const box = item.crop
                    ? transformBox(item.crop, item.frame.transform)
                    : null;
                  return (
                    <tr
                      key={item.page}
                      aria-current={active === index ? "true" : undefined}
                    >
                      <td>
                        <button
                          disabled={busy}
                          onClick={() => setActive(index)}
                          aria-label={`Preview crop source page ${item.page + 1}`}
                        >
                          Sheet {pageNumber(prepared.base.project, item.page)}
                          <small>
                            {sourcePageDescription(
                              prepared.base.project,
                              item.page,
                            )}
                          </small>
                        </button>
                      </td>
                      <td>
                        {invalid
                          ? "Invalid margins"
                          : box
                            ? size(box.width, box.height)
                            : item.error}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div>
            <h3>Sheet {pageNumber(prepared.base.project, sheet.page)}</h3>
            <p>
              Full paper: {size(sheet.frame.width, sheet.frame.height)}
              <br />
              After crop:{" "}
              {invalid
                ? "Invalid margins"
                : shown
                  ? size(shown.width, shown.height)
                  : "Invalid margins"}
            </p>
            {doc ? (
              <PaperPreview
                doc={doc}
                project={prepared.base.project}
                page={sheet.page}
                crop={!invalid && sheet.crop ? sheet.crop : undefined}
              />
            ) : (
              !loadError && <p role="status">Preparing crop preview…</p>
            )}
            <p>
              Shaded content is outside the proposed crop. Hidden layers stay
              hidden in this preview. Outside-crop markups remain in project
              quantities; cropping is not redaction.
            </p>
          </div>
        </div>
        <div className="modal-actions">
          <button disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button
            className="primary"
            disabled={busy || !doc || !!loadError || invalid || errors > 0}
            onClick={() => onApply(options)}
          >
            Apply to {prepared.sheets.length} sheets
          </button>
        </div>
      </section>
    </div>
  );
}
