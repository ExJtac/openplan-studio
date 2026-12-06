import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, PageViewport, RenderTask } from "pdfjs-dist";
import { openPDF } from "./pdf";
import { prepareCropPreview, cropWithinMedia } from "./page-crop";
import { type CropBox, type Point, type Project } from "./model";
import { MarkupShape } from "./MarkupShape";

const sides = ["left", "top", "right", "bottom"] as const;
type Margins = Record<(typeof sides)[number], string>;
function viewBox(crop: CropBox, view: PageViewport) {
  const [a, b] = view.convertToViewportPoint(crop.x, crop.y);
  const [c, d] = view.convertToViewportPoint(
    crop.x + crop.width,
    crop.y + crop.height,
  );
  return {
    x: Math.min(a, c),
    y: Math.min(b, d),
    width: Math.abs(c - a),
    height: Math.abs(d - b),
  };
}
function pdfBox(start: Point, end: Point, view: PageViewport, media: CropBox) {
  const [x1, y1] = view.convertToPdfPoint(start.x, start.y),
    [x2, y2] = view.convertToPdfPoint(end.x, end.y);
  return cropWithinMedia(
    {
      x: Math.min(x1, x2),
      y: Math.min(y1, y2),
      width: Math.abs(x2 - x1),
      height: Math.abs(y2 - y1),
    },
    media,
  );
}
export default function CropSheet({
  bytes,
  project,
  page,
  sheetNumber,
  busy,
  onApply,
  onClose,
}: {
  bytes: Uint8Array;
  project: Project;
  page: number;
  sheetNumber: number | null;
  busy: boolean;
  onApply: (crop: CropBox | null) => void;
  onClose: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [preview, setPreview] = useState<{
    view: PageViewport;
    media: CropBox;
    source: CropBox;
    displayScale: number;
  } | null>(null);
  const [selection, setSelection] = useState<CropBox | null>(
    project.crops[page] ?? null,
  );
  const [draft, setDraft] = useState<Margins | null>(null);
  const [unit, setUnit] = useState<"in" | "mm">("in");
  const [error, setError] = useState("");
  const drag = useRef<{
    start: Point;
    selection: CropBox | null;
    draft: Margins | null;
  } | null>(null);
  useEffect(() => {
    let cancelled = false,
      doc: PDFDocumentProxy | undefined,
      render: RenderTask | undefined;
    void (async () => {
      const prepared = await prepareCropPreview(bytes, project, page);
      if (cancelled) return;
      doc = await openPDF(prepared.bytes);
      if (cancelled) {
        await doc.loadingTask.destroy();
        return;
      }
      const p = await doc.getPage(page + 1);
      if (cancelled) return;
      const rotation = (p.rotate + (project.rotations[page] ?? 0)) % 360;
      const view = p.getViewport({ scale: 1, rotation });
      const displayScale = Math.min(520 / view.width, 420 / view.height);
      const ratio = Math.min(
        displayScale * window.devicePixelRatio,
        Math.sqrt(16_000_000 / (view.width * view.height)),
      );
      const c = canvas.current!;
      c.width = Math.ceil(view.width * ratio);
      c.height = Math.ceil(view.height * ratio);
      render = p.render({
        canvas: c,
        viewport: p.getViewport({ scale: ratio, rotation }),
      });
      await render.promise;
      if (!cancelled)
        setPreview({
          view,
          media: prepared.media,
          source: prepared.source,
          displayScale,
        });
    })().catch((e) => {
      if (!cancelled) setError(e instanceof Error ? e.message : String(e));
    });
    return () => {
      cancelled = true;
      render?.cancel();
      if (doc) void doc.loadingTask.destroy();
    };
  }, [bytes, project, page]);
  const factor = unit === "in" ? 72 : 72 / 25.4;
  let candidate = selection,
    invalid = "";
  if (preview && draft) {
    const values = sides.map((side) =>
      draft[side].trim() === "" ? NaN : Number(draft[side]) * factor,
    );
    if (values.some((v) => !Number.isFinite(v) || v < 0))
      invalid = "Enter a nonnegative number for every margin.";
    else {
      const [left, top, right, bottom] = values;
      if (
        left + right >= preview.view.width ||
        top + bottom >= preview.view.height
      )
        invalid = "Margins must leave a visible sheet area.";
      else {
        try {
          candidate = pdfBox(
            { x: left, y: top },
            { x: preview.view.width - right, y: preview.view.height - bottom },
            preview.view,
            preview.media,
          );
        } catch (e) {
          invalid = e instanceof Error ? e.message : String(e);
        }
      }
    }
  }
  const visible = preview
    ? viewBox(candidate ?? preview.source, preview.view)
    : null;
  const margins: Margins =
    draft ??
    (preview && visible
      ? {
          left: String(Number((visible.x / factor).toFixed(6))),
          top: String(Number((visible.y / factor).toFixed(6))),
          right: String(
            Number(
              (
                (preview.view.width - visible.x - visible.width) /
                factor
              ).toFixed(6),
            ),
          ),
          bottom: String(
            Number(
              (
                (preview.view.height - visible.y - visible.height) /
                factor
              ).toFixed(6),
            ),
          ),
        }
      : { left: "", top: "", right: "", bottom: "" });
  const point = (e: React.PointerEvent<SVGSVGElement>): Point => {
    const b = e.currentTarget.getBoundingClientRect(),
      view = preview!.view;
    return {
      x: Math.min(
        view.width,
        Math.max(0, ((e.clientX - b.x) / b.width) * view.width),
      ),
      y: Math.min(
        view.height,
        Math.max(0, ((e.clientY - b.y) / b.height) * view.height),
      ),
    };
  };
  return (
    <div className="modal-backdrop">
      <section
        className="modal crop-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Crop sheet"
      >
        <div className="modal-heading">
          <h2>Crop sheet {sheetNumber ?? "—"}</h2>
          <button
            aria-label="Close crop editor"
            disabled={busy}
            onClick={onClose}
          >
            ×
          </button>
        </div>
        <p>
          Drag a rectangle on the full sheet, or set margins from its displayed
          edges. Measurements and markup positions stay unchanged.
        </p>
        <div className="crop-layout">
          <div className="crop-preview">
            {!preview && !error && (
              <p role="status">Preparing full-sheet preview…</p>
            )}
            <div
              className="crop-paper"
              style={
                preview
                  ? {
                      width: preview.view.width * preview.displayScale,
                      height: preview.view.height * preview.displayScale,
                    }
                  : { visibility: "hidden" }
              }
            >
              <canvas ref={canvas} />
              {preview && visible && (
                <svg
                  data-testid="crop-surface"
                  viewBox={`0 0 ${preview.view.width} ${preview.view.height}`}
                  aria-label="Drag crop boundary"
                  onPointerDown={(e) => {
                    if (e.button !== 0 || busy) return;
                    drag.current = { start: point(e), selection, draft };
                    e.currentTarget.setPointerCapture(e.pointerId);
                  }}
                  onPointerMove={(e) => {
                    if (!drag.current || busy) return;
                    const end = point(e),
                      start = drag.current.start;
                    if (end.x !== start.x && end.y !== start.y) {
                      setSelection(
                        pdfBox(start, end, preview.view, preview.media),
                      );
                      setDraft(null);
                    }
                  }}
                  onPointerUp={() => {
                    drag.current = null;
                  }}
                  onPointerCancel={() => {
                    if (drag.current) {
                      setSelection(drag.current.selection);
                      setDraft(drag.current.draft);
                      drag.current = null;
                    }
                  }}
                >
                  <g pointerEvents="none">
                    {project.markups
                      .filter(
                        (m) =>
                          m.page === page &&
                          !project.hiddenLayers.includes(m.layer),
                      )
                      .map((m) => (
                        <MarkupShape
                          key={m.id}
                          markup={m}
                          imageAssets={project.imageAssets}
                          scale={project.scales[page]}
                          projectPoint={(p) => {
                            const [x, y] = preview.view.convertToViewportPoint(
                              p.x,
                              p.y,
                            );
                            return { x, y };
                          }}
                        />
                      ))}
                    <path
                      d={`M0 0H${preview.view.width}V${preview.view.height}H0Z M${visible.x} ${visible.y}h${visible.width}v${visible.height}h${-visible.width}Z`}
                      fill="#163529"
                      fillOpacity="0.4"
                      fillRule="evenodd"
                    />
                    <rect
                      x={visible.x}
                      y={visible.y}
                      width={visible.width}
                      height={visible.height}
                      fill="none"
                      stroke="#21a571"
                      strokeWidth={2 / preview.displayScale}
                    />
                  </g>
                </svg>
              )}
            </div>
          </div>
          <div className="crop-fields">
            <label>
              Paper units
              <select
                aria-label="Crop paper units"
                value={unit}
                disabled={!preview || !!invalid || busy}
                onChange={(e) => {
                  setSelection(candidate);
                  setDraft(null);
                  setUnit(e.target.value as "in" | "mm");
                }}
              >
                <option value="in">Inches</option>
                <option value="mm">Millimeters</option>
              </select>
            </label>
            {sides.map((side) => (
              <label key={side}>
                {side[0].toUpperCase() + side.slice(1)} margin ({unit})
                <input
                  aria-label={`Crop ${side} margin`}
                  type="number"
                  min="0"
                  step="any"
                  value={margins[side]}
                  disabled={!preview || busy}
                  onChange={(e) =>
                    setDraft({ ...margins, [side]: e.target.value })
                  }
                />
              </label>
            ))}
            {visible && (
              <p data-testid="crop-dimensions">
                Visible paper: {(visible.width / factor).toFixed(3)} ×{" "}
                {(visible.height / factor).toFixed(3)} {unit}
              </p>
            )}
            <button
              disabled={!preview || busy}
              onClick={() => {
                setSelection(null);
                setDraft(null);
              }}
            >
              Restore source crop
            </button>
            <button
              disabled={!preview || busy}
              onClick={() => {
                setSelection(preview!.media);
                setDraft(null);
              }}
            >
              Use full sheet
            </button>
          </div>
        </div>
        {(error || invalid) && (
          <p role="alert" className="crop-error">
            {error || invalid}
          </p>
        )}
        <p>
          Cropping hides content outside the boundary; it is not redaction.
          Original PDF content is retained. All markups stay in the project;
          quantities still include markups outside the crop. Flattened exports
          paint only the visible markup area.
        </p>
        <div className="modal-actions">
          <button
            className="primary"
            disabled={!preview || !!error || !!invalid || busy}
            onClick={() => onApply(candidate)}
          >
            Apply crop
          </button>
          <button disabled={busy} onClick={onClose}>
            Cancel
          </button>
        </div>
      </section>
    </div>
  );
}
