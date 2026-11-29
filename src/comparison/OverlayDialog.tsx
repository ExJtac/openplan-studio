import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReviewDocument } from "../documents/session";
import { orderedPages, sourcePageDescription } from "../model";
import { download } from "../project";
import NumberField from "../inputs/NumberField";
import {
  adjustment,
  alignPoints,
  identity,
  multiply,
  overlayBounds,
  type Matrix,
  type Point,
} from "./geometry";
import {
  renderSheet,
  sourceKey,
  tint,
  totalPixels,
  type OverlaySource,
  type SheetRaster,
} from "./render";
import { OverlayCanvas, PointPicker, type PaintedLayer } from "./OverlayCanvas";
import { exportOverlay, type ExportLayer } from "./export";
import DifferenceDialog from "./DifferenceDialog";
import AutoAlignmentDialog from "./AutoAlignmentDialog";
import type { RegistrationResult } from "./registration";
import "./comparison.css";

type Layer = OverlaySource & {
  name: string;
  color: string;
  opacity: number;
  visible: boolean;
  alignment: Matrix;
  offsetX: number;
  offsetY: number;
  angle: number;
  scale: number;
  automatic: { result: RegistrationResult; rasterKey: string } | null;
};
const colors = ["#e02020", "#00a870", "#306ee8", "#b82ed0", "#b87a00"];
function layer(source: Omit<OverlaySource, "id">, index: number): Layer {
  return {
    ...source,
    id: crypto.randomUUID(),
    name: source.document.project.name,
    color: colors[index % colors.length],
    opacity: 1,
    visible: true,
    alignment: identity(),
    offsetX: 0,
    offsetY: 0,
    angle: 0,
    scale: 1,
    automatic: null,
  };
}
const clearAlignment = {
  alignment: identity(),
  offsetX: 0,
  offsetY: 0,
  angle: 0,
  scale: 1,
  automatic: null,
};
const matrixFor = (l: Layer) =>
  multiply(adjustment(l.offsetX, l.offsetY, l.angle, l.scale), l.alignment);
