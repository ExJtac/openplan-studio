import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { DocumentResources } from "../documents/session";
import NumberField from "../inputs/NumberField";
import { download } from "../project";
import { OverlayCanvas } from "./OverlayCanvas";
import type { ExportLayer } from "./export";
import { tint } from "./render";
import { analyzeDifferences } from "./difference-runner";
import {
  defaultDifferenceSettings,
  differenceRegion,
  type DifferenceResult,
  type DifferenceSettings,
} from "./difference";
import {
  differenceCSV,
  differenceMarkups,
  unreviewed,
  type DifferenceReviews,
} from "./difference-review";
import { exportDifferences } from "./difference-export";

export default function DifferenceDialog({
  layers,
  onClose,
}: {
  layers: [ExportLayer, ExportLayer];
  onClose: () => void;
}) {
  const [settings, setSettings] = useState({ ...defaultDifferenceSettings });
  const [completed, setCompleted] = useState<{
    result: DifferenceResult;
    created: string;
  } | null>(null);
  const [reviews, setReviews] = useState<DifferenceReviews>({}),
    [selected, setSelected] = useState(0);
  const [zoom, setZoom] = useState(1),
    [focusIndex, setFocusIndex] = useState<number | null>(null);
  const [analyzing, setAnalyzing] = useState(false),
    [working, setWorking] = useState(false);
  const [progress, setProgress] = useState(""),
    [notice, setNotice] = useState(""),
    [error, setError] = useState("");
  const controller = useRef<AbortController | null>(null),
    busy = useRef(false),
    live = useRef(true);
  const resources = useRef(new DocumentResources<PDFDocumentProxy>());
  const result =
    completed &&
    JSON.stringify(completed.result.settings) === JSON.stringify(settings)
      ? completed.result
      : null;
  const count = result ? result.regions.length / 5 : 0;
  const painted = useMemo(
    () =>
      layers.map((l) => ({
        ...l,
        canvas: tint(l.raster, l.color),
        visible: true,
        opacity: 1,
      })),
    [layers],
  );
  const first = Math.floor(selected / 50) * 50,
    last = Math.min(count, first + 50);
  const indices = useMemo(
    () =>
      Array.from({ length: Math.max(0, last - first) }, (_, i) => first + i),
    [first, last],
  );
  const marks = useMemo(
    () =>
      result && completed
        ? differenceMarkups(result, reviews, completed.created, indices)
        : [],
    [result, reviews, completed, indices],
  );
  const focus = useMemo(
    () =>
      result && focusIndex !== null && focusIndex < count
        ? differenceRegion(result, focusIndex)
        : undefined,
    [result, focusIndex, count],
  );
  const close = useCallback(async () => {
    if (busy.current) return;
    controller.current?.abort();
    busy.current = true;
    setWorking(true);
    try {
      await resources.current.dispose();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      busy.current = false;
      if (live.current) setWorking(false);
    }
  }, [onClose]);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      controller.current?.abort();
    };
  }, []);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        void close();
      }
    };
    const before = (event: BeforeUnloadEvent) => {
      if (busy.current) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("keydown", key);
    window.addEventListener("beforeunload", before);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("beforeunload", before);
    };
  }, [close]);
  const run = async () => {
    if (controller.current || busy.current) return;
    const current = new AbortController();
    controller.current = current;
    setAnalyzing(true);
    setError("");
    setNotice("");
    setCompleted(null);
    setReviews({});
    setSelected(0);
    setFocusIndex(null);
    try {
      const sources = layers.map((l) => ({
        paper: l.raster.paper,
        width: l.raster.width,
        height: l.raster.height,
        pixels: l.raster.pixels,
        matrix: l.matrix,
        dpi: l.raster.dpi,
      })) as Parameters<typeof analyzeDifferences>[0];
      const result = await analyzeDifferences(
        sources,
        settings,
        current.signal,
        setProgress,
      );
      if (!current.signal.aborted && live.current)
        setCompleted({ result, created: new Date().toISOString() });
    } catch (e) {
      if (live.current) {
        if (current.signal.aborted)
          setNotice("Analysis canceled. Adjust settings or run it again.");
        else setError(e instanceof Error ? e.message : String(e));
      }
    } finally {
      if (controller.current === current) controller.current = null;
      if (live.current) {
        setAnalyzing(false);
        setProgress("");
      }
    }
  };
  const save = async (format: "pdf" | "csv") => {
    if (!result || !completed || busy.current) return;
    busy.current = true;
    setWorking(true);
    setError("");
    setNotice("");
    try {
      const data =
        format === "pdf"
          ? await exportDifferences(
              layers,
              result,
              reviews,
              completed.created,
              resources.current,
            )
          : new TextEncoder().encode(
              differenceCSV(result, reviews, [
                layers[0].source,
                layers[1].source,
              ]),
            );
      const name =
        format === "pdf"
          ? "Drawing differences.pdf"
          : "Drawing differences.csv";
      const saved = window.desktop
        ? await window.desktop.saveFile({ data, name })
        : (await download(
            data,
            name,
            format === "pdf" ? "application/pdf" : "text/csv",
          ),
          true);
      setNotice(
        saved
          ? format === "pdf"
            ? "Difference PDF saved with editable clouds and an attached review report."
            : "Difference CSV saved. Coordinates use the alignment reference's top-left paper frame."
          : "Save canceled. Difference results and notes are still open.",
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      busy.current = false;
      setWorking(false);
    }
  };
  const choose = (index: number) => {
    setSelected(index);
    setFocusIndex(index);
    setZoom(4);
  };
  const review = reviews[selected] ?? unreviewed;
  const setReview = (patch: Partial<typeof review>) =>
    setReviews((previous) => ({
      ...previous,
      [selected]: { ...unreviewed, ...previous[selected], ...patch },
    }));
  return (
    <div
      className="overlay-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="difference-title"
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        const nodes = Array.from(
          event.currentTarget.querySelectorAll<HTMLElement>(
            'button:not(:disabled),select:not(:disabled),input:not(:disabled),textarea:not(:disabled),[tabindex="0"]',
          ),
        );
        if (
          document.activeElement === (event.shiftKey ? nodes[0] : nodes.at(-1))
        ) {
          event.preventDefault();
          (event.shiftKey ? nodes.at(-1) : nodes[0])?.focus();
        }
      }}
    >
      <header>
        <div>
          <h2 id="difference-title">Drawing differences</h2>
          <p>
            {layers[0].name} · sheet {layers[0].source.page} ↔ {layers[1].name}{" "}
            · sheet {layers[1].source.page}
          </p>
        </div>
        <button
          autoFocus
          disabled={working}
          onClick={() => void close()}
          aria-label="Close drawing differences"
        >
          Back to overlays
        </button>
      </header>
      <div className="overlay-toolbar difference-toolbar">
        <label>
          View zoom{" "}
          <select
            aria-label="Difference view zoom"
            value={zoom}
            onChange={(e) => {
              setZoom(Number(e.target.value));
              setFocusIndex(null);
            }}
          >
            {[1, 2, 4, 8].map((z) => (
              <option key={z} value={z}>
                {z === 1 ? "Fit" : `${z * 100}% of fit`}
              </option>
            ))}
          </select>
        </label>
        <button disabled={!result || working} onClick={() => void save("csv")}>
          Export differences CSV
        </button>
        <button disabled={!result || working} onClick={() => void save("pdf")}>
          {working ? "Saving…" : "Export difference PDF"}
        </button>
      </div>
      <div className="overlay-body">
        <aside aria-label="Difference review">
          <p className="overlay-help">
            Compare original drawing colors using the current alignment and
            markup inclusion. Overlay color, visibility and opacity do not
            affect detection. Adjust alignment in overlays first.
          </p>
          <fieldset disabled={analyzing || working}>
            <legend>Detection settings</legend>
            {(
              [
                ["threshold", "Color tolerance (0–255)", 255, 1],
                ["proximity", "Position tolerance (pixels)", 3, 1],
                ["minimumArea", "Minimum changed area (mm²)", undefined, "any"],
                ["grouping", "Group nearby changes (mm)", undefined, "any"],
                ["margin", "Ignore outer margin (mm)", undefined, "any"],
              ] as const
            ).map(([key, label, max, step]) => (
              <label key={key}>
                {label}
                <NumberField
                  aria-label={label}
                  min={0}
                  max={max}
                  step={step}
                  value={settings[key]}
                  onValue={(value) => {
                    setSettings(
                      (s) => ({ ...s, [key]: value }) as DifferenceSettings,
                    );
                    setNotice("");
                  }}
                />
              </label>
            ))}
          </fieldset>
          <div className="overlay-actions">
            <button disabled={analyzing || working} onClick={() => void run()}>
              Find differences
            </button>
            {analyzing && (
              <button onClick={() => controller.current?.abort()}>
                Cancel analysis
              </button>
            )}
          </div>
          {completed && !result && (
            <p className="overlay-help">
              Settings changed. Run Find differences again; previous results
              cannot be exported.
            </p>
          )}
          {result && (
            <>
              <p role="status" aria-label="Difference summary">
                <strong>
                  {count} candidate {count === 1 ? "region" : "regions"}
                </strong>
                <br />
                {result.dpi.toFixed(1)} dpi · {result.width} × {result.height}{" "}
                pixels
                <br />
                {result.filteredPixels} changed pixels filtered by minimum area
              </p>
              <p className="overlay-help">
                A result is evidence of a visual change, not a determination
                that a drawing is correct. Tolerance, margins and reduced
                resolution can hide small changes.
              </p>
              {count === 0 ? (
                <p>
                  {result.analyzedPixels === 0
                    ? "No area was analyzed. Reduce the ignored margin."
                    : "No candidate changes at these settings. This does not establish that the drawings are identical."}
                </p>
              ) : (
                <>
                  <div className="overlay-actions">
                    <button
                      disabled={selected === 0 || working}
                      onClick={() => choose(selected - 1)}
                    >
                      Previous difference
                    </button>
                    <button
                      disabled={selected + 1 === count || working}
                      onClick={() => choose(selected + 1)}
                    >
                      Next difference
                    </button>
                  </div>
                  <label className="difference-jump">
                    Go to difference{" "}
                    <NumberField
                      aria-label="Go to difference"
                      min={1}
                      max={count}
                      step={1}
                      disabled={working}
                      value={selected + 1}
                      onValue={(v) => {
                        if (Number.isInteger(v)) choose(v - 1);
                      }}
                    />
                  </label>
                  <p className="overlay-help">
                    Showing clouds {first + 1}–{last} of {count}. PDF export
                    includes all enabled clouds.
                  </p>
                  <fieldset disabled={working}>
                    <legend>Difference {selected + 1}</legend>
                    <label>
                      Review status
                      <select
                        aria-label="Difference review status"
                        value={review.status}
                        onChange={(e) =>
                          setReview({
                            status: e.target.value as typeof review.status,
                          })
                        }
                      >
                        {["Open", "Accepted", "Rejected", "Resolved"].map(
                          (s) => (
                            <option key={s}>{s}</option>
                          ),
                        )}
                      </select>
                    </label>
                    <label>
                      Review note
                      <textarea
                        aria-label="Difference review note"
                        value={review.note}
                        onChange={(e) => setReview({ note: e.target.value })}
                        rows={3}
                      />
                    </label>
                    <label className="overlay-check">
                      <input
                        type="checkbox"
                        checked={review.include}
                        onChange={(e) =>
                          setReview({ include: e.target.checked })
                        }
                      />
                      Include this cloud
                    </label>
                  </fieldset>
                  <div className="difference-list">
                    {indices.map((index) => (
                      <button
                        key={index}
                        disabled={working}
                        aria-pressed={selected === index}
                        onClick={() => choose(index)}
                      >
                        Difference {index + 1} ·{" "}
                        {(reviews[index] ?? unreviewed).status}
                        {reviews[index]?.include === false ? " · Excluded" : ""}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </>
          )}
          <p className="overlay-help">
            Review notes reset when this comparison closes or runs again. Export
            to retain them. Exported drawings are raster layers; clouds reopen
            as editable annotations. Recalibrate before measuring.
          </p>
        </aside>
        <main>
          <OverlayCanvas
            layers={painted}
            zoom={zoom}
            marks={marks}
            selectedMark={`drawing-difference-${selected + 1}`}
            focus={focus}
          />
        </main>
      </div>
      <footer>
        {error && <p role="alert">{error}</p>}
        <p role="status" aria-label="Difference status">
          {working
            ? "Saving difference review…"
            : progress ||
              notice ||
              "Find differences to review candidate changes between these two aligned sheets."}
        </p>
      </footer>
    </div>
  );
}
