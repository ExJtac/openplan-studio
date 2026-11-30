import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { pageNumber, type Project } from "../model";
import type { PageLink } from "./targets";
import type { NavigationEdit } from "./authoring";
import { externalURL } from "../../electron/external-url.mjs";
import { previewAutomaticLinks, type LinkPreview } from "./automatic-links";

export default function AutomaticLinks({
  doc,
  project,
  pages,
  page,
  links,
  busy,
  onApply,
  onClose,
}: {
  doc: PDFDocumentProxy;
  project: Project;
  pages: number[];
  page: number;
  links: (page: number) => { links: PageLink[] };
  busy: boolean;
  onApply: (edit: NavigationEdit) => Promise<void>;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [targetPage, setTargetPage] = useState(page);
  const [mode, setMode] = useState("page"),
    [url, setUrl] = useState("https://");
  const [scope, setScope] = useState("all");
  const [matchCase, setMatchCase] = useState(false),
    [wholeWords, setWholeWords] = useState(true);
  const [preview, setPreview] = useState<LinkPreview | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [error, setError] = useState(""),
    [scanning, setScanning] = useState(false),
    [completed, setCompleted] = useState(0);
  const owner = useRef<AbortController | null>(null);
  useEffect(() => () => owner.current?.abort(), []);
  const scan = async () => {
    const controller = new AbortController();
    owner.current?.abort();
    owner.current = controller;
    setScanning(true);
    setError("");
    setPreview(null);
    setCompleted(0);
    try {
      const result = await previewAutomaticLinks({
        doc,
        pages: scope === "all" ? pages : [page],
        query,
        options: { matchCase, wholeWords },
        target:
          mode === "uri"
            ? { kind: "uri", url: externalURL(url) }
            : { kind: "page", page: targetPage, view: { kind: "Fit" } },
        links,
        crops: project.crops,
        signal: controller.signal,
        progress: setCompleted,
      });
      if (controller.signal.aborted) return;
      setPreview(result);
      setSelected(new Set(result.candidates.map((_, i) => i)));
    } catch (e) {
      if (!controller.signal.aborted)
        setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (owner.current === controller) {
        owner.current = null;
        setScanning(false);
      }
    }
  };
  return (
    <div className="modal-backdrop">
      <section
        className="modal navigation-editor automatic-links-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Automatic PDF links"
      >
        <div className="modal-heading">
          <h2>Automatic PDF links</h2>
          <button
            disabled={busy}
            onClick={() => {
              owner.current?.abort();
              onClose();
            }}
          >
            Close
          </button>
        </div>
        <p>
          Find embedded reference text on included sheets, review matches, then
          create native PDF links in one undoable edit. Scanned images need OCR
          first.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void scan();
          }}
          onChange={() => setPreview(null)}
        >
          <fieldset disabled={busy || scanning}>
            <label>
              Reference text
              <input
                aria-label="Reference text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                required
                autoFocus
              />
            </label>
            <div className="navigation-fields">
              <label>
                Search sheets
                <select
                  value={scope}
                  onChange={(e) => setScope(e.target.value)}
                >
                  <option value="all">All included sheets</option>
                  <option value="current">Current sheet</option>
                </select>
              </label>
              <label>
                Link destination
                <select value={mode} onChange={(e) => setMode(e.target.value)}>
                  <option value="page">Local sheet</option>
                  <option value="uri">External web / PDF URL</option>
                </select>
              </label>
              {mode === "page" ? (
                <label>
                  Destination sheet
                  <select
                    value={targetPage}
                    onChange={(e) => setTargetPage(Number(e.target.value))}
                  >
                    {pages.map((p) => (
                      <option key={p} value={p}>
                        Sheet {pageNumber(project, p)}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <label>
                  External URL
                  <input
                    aria-label="External URL"
                    type="url"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    required
                  />
                </label>
              )}
            </div>
            <label className="navigation-check">
              <input
                type="checkbox"
                checked={matchCase}
                onChange={(e) => setMatchCase(e.target.checked)}
              />
              Match case
            </label>
            <label className="navigation-check">
              <input
                type="checkbox"
                checked={wholeWords}
                onChange={(e) => setWholeWords(e.target.checked)}
              />
              Whole words
            </label>
            <button type="submit">Preview links</button>
          </fieldset>
        </form>
        {scanning && (
          <p role="status">
            Examined {completed} sheets…{" "}
            <button onClick={() => owner.current?.abort()}>Cancel scan</button>
          </p>
        )}
        {preview && (
          <>
            <p role="status">
              {preview.candidates.length} candidate links · {preview.examined}{" "}
              sheets examined · {preview.skipped} overlapping or outside-crop
              matches skipped.
            </p>
            {preview.failures.map((f) => (
              <p role="alert" key={f.page}>
                Sheet {pageNumber(project, f.page)}: {f.message}
              </p>
            ))}
            <div
              className="automatic-link-results"
              aria-label="Link candidates"
            >
              {preview.candidates.map((candidate, i) => (
                <label className="navigation-check" key={i}>
                  <input
                    type="checkbox"
                    aria-label={`Link candidate ${i + 1}`}
                    checked={selected.has(i)}
                    disabled={busy}
                    onChange={(e) =>
                      setSelected((prev) => {
                        const next = new Set(prev);
                        if (e.target.checked) next.add(i);
                        else next.delete(i);
                        return next;
                      })
                    }
                  />
                  Sheet {pageNumber(project, candidate.edit.page)} ·{" "}
                  {candidate.snippet}
                </label>
              ))}
            </div>
            <button
              disabled={busy || !selected.size}
              onClick={() => {
                setError("");
                void onApply({
                  kind: "links",
                  links: preview.candidates
                    .filter((_, i) => selected.has(i))
                    .map((c) => c.edit),
                }).catch((e) =>
                  setError(e instanceof Error ? e.message : String(e)),
                );
              }}
            >
              Create {selected.size} links
            </button>
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </section>
    </div>
  );
}
