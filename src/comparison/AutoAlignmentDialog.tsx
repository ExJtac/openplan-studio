import { useEffect, useMemo, useRef, useState } from "react";
import NumberField from "../inputs/NumberField";
import { OverlayCanvas, type PaintedLayer } from "./OverlayCanvas";
import { runAnalysis } from "./analysis-worker";
import {
  registrationDefaults,
  type RegistrationOptions,
  type RegistrationResult,
  type RegistrationSheet,
} from "./registration";

export default function AutoAlignmentDialog({
  reference,
  moving,
  referenceName,
  movingName,
  onApply,
  onClose,
}: {
  reference: PaintedLayer;
  moving: PaintedLayer;
  referenceName: string;
  movingName: string;
  onApply: (result: RegistrationResult) => void;
  onClose: () => void;
}) {
  const [options, setOptions] = useState({ ...registrationDefaults });
  const [proposal, setProposal] = useState<RegistrationResult | null>(null);
  const [running, setRunning] = useState(false),
    [error, setError] = useState(""),
    [progress, setProgress] = useState("");
  const [showProposal, setShowProposal] = useState(true),
    [zoom, setZoom] = useState(1);
  const controller = useRef<AbortController | null>(null),
    live = useRef(true);
  const current =
    proposal && JSON.stringify(proposal.options) === JSON.stringify(options)
      ? proposal
      : null;
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      controller.current?.abort();
    };
  }, []);
  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        controller.current?.abort();
        onClose();
      }
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [onClose]);
  const preview = useMemo(
    () => [
      { ...reference, visible: true, opacity: 1 },
      {
        ...moving,
        matrix: current && showProposal ? current.matrix : moving.matrix,
        visible: true,
        opacity: 1,
      },
    ],
    [reference, moving, current, showProposal],
  );
  const changeOptions = (patch: Partial<RegistrationOptions>) => {
    setOptions((previous) => ({ ...previous, ...patch }));
    setProgress("");
    setError("");
  };
  const run = async () => {
    if (controller.current) return;
    const active = new AbortController();
    controller.current = active;
    setRunning(true);
    setError("");
    setProposal(null);
    setProgress("Preparing alignment…");
    const sheet = (layer: PaintedLayer): RegistrationSheet => ({
      paper: layer.raster.paper,
      width: layer.raster.width,
      height: layer.raster.height,
      ink: layer.raster.ink,
    });
    try {
      const result = await runAnalysis<
        {
          reference: RegistrationSheet;
          moving: RegistrationSheet;
          options: RegistrationOptions;
        },
        RegistrationResult
      >(
        () =>
          new Worker(new URL("./registration.worker.ts", import.meta.url), {
            type: "module",
          }),
        { reference: sheet(reference), moving: sheet(moving), options },
        active.signal,
        setProgress,
      );
      if (live.current && !active.signal.aborted) {
        setProposal(result);
        setShowProposal(true);
        setProgress(
          "Alignment proposal ready. Check matching details near several corners before applying.",
        );
      }
    } catch (e) {
      if (live.current) {
        if (active.signal.aborted)
          setProgress(
            "Alignment search canceled. The current overlay was not changed.",
          );
        else {
          setError(e instanceof Error ? e.message : String(e));
          setProgress("");
        }
      }
    } finally {
      if (controller.current === active) controller.current = null;
      if (live.current) setRunning(false);
    }
  };
  return (
    <div
      className="overlay-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auto-alignment-title"
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        const nodes = Array.from(
          event.currentTarget.querySelectorAll<HTMLElement>(
            'button:not(:disabled),select:not(:disabled),input:not(:disabled),[tabindex="0"]',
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
          <h2 id="auto-alignment-title">Automatic drawing alignment</h2>
          <p>
            {referenceName} ↔ {movingName}
          </p>
        </div>
        <button
          autoFocus
          aria-label="Close automatic alignment"
          onClick={() => {
            controller.current?.abort();
            onClose();
          }}
        >
          Cancel
        </button>
      </header>
      <div className="overlay-toolbar">
        <label>
          View zoom{" "}
          <select
            aria-label="Alignment view zoom"
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
          >
            {[1, 2, 4, 8].map((z) => (
              <option key={z} value={z}>
                {z === 1 ? "Fit" : `${z * 100}% of fit`}
              </option>
            ))}
          </select>
        </label>
        <label className="overlay-check">
          <input
            type="checkbox"
            disabled={!current}
            checked={showProposal}
            onChange={(e) => setShowProposal(e.target.checked)}
          />
          Preview proposed alignment
        </label>
        <button
          disabled={!current || running}
          onClick={() => {
            if (current) onApply(current);
          }}
        >
          Apply proposed alignment
        </button>
      </div>
      <div className="overlay-body">
        <aside aria-label="Automatic alignment settings">
          <p className="overlay-help">
            Match grayscale drawing appearance. The proposal replaces this
            layer's previous point/numeric alignment; it does not change source
            pages or measurement scales.
          </p>
          <fieldset disabled={running}>
            <legend>Search range</legend>
            <label>
              Rotation range (±°)
              <NumberField
                aria-label="Alignment rotation range"
                min={0}
                max={45}
                step="any"
                value={options.rotation}
                onValue={(rotation) => changeOptions({ rotation })}
              />
            </label>
            <div className="overlay-two">
              <label>
                Minimum scale (%)
                <NumberField
                  aria-label="Alignment minimum scale"
                  min={0.01}
                  step="any"
                  value={Number((options.minimumScale * 100).toPrecision(12))}
                  onValue={(value) =>
                    changeOptions({ minimumScale: value / 100 })
                  }
                />
              </label>
              <label>
                Maximum scale (%)
                <NumberField
                  aria-label="Alignment maximum scale"
                  min={0.01}
                  step="any"
                  value={Number((options.maximumScale * 100).toPrecision(12))}
                  onValue={(value) =>
                    changeOptions({ maximumScale: value / 100 })
                  }
                />
              </label>
            </div>
            <label className="overlay-check">
              <input
                type="checkbox"
                checked={options.quarterTurns}
                onChange={(e) =>
                  changeOptions({ quarterTurns: e.target.checked })
                }
              />
              Also search quarter-turns
            </label>
            <label>
              Alignment detail
              <select
                aria-label="Alignment detail"
                value={options.detail}
                onChange={(e) =>
                  changeOptions({
                    detail: Number(e.target.value) as 512 | 1024,
                  })
                }
              >
                <option value={512}>Standard · 512 pixels</option>
                <option value={1024}>Fine · 1024 pixels</option>
              </select>
            </label>
          </fieldset>
          <p className="overlay-help">
            For translation only, set rotation to 0° and both scale bounds to
            100%. Quarter-turns also search near 90°, 180° and 270°. Larger
            ranges can produce competing fits. A finer grid cannot recover
            detail missing from the source raster.
          </p>
          <div className="overlay-actions">
            <button disabled={running} onClick={() => void run()}>
              Find alignment
            </button>
            {running && (
              <button onClick={() => controller.current?.abort()}>
                Cancel search
              </button>
            )}
          </div>
          {proposal && !current && (
            <p className="overlay-help">
              Search settings changed. Find alignment again before applying.
            </p>
          )}
          {current && (
            <section aria-label="Alignment proposal">
              <p>
                <strong>
                  Appearance score: {(current.score * 100).toFixed(1)}%
                </strong>
              </p>
              <dl className="alignment-summary">
                <dt>Clockwise rotation</dt>
                <dd>{current.angle.toFixed(3)}°</dd>
                <dt>Uniform scale</dt>
                <dd>{(current.scale * 100).toFixed(3)}%</dd>
                <dt>Horizontal offset</dt>
                <dd>{((current.matrix[4] * 25.4) / 72).toFixed(3)} mm</dd>
                <dt>Vertical offset</dt>
                <dd>{((current.matrix[5] * 25.4) / 72).toFixed(3)} mm</dd>
                <dt>Analysis grid</dt>
                <dd>
                  {options.detail} × {options.detail} · {current.dpi.toFixed(1)}{" "}
                  dpi
                </dd>
              </dl>
              {current.score < 0.65 && (
                <p className="alignment-warning">
                  Low shared appearance. Check the sheets and use point
                  alignment if the proposal is wrong.
                </p>
              )}
              {current.alternativeScore >= current.score * 0.97 && (
                <p className="alignment-warning">
                  Competing fits have similar scores. Repeated or symmetric
                  details may be ambiguous.
                </p>
              )}
              {current.atBoundary && (
                <p className="alignment-warning">
                  The proposal reaches a search boundary. Consider widening the
                  range and checking the fit.
                </p>
              )}
              <p className="overlay-help">
                This score measures overlapping ink, not confidence or design
                correctness. Check dispersed details at higher preview zoom.
                Fine detail, scan noise, large revisions and repeated patterns
                can mislead the search.
              </p>
            </section>
          )}
          <p className="overlay-help">
            Automatic fitting uses translation, rotation and uniform scale. It
            does not estimate shear or perspective distortion; use three-point
            alignment for affine adjustments. No proposal is applied
            automatically.
          </p>
        </aside>
        <main>
          <OverlayCanvas layers={preview} zoom={zoom} />
        </main>
      </div>
      <footer>
        {error && <p role="alert">{error}</p>}
        <p role="status" aria-label="Alignment status">
          {progress ||
            "Choose a search range and find an alignment proposal. Drag the preview to pan."}
        </p>
      </footer>
    </div>
  );
}
