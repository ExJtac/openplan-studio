import { useEffect, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import {
  printResolutions,
  type PrintResolution,
} from "../../electron/print-contract.mjs";
import { orderedPages, sourcePageDescription, type Project } from "../model";
import { permittedPrintDpi, type PrintOptions } from "./print";
import "./printing.css";

export default function PrintSheetsDialog({
  doc,
  project,
  currentPage,
  onClose,
  onPrint,
}: {
  doc: PDFDocumentProxy;
  project: Project;
  currentPage: number;
  onClose: () => void;
  onPrint: (options: PrintOptions) => void;
}) {
  const [range, setRange] = useState<PrintOptions["range"]>("current");
  const [selected, setSelected] = useState<number[]>([currentPage]);
  const [dpi, setDpi] = useState<PrintResolution>(150);
  const [limit, setLimit] = useState<number>();
  const [error, setError] = useState("");
  const [labels, setLabels] = useState<string[] | null>(null);
  const included = orderedPages(project, doc.numPages);
  const current = included.indexOf(currentPage);
  const count =
    range === "all"
      ? included.length
      : range === "selected"
        ? selected.length
        : 1;
  const enabled = limit !== undefined && dpi <= limit && count > 0;
  useEffect(() => {
    let active = true;
    void permittedPrintDpi(doc).then(
      (value) => {
        if (active) setLimit(value);
      },
      (reason) => {
        if (active)
          setError(reason instanceof Error ? reason.message : String(reason));
      },
    );
    void doc.getPageLabels().then(
      (value) => {
        if (active) setLabels(value);
      },
      () => {},
    );
    return () => {
      active = false;
    };
  }, [doc]);

  return (
    <div className="modal-backdrop">
      <form
        className="modal print-sheets-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Print sheets"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.stopPropagation();
            onClose();
          }
        }}
        onSubmit={(event) => {
          event.preventDefault();
          if (enabled) onPrint({ range, selected, dpi });
        }}
      >
        <h2>Print sheets</h2>
        <fieldset className="print-sheet-range">
          <legend>Sheets</legend>
          <label>
            <input
              autoFocus
              type="radio"
              name="print-range"
              checked={range === "current"}
              onChange={() => setRange("current")}
            />{" "}
            Current sheet ({labels?.[currentPage] || current + 1})
          </label>
          <label>
            <input
              type="radio"
              name="print-range"
              checked={range === "selected"}
              onChange={() => setRange("selected")}
            />{" "}
            Selected sheets
          </label>
          {range === "selected" && (
            <ul className="print-selected-sheets" aria-label="Included sheets">
              {included.map((page, index) => (
                <li key={page}>
                  <label title={sourcePageDescription(project, page)}>
                    <input
                      type="checkbox"
                      checked={selected.includes(page)}
                      onChange={(event) => {
                        const checked = event.target.checked;
                        setSelected((previous) =>
                          checked
                            ? [...previous, page]
                            : previous.filter((value) => value !== page),
                        );
                      }}
                    />{" "}
                    Sheet {index + 1}
                    {labels?.[page] ? ` · ${labels[page]}` : ""}
                  </label>
                </li>
              ))}
            </ul>
          )}
          <label>
            <input
              type="radio"
              name="print-range"
              checked={range === "all"}
              onChange={() => setRange("all")}
            />{" "}
            All included sheets ({included.length})
          </label>
        </fieldset>
        <label className="print-resolution">
          Raster resolution
          <select
            value={dpi}
            onChange={(event) =>
              setDpi(Number(event.target.value) as PrintResolution)
            }
          >
            {printResolutions
              .filter((value) => limit === undefined || value <= limit)
              .map((value) => (
                <option key={value} value={value}>
                  {value} dpi
                </option>
              ))}
          </select>
        </label>
        <p>
          Visible markups are included. For scale drawings, choose matching
          paper and 100% scale in the printer dialog. Mixed sizes depend on the
          printer and driver.
        </p>
        {error && <p role="alert">{error}</p>}
        <div className="modal-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" disabled={!enabled}>
            Open print dialog
          </button>
        </div>
      </form>
    </div>
  );
}
