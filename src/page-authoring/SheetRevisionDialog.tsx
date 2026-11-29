import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, PageViewport, RenderTask } from "pdfjs-dist";
import { openPDF } from "../pdf";
import { prepareRenderingSource } from "../rendering-source";
import { MarkupShape } from "../MarkupShape";
import { pageNumber, sourcePageDescription, type Project } from "../model";
import {
  applySheetRevisions,
  matchRevisionPages,
  type RevisionOptions,
  type RevisionPreparation,
} from "./sheet-revisions";
type Result = Awaited<ReturnType<typeof applySheetRevisions>>;
function ReviewFacts({ project, page }: { project: Project; page: number }) {
  const markups = project.markups.filter((m) => m.page === page),
    hidden = markups.filter((m) =>
      project.hiddenLayers.includes(m.layer),
    ).length;
  const regions = project.scaleRegions.filter((r) => r.page === page).length;
  return (
    <p className="revision-page-facts">
      {markups.length} editable {markups.length === 1 ? "markup" : "markups"}
      {hidden ? ` · ${hidden} hidden` : ""} · Page scale:{" "}
      {project.scales[page]?.label || "not set"}
      {regions ? ` · ${regions} scale regions` : ""}
    </p>
  );
}
function Preview({
  doc,
  project,
  page,
}: {
  doc: PDFDocumentProxy;
  project: Project;
  page: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState<{
      doc: PDFDocumentProxy;
      page: number;
      view: PageViewport;
      factor: number;
    } | null>(null),
    [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false,
      task: RenderTask | undefined;
    setError("");
    void (async () => {
      const sheet = await doc.getPage(page + 1);
      if (cancelled) return;
      const rotation = (sheet.rotate + (project.rotations[page] ?? 0)) % 360;
      const view = sheet.getViewport({ scale: 1, rotation });
      const factor = Math.min(370 / view.width, 270 / view.height);
      const viewport = sheet.getViewport({ scale: factor, rotation }),
        c = canvas.current!;
      c.width = Math.ceil(viewport.width);
      c.height = Math.ceil(viewport.height);
      task = sheet.render({ canvas: c, viewport });
      await task.promise;
      if (!cancelled) setReady({ doc, page, view, factor });
    })().catch((e) => {
      if (!cancelled) setError(e instanceof Error ? e.message : String(e));
    });
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, project, page]);
  const active = ready?.doc === doc && ready.page === page ? ready : null;
  return (
    <div
      className="revision-preview"
      data-preview-page={active ? page + 1 : undefined}
    >
      {error && <p role="alert">Preview unavailable: {error}</p>}
      <div
        className="revision-paper"
        style={{
          visibility: active ? "visible" : "hidden",
          width: active ? active.view.width * active.factor : 0,
          height: active ? active.view.height * active.factor : 0,
        }}
      >
        <canvas ref={canvas} />
        {active && (
          <svg
            viewBox={`0 0 ${active.view.width} ${active.view.height}`}
            aria-label={`Revision markup preview for page ${page + 1}`}
          >
            {project.markups
              .filter(
                (m) =>
                  m.page === page && !project.hiddenLayers.includes(m.layer),
              )
              .map((markup) => (
                <MarkupShape
                  key={markup.id}
                  markup={markup}
                  scale={project.scales[page]}
                  projectPoint={(p) => {
                    const [x, y] = active.view.convertToViewportPoint(p.x, p.y);
                    return { x, y };
                  }}
                />
              ))}
          </svg>
        )}
      </div>
      {!active && !error && <p role="status">Rendering sheet…</p>}
    </div>
  );
}
export default function SheetRevisionDialog({
  prepared,
  busy,
  onClose,
  onApply,
}: {
  prepared: RevisionPreparation;
  busy: boolean;
  onClose: () => void;
  onApply: (result: Result) => void;
}) {
  const [loaded, setLoaded] = useState<{
    doc: PDFDocumentProxy;
    labels: (string | null)[];
  } | null>(null);
  const [options, setOptions] = useState<RevisionOptions>({
    pairs: matchRevisionPages(prepared.current, prepared.incoming, [], "order"),
    copyMarkups: true,
    scales: "revised",
    alignment: "paper",
  });
  const [review, setReview] = useState<Result | null>(null),
    [active, setActive] = useState(0),
    [working, setWorking] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false,
      doc: PDFDocumentProxy | undefined;
    void (async () => {
      const { snapshot } = prepared.combined;
      const rendered = await prepareRenderingSource(
        snapshot.pdf,
        snapshot.project,
      );
      if (cancelled) return;
      doc = await openPDF(rendered.bytes);
      if (cancelled) {
        await doc.loadingTask.destroy();
        return;
      }
      const labels = await doc.getPageLabels();
      if (!cancelled)
        setLoaded({
          doc,
          labels: labels ?? Array.from({ length: doc.numPages }, () => null),
        });
    })().catch((e) => {
      if (!cancelled) setError(e instanceof Error ? e.message : String(e));
    });
    return () => {
      cancelled = true;
      void doc?.loadingTask.destroy();
    };
  }, [prepared]);
  const disabled = busy || working;
  const duplicates =
    new Set(options.pairs.map((p) => p.revised)).size !== options.pairs.length;
  const label = (page: number) =>
    `${sourcePageDescription(prepared.combined.snapshot.project, page)}${loaded?.labels[page] ? ` · ${loaded.labels[page]}` : ""}`;
  const prepare = async () => {
    setWorking(true);
    setError("");
    try {
      setReview(await applySheetRevisions(prepared, options));
      setActive(0);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setWorking(false);
    }
  };
  const pair = review?.pairs[active];
  return (
    <div className="modal-backdrop">
      <section
        className="modal revision-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Replace sheets"
      >
        <div className="modal-heading">
          <h2>
            {review ? "Review sheet replacements" : "Match revised sheets"}
          </h2>
          <button
            disabled={disabled}
            onClick={onClose}
            aria-label="Cancel sheet replacement"
          >
            ×
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        {!loaded && !error && <p role="status">Loading revision previews…</p>}
        {!review ? (
          <>
            <p>
              Pair each selected sheet with its revision. Unpaired current
              sheets stay included. Unused revised sheets are retained in the
              project’s excluded sheets.
            </p>
            <div className="revision-match-actions">
              <button
                disabled={disabled}
                onClick={() =>
                  setOptions({
                    ...options,
                    pairs: matchRevisionPages(
                      prepared.current,
                      prepared.incoming,
                      [],
                      "order",
                    ),
                  })
                }
              >
                Match by order
              </button>
              <button
                disabled={disabled || !loaded}
                onClick={() =>
                  setOptions({
                    ...options,
                    pairs: matchRevisionPages(
                      prepared.current,
                      prepared.incoming,
                      loaded!.labels,
                      "labels",
                    ),
                  })
                }
              >
                Match unique page labels
              </button>
            </div>
            <div className="revision-pairs">
              {prepared.current.map((previous) => (
                <label key={previous}>
                  <span>
                    Sheet {pageNumber(prepared.base.project, previous)} ·{" "}
                    {label(previous)}
                  </span>
                  <select
                    aria-label={`Revision for source page ${previous + 1}`}
                    disabled={disabled}
                    value={
                      options.pairs.find((p) => p.previous === previous)
                        ?.revised ?? ""
                    }
                    onChange={(e) =>
                      setOptions({
                        ...options,
                        pairs: [
                          ...options.pairs.filter(
                            (p) => p.previous !== previous,
                          ),
                          ...(e.target.value === ""
                            ? []
                            : [{ previous, revised: Number(e.target.value) }]),
                        ],
                      })
                    }
                  >
                    <option value="">Keep current sheet</option>
                    {prepared.incoming.map((revised) => (
                      <option key={revised} value={revised}>
                        {label(revised)}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            {duplicates && (
              <p role="alert">
                A revised sheet can replace only one current sheet. Choose
                distinct revisions.
              </p>
            )}
            <label className="revision-option">
              <input
                type="checkbox"
                checked={options.copyMarkups}
                disabled={disabled}
                onChange={(e) =>
                  setOptions({ ...options, copyMarkups: e.target.checked })
                }
              />{" "}
              Copy editable markups to revisions
            </label>
            <div className="revision-settings">
              <label>
                Markup placement
                <select
                  aria-label="Revision markup placement"
                  disabled={disabled}
                  value={options.alignment}
                  onChange={(e) =>
                    setOptions({
                      ...options,
                      alignment: e.target.value as RevisionOptions["alignment"],
                    })
                  }
                >
                  <option value="paper">Same position on visible paper</option>
                  <option value="coordinates">Same PDF coordinates</option>
                </select>
              </label>
              <label>
                Scales for new measurements
                <select
                  aria-label="Revision drawing scales"
                  disabled={disabled}
                  value={options.scales}
                  onChange={(e) =>
                    setOptions({
                      ...options,
                      scales: e.target.value as RevisionOptions["scales"],
                    })
                  }
                >
                  <option value="revised">Use revised sheet scales</option>
                  <option value="previous">
                    Transfer previous scales and regions
                  </option>
                </select>
              </label>
            </div>
            <p>
              Copied measurements keep their fixed quantities. Paper placement
              accounts for crop, rotation and physical PDF units; it never
              stretches markups to fit. Convert native annotations before
              replacement when you need editable copies.
            </p>
            <div className="modal-actions">
              <button disabled={disabled} onClick={onClose}>
                Cancel
              </button>
              <button
                className="primary"
                disabled={
                  disabled || !loaded || duplicates || !options.pairs.length
                }
                onClick={() => void prepare()}
              >
                {working ? "Preparing review…" : "Review replacements"}
              </button>
            </div>
          </>
        ) : (
          <>
            <p>
              {review.pairs.length}{" "}
              {review.pairs.length === 1 ? "sheet will" : "sheets will"} be
              replaced. Superseded sheets and their markups remain recoverable
              in Organize sheets. Original files remain unchanged. Undo restores
              the complete operation.
            </p>
            {review.unused.length > 0 && (
              <p>
                {review.unused.length} unused revised{" "}
                {review.unused.length === 1 ? "sheet is" : "sheets are"}{" "}
                retained as excluded sheets.
              </p>
            )}
            <label>
              Preview pair
              <select
                aria-label="Replacement preview pair"
                value={active}
                disabled={disabled}
                onChange={(e) => setActive(Number(e.target.value))}
              >
                {review.pairs.map((p, i) => (
                  <option key={p.previous} value={i}>
                    Sheet {pageNumber(prepared.base.project, p.previous)} →{" "}
                    {label(p.revised)}
                  </option>
                ))}
              </select>
            </label>
            {pair && loaded && (
              <div className="revision-preview-pair">
                <div>
                  <h3>Previous sheet</h3>
                  <ReviewFacts
                    project={prepared.base.project}
                    page={pair.previous}
                  />
                  <Preview
                    doc={loaded.doc}
                    project={prepared.base.project}
                    page={pair.previous}
                  />
                </div>
                <div>
                  <h3>Revised sheet</h3>
                  <ReviewFacts
                    project={review.snapshot.project}
                    page={pair.revised}
                  />
                  <Preview
                    doc={loaded.doc}
                    project={review.snapshot.project}
                    page={pair.revised}
                  />
                </div>
              </div>
            )}
            <div className="import-notes">
              <ul>
                {review.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </div>
            <div className="modal-actions">
              <button disabled={disabled} onClick={() => setReview(null)}>
                Back to pairing
              </button>
              <button disabled={disabled} onClick={onClose}>
                Cancel
              </button>
              <button
                className="primary"
                disabled={disabled}
                onClick={() => onApply(review)}
              >
                Replace {review.pairs.length}{" "}
                {review.pairs.length === 1 ? "sheet" : "sheets"}
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
