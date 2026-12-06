import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, PageViewport, RenderTask } from "pdfjs-dist";
import { MarkupShape } from "../MarkupShape";
import type { Project, CropBox } from "../model";
import { transformBox } from "./paper-geometry";
export function PaperPreview({
  doc,
  project,
  page,
  crop,
}: {
  doc: PDFDocumentProxy;
  project: Project;
  page: number;
  crop?: CropBox;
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
            aria-label={`Sheet markup preview for page ${page + 1}`}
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
                  imageAssets={project.imageAssets}
                  scale={project.scales[page]}
                  projectPoint={(p) => {
                    const [x, y] = active.view.convertToViewportPoint(p.x, p.y);
                    return { x, y };
                  }}
                />
              ))}
            {crop &&
              (() => {
                const box = transformBox(crop, active.view.transform);
                return (
                  <g aria-label="Proposed crop boundary">
                    <path
                      fill="rgba(20,35,42,0.45)"
                      fillRule="evenodd"
                      d={`M0 0H${active.view.width}V${active.view.height}H0Z M${box.x} ${box.y}H${box.x + box.width}V${box.y + box.height}H${box.x}Z`}
                    />
                    <rect
                      x={box.x}
                      y={box.y}
                      width={box.width}
                      height={box.height}
                      fill="none"
                      stroke="#218267"
                      strokeWidth={2 / active.factor}
                      strokeDasharray={`${6 / active.factor} ${3 / active.factor}`}
                    />
                  </g>
                );
              })()}
          </svg>
        )}
      </div>
      {!active && !error && <p role="status">Rendering sheet…</p>}
    </div>
  );
}