export default function OverlayDialog({
  initial,
  documents,
  prepare,
  onClose,
}: {
  initial: Omit<OverlaySource, "id">[];
  documents: { id: string; name: string }[];
  prepare: (id: string) => Promise<ReviewDocument>;
  onClose: () => void;
}) {
  const [layers, setLayers] = useState(() => initial.map(layer));
  const [dpi, setDpi] = useState(144),
    [zoom, setZoom] = useState(1),
    [selected, setSelected] = useState(1);
  const [addId, setAddId] = useState(documents[0]?.id ?? ""),
    [adding, setAdding] = useState(false);
  const [rendered, setRendered] = useState<{
    key: string;
    rasters: SheetRaster[];
  } | null>(null);
  const [progress, setProgress] = useState(""),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [working, setWorking] = useState(false),
    busy = useRef(false),
    live = useRef(true);
  const [anchors, setAnchors] = useState<{
    reference: Point[];
    moving: Point[];
    count: 2 | 3;
  } | null>(null);
  const [anchorZoom, setAnchorZoom] = useState(1);
  const [difference, setDifference] = useState<
    [ExportLayer, ExportLayer] | null
  >(null);
  const differenceButton = useRef<HTMLButtonElement>(null);
  const autoButton = useRef<HTMLButtonElement>(null);
  const [automatic, setAutomatic] = useState<
    [PaintedLayer, PaintedLayer] | null
  >(null);
  const renderKey = `${dpi}|${layers.map(sourceKey).join("|")}`;
  const current = rendered?.key === renderKey ? rendered.rasters : null;
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    void (async () => {
      const rasters: SheetRaster[] = [];
      for (let i = 0; i < layers.length; i++) {
        setProgress(`Rendering drawing ${i + 1} of ${layers.length}…`);
        rasters.push(
          await renderSheet(
            layers[i],
            dpi,
            totalPixels / layers.length,
            controller.signal,
          ),
        );
      }
      if (!controller.signal.aborted) {
        setRendered({ key: renderKey, rasters });
        setProgress("");
      }
    })().catch((e) => {
      if (!controller.signal.aborted) {
        setError(e instanceof Error ? e.message : String(e));
        setProgress("");
      }
    });
    return () => controller.abort();
  }, [renderKey]);
  const close = useCallback(() => {
    if (!busy.current) onClose();
  }, [onClose]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (difference || automatic) return;
      if (event.key === "Escape") {
        event.preventDefault();
        if (!busy.current) {
          if (anchors) setAnchors(null);
          else close();
        }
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
  }, [close, !!anchors, !!difference, !!automatic]);
  const colorKey = layers.map((l) => l.color).join(",");
  const painted = useMemo(
    () =>
      current?.map((raster, i) => ({
        raster,
        canvas: tint(raster, layers[i].color),
      })) ?? null,
    [current, colorKey],
  );
  const geometry = useMemo(() => {
    if (!painted) return { items: null, error: "" };
    try {
      const items = painted.map((p, i) => ({
        ...p,
        matrix: matrixFor(layers[i]),
        opacity: layers[i].opacity,
        visible: layers[i].visible,
      }));
      overlayBounds(
        items.map((i) => ({ paper: i.raster.paper, matrix: i.matrix })),
      );
      return { items, error: "" };
    } catch (e) {
      return { items: null, error: e instanceof Error ? e.message : String(e) };
    }
  }, [painted, layers]);
  const exportLayers = geometry.items?.map((item, i): ExportLayer => ({
    raster: item.raster,
    matrix: item.matrix,
    opacity: item.opacity,
    visible: item.visible,
    name: layers[i].name,
    color: layers[i].color,
    automaticAlignment:
      layers[i].automatic?.rasterKey === renderKey
        ? layers[i].automatic.result
        : undefined,
    source: {
      name: layers[i].document.project.name,
      page: layers[i].page + 1,
      additionalRotation:
        (layers[i].document.project.rotations[layers[i].page] ?? 0) +
        layers[i].rotation,
      markups: layers[i].markups,
    },
  }));
  const edit = (index: number, patch: Partial<Layer>) => {
    if (
      patch.automatic === undefined &&
      [
        "alignment",
        "page",
        "rotation",
        "offsetX",
        "offsetY",
        "angle",
        "scale",
      ].some((key) => key in patch)
    )
      patch = { ...patch, automatic: null };
    const referenceChanged =
      index === 0 && (patch.page !== undefined || patch.rotation !== undefined);
    setLayers((previous) =>
      previous.map((l, i) =>
        i === index
          ? { ...l, ...patch }
          : referenceChanged
            ? { ...l, ...clearAlignment }
            : l,
      ),
    );
    setNotice(
      referenceChanged
        ? "Reference paper changed. Other drawing alignments were reset."
        : "",
    );
  };
  const add = async () => {
    setAdding(true);
    setError("");
    try {
      const document = await prepare(addId);
      if (live.current) {
        setLayers((previous) => [
          ...previous,
          layer(
            { document, page: document.page, rotation: 0, markups: true },
            previous.length,
          ),
        ]);
        setSelected(layers.length);
      }
    } catch (e) {
      if (live.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (live.current) setAdding(false);
    }
  };
  const save = async () => {
    if (!exportLayers || busy.current) return;
    busy.current = true;
    setWorking(true);
    setError("");
    setNotice("");
    try {
      const data = await exportOverlay(exportLayers);
      const name = "Drawing overlay.pdf";
      const saved = window.desktop
        ? await window.desktop.saveFile({ data, name })
        : (await download(data, name, "application/pdf"), true);
      setNotice(
        saved
          ? "Overlay PDF saved. Its layers can be switched independently in a PDF reader that supports layers."
          : "Save canceled. The overlay is still open.",
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      busy.current = false;
      setWorking(false);
    }
  };
  const chosen = layers[selected] ?? layers[0],
    index = Math.min(selected, layers.length - 1);
  const panelDisabled = working || !!anchors || adding;
  if (automatic)
    return (
      <AutoAlignmentDialog
        reference={automatic[0]}
        moving={automatic[1]}
        referenceName={`${layers[0].name} · sheet ${layers[0].page + 1}`}
        movingName={`${layers[index].name} · sheet ${layers[index].page + 1}`}
        onClose={() => {
          setAutomatic(null);
          requestAnimationFrame(() => autoButton.current?.focus());
        }}
        onApply={(result) => {
          edit(index, {
            ...clearAlignment,
            alignment: result.matrix,
            automatic: { result, rasterKey: renderKey },
          });
          setNotice(
            "Automatic alignment applied to this overlay layer. Source drawings and calibrations are unchanged.",
          );
          setAutomatic(null);
          requestAnimationFrame(() => autoButton.current?.focus());
        }}
      />
    );
  if (difference)
    return (
      <DifferenceDialog
        layers={difference}
        onClose={() => {
          setDifference(null);
          requestAnimationFrame(() => differenceButton.current?.focus());
        }}
      />
    );
  return (
    <div
      className="overlay-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="overlay-title"
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        const nodes = Array.from(
          event.currentTarget.querySelectorAll<HTMLElement>(
            'button:not(:disabled),select:not(:disabled),input:not(:disabled),[tabindex="0"]',
          ),
        );
        const edge = event.shiftKey ? nodes[0] : nodes.at(-1);
        if (document.activeElement === edge) {
          event.preventDefault();
          (event.shiftKey ? nodes.at(-1) : nodes[0])?.focus();
        }
      }}
    >
      <header>
        <div>
          <h2 id="overlay-title">Drawing overlays</h2>
          <p>
            Each drawing has its own color. Shared ink becomes darker; white
            paper is transparent.
          </p>
        </div>
        <button
          autoFocus
          disabled={working}
          onClick={close}
          aria-label="Close drawing overlays"
        >
          Close
        </button>
      </header>
      <div className="overlay-toolbar">
        <label>
          Rendering quality{" "}
          <select
            aria-label="Overlay rendering quality"
            value={dpi}
            disabled={panelDisabled}
            onChange={(e) => setDpi(Number(e.target.value))}
          >
            <option value={72}>72 dpi</option>
            <option value={144}>144 dpi</option>
            <option value={216}>216 dpi</option>
          </select>
        </label>
        <label>
          View zoom{" "}
          <select
            aria-label="Overlay view zoom"
            value={zoom}
            disabled={!!anchors}
            onChange={(e) => setZoom(Number(e.target.value))}
          >
            {[0.5, 1, 1.5, 2, 3, 4].map((z) => (
              <option key={z} value={z}>
                {z === 1 ? "Fit" : `${z * 100}% of fit`}
              </option>
            ))}
          </select>
        </label>
        <button
          ref={differenceButton}
          disabled={!exportLayers || panelDisabled || index === 0}
          onClick={() => {
            if (exportLayers && index > 0)
              setDifference([
                { ...exportLayers[0], visible: true, opacity: 1 },
                { ...exportLayers[index], visible: true, opacity: 1 },
              ]);
          }}
          title="Compare the selected drawing with the first reference drawing"
        >
          Compare differences
        </button>
        <button
          disabled={
            !geometry.items ||
            working ||
            adding ||
            !!anchors ||
            !layers.some((l) => l.visible && l.opacity > 0)
          }
          onClick={() => void save()}
        >
          {" "}
          {working ? "Saving overlay…" : "Export layered PDF"}
        </button>
      </div>
      <div className="overlay-body">
        <aside aria-label="Overlay layers">
          <p className="overlay-help">
            The first drawing is the alignment reference. Changes here do not
            change either source project.
          </p>
          <div className="overlay-layer-list">
            {layers.map((l, i) => (
              <button
                key={l.id}
                disabled={panelDisabled}
                aria-pressed={index === i}
                onClick={() => setSelected(i)}
                className="overlay-layer-row"
              >
                <span style={{ background: l.color }} />
                {i + 1}. {l.name}
                {i === 0 ? " · Reference" : ""}
                {!l.visible ? " · Hidden" : ""}
              </button>
            ))}
          </div>
          <div className="overlay-add">
            <select
              aria-label="Add overlay document"
              value={addId}
              disabled={panelDisabled || adding}
              onChange={(e) => setAddId(e.target.value)}
            >
              {documents.map((d, i) => (
                <option value={d.id} key={d.id}>
                  {i + 1}. {d.name}
                </option>
              ))}
            </select>
            <button
              disabled={panelDisabled || adding || !addId}
              onClick={() => void add()}
            >
              {adding ? "Opening…" : "Add drawing"}
            </button>
          </div>
          <fieldset disabled={panelDisabled}>
            <legend>Drawing {index + 1}</legend>
            <label>
              Layer name{" "}
              <input
                aria-label="Overlay layer name"
                value={chosen.name}
                onChange={(e) => edit(index, { name: e.target.value })}
              />
            </label>
            <label>
              Sheet{" "}
              <select
                aria-label="Overlay layer sheet"
                value={chosen.page}
                onChange={(e) => {
                  edit(index, {
                    page: Number(e.target.value),
                    ...clearAlignment,
                  });
                }}
              >
                {orderedPages(
                  chosen.document.project,
                  chosen.document.doc.numPages,
                ).map((p, n) => (
                  <option key={p} value={p}>
                    {n + 1} ·{" "}
                    {sourcePageDescription(chosen.document.project, p)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Paper rotation{" "}
              <select
                aria-label="Overlay paper rotation"
                value={chosen.rotation}
                onChange={(e) =>
                  edit(index, {
                    rotation: Number(e.target.value),
                    ...clearAlignment,
                  })
                }
              >
                {[0, 90, 180, 270].map((r) => (
                  <option key={r} value={r}>
                    {r}°
                  </option>
                ))}
              </select>
            </label>
            <div className="overlay-two">
              <label>
                Color{" "}
                <input
                  type="color"
                  aria-label="Overlay layer color"
                  value={chosen.color}
                  onChange={(e) => edit(index, { color: e.target.value })}
                />
              </label>
              <label>
                Opacity %{" "}
                <NumberField
                  min={0}
                  max={100}
                  aria-label="Overlay layer opacity"
                  value={Math.round(chosen.opacity * 100)}
                  onValue={(value) => edit(index, { opacity: value / 100 })}
                />
              </label>
            </div>
            <label className="overlay-check">
              <input
                type="checkbox"
                checked={chosen.visible}
                onChange={(e) => edit(index, { visible: e.target.checked })}
              />
              Show drawing
            </label>
            <label className="overlay-check">
              <input
                type="checkbox"
                checked={chosen.markups}
                onChange={(e) => edit(index, { markups: e.target.checked })}
              />
              Include editable markups
            </label>
            {current && (
              <p className="overlay-help">
                Rendered at {current[index].dpi.toFixed(1)} dpi ·{" "}
                {current[index].width} × {current[index].height} pixels
                {current[index].dpi < dpi - 1
                  ? " · Reduced for drawing size and layer count"
                  : ""}
              </p>
            )}
            {index > 0 && (
              <>
                <div className="overlay-actions">
                  <button
                    ref={autoButton}
                    disabled={!geometry.items}
                    onClick={() => {
                      if (geometry.items)
                        setAutomatic([
                          geometry.items[0],
                          geometry.items[index],
                        ]);
                    }}
                  >
                    Auto-align drawing
                  </button>
                  <button
                    disabled={!painted}
                    onClick={() => {
                      setAnchors({ reference: [], moving: [], count: 2 });
                      setAnchorZoom(1);
                      setError("");
                    }}
                  >
                    Align by points
                  </button>
                  <button
                    disabled={!current}
                    onClick={() => {
                      if (current)
                        edit(index, {
                          ...clearAlignment,
                          offsetX:
                            (current[0].paper.width -
                              current[index].paper.width) /
                            2,
                          offsetY:
                            (current[0].paper.height -
                              current[index].paper.height) /
                            2,
                        });
                    }}
                  >
                    Center paper
                  </button>
                  <button onClick={() => edit(index, clearAlignment)}>
                    Reset alignment
                  </button>
                </div>
                <div className="overlay-two">
                  {(
                    [
                      ["offsetX", "Horizontal offset (mm)", 25.4 / 72],
                      ["offsetY", "Vertical offset (mm)", 25.4 / 72],
                      ["angle", "Rotation adjustment (°)", 1],
                      ["scale", "Scale adjustment (%)", 100],
                    ] as const
                  ).map(([key, label, factor]) => (
                    <label key={key}>
                      {label}
                      <NumberField
                        step="any"
                        aria-label={label}
                        value={Number((chosen[key] * factor).toFixed(6))}
                        onValue={(value) =>
                          edit(index, { [key]: value / factor })
                        }
                      />
                    </label>
                  ))}
                </div>
                <p className="overlay-help">
                  Positive offsets move right/down. Three-point alignment can
                  stretch or shear a drawing. Overlay measurements need a new
                  calibration.
                </p>
                <button
                  onClick={() => {
                    setLayers((previous) =>
                      previous.filter((_, i) => i !== index),
                    );
                    setSelected(Math.max(0, index - 1));
                  }}
                >
                  Remove drawing
                </button>
              </>
            )}
          </fieldset>
          <p className="overlay-help">
            Export keeps each rendered drawing on its own PDF layer, including
            hidden layers switched off by default. Source PDFs are not embedded.
            This output is raster artwork; text, markups and scales are not
            editable.
          </p>
        </aside>
        <main>
          {anchors && painted && current ? (
            <div className="overlay-alignment">
              <div className="overlay-anchor-controls">
                <label>
                  Alignment{" "}
                  <select
                    aria-label="Anchor alignment mode"
                    value={anchors.count}
                    onChange={(e) =>
                      setAnchors({
                        reference: [],
                        moving: [],
                        count: Number(e.target.value) as 2 | 3,
                      })
                    }
                  >
                    <option value={2}>
                      Two points: rotate and scale uniformly
                    </option>
                    <option value={3}>Three points: stretch and shear</option>
                  </select>
                </label>
                <label>
                  Point view{" "}
                  <select
                    aria-label="Anchor view zoom"
                    value={anchorZoom}
                    onChange={(e) => setAnchorZoom(Number(e.target.value))}
                  >
                    {[1, 2, 4].map((z) => (
                      <option key={z} value={z}>
                        {z * 100}%
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <p>
                Select {anchors.count} corresponding points in the same order on
                both drawings. Reference {anchors.reference.length}/
                {anchors.count}; moving {anchors.moving.length}/{anchors.count}.
              </p>
              <div className="overlay-anchor-pair">
                <PointPicker
                  title="Reference drawing anchors"
                  raster={current[0]}
                  canvas={painted[0].canvas}
                  points={anchors.reference}
                  zoom={anchorZoom}
                  onPoint={(p) =>
                    setAnchors((a) =>
                      a && a.reference.length < a.count
                        ? { ...a, reference: [...a.reference, p] }
                        : a,
                    )
                  }
                />
                <PointPicker
                  title="Moving drawing anchors"
                  raster={current[index]}
                  canvas={painted[index].canvas}
                  points={anchors.moving}
                  zoom={anchorZoom}
                  onPoint={(p) =>
                    setAnchors((a) =>
                      a && a.moving.length < a.count
                        ? { ...a, moving: [...a.moving, p] }
                        : a,
                    )
                  }
                />
              </div>
              <div className="overlay-actions">
                <button
                  onClick={() =>
                    setAnchors((a) => a && { ...a, reference: [], moving: [] })
                  }
                >
                  Clear anchors
                </button>
                <button onClick={() => setAnchors(null)}>
                  Cancel alignment
                </button>
                <button
                  disabled={
                    anchors.reference.length !== anchors.count ||
                    anchors.moving.length !== anchors.count
                  }
                  onClick={() => {
                    try {
                      edit(index, {
                        ...clearAlignment,
                        alignment: alignPoints(
                          anchors.moving,
                          anchors.reference,
                        ),
                      });
                      setAnchors(null);
                      setError("");
                    } catch (e) {
                      setError(e instanceof Error ? e.message : String(e));
                    }
                  }}
                >
                  Apply alignment
                </button>
              </div>
            </div>
          ) : geometry.items ? (
            <OverlayCanvas layers={geometry.items} zoom={zoom} />
          ) : (
            <div className="overlay-empty">
              {progress ||
                "The overlay is unavailable. Check the drawing and alignment settings."}
            </div>
          )}
        </main>
      </div>
      <footer>
        {(error || geometry.error) && (
          <p role="alert">{error || geometry.error}</p>
        )}
        <p role="status" aria-label="Overlay status">
          {working
            ? "Saving layered overlay PDF…"
            : notice ||
              progress ||
              "Visual overlay only: colored ink does not establish which revision is correct. Drag the preview to pan."}
        </p>
      </footer>
    </div>
  );
}
