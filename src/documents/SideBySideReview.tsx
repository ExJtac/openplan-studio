import OverlayDialog from "../comparison/OverlayDialog";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  Maximize,
  RotateCw,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { orderedPages, sourcePageDescription } from "../model";
import type { ReviewDocument } from "./session";
import ReviewPane, { type ReviewMetrics } from "./ReviewPane";
import { partnerIndex, type ReviewCenter } from "./review-navigation";

type Side = "left" | "right";
type Pane = {
  id: string;
  document: ReviewDocument | null;
  page: number;
  zoom: number | null;
  rotation: number;
  center: ReviewCenter;
  showMarkups: boolean;
  loading: boolean;
  error: string;
};
const other = (side: Side): Side => (side === "left" ? "right" : "left");
const emptyPane = (id: string): Pane => ({
  id,
  document: null,
  page: 0,
  zoom: null,
  rotation: 0,
  center: { x: 0.5, y: 0.5 },
  showMarkups: true,
  loading: true,
  error: "",
});
const pagesFor = (pane: Pane) =>
  pane.document
    ? orderedPages(pane.document.project, pane.document.doc.numPages)
    : [];

export default function SideBySideReview({
  documents,
  left,
  right,
  prepare,
  onClose,
  onEdit,
}: {
  documents: { id: string; name: string }[];
  left: string;
  right: string;
  prepare: (id: string) => Promise<ReviewDocument>;
  onClose: () => void;
  onEdit: (id: string, page: number) => void;
}) {
  const [panes, setPanes] = useState({
    left: emptyPane(left),
    right: emptyPane(right),
  });
  const [metrics, setMetrics] = useState<Record<Side, ReviewMetrics>>({
    left: { zoom: 1, fit: 1 },
    right: { zoom: 1, fit: 1 },
  });
  const [overlay, setOverlay] = useState(false);
  const [active, setActive] = useState<Side>("left");
  const [linkViews, setLinkViews] = useState(false);
  const [pageOffset, setPageOffset] = useState<number | null>(null);
  const [layout, setLayout] = useState<"columns" | "rows">("columns");
  const [split, setSplit] = useState(50);
  const [notice, setNotice] = useState("");
  const generations = useRef({ left: 0, right: 0 });
  const area = useRef<HTMLDivElement>(null);
  const resizing = useRef(false);
  const zoomFor = (side: Side) => panes[side].zoom ?? metrics[side].zoom;
  const load = (side: Side, id: string, initial = false) => {
    const generation = ++generations.current[side];
    const replacement = emptyPane(id);
    if (linkViews) {
      replacement.zoom = zoomFor(other(side));
      replacement.center = panes[other(side)].center;
    }
    setPanes((previous) => ({ ...previous, [side]: replacement }));
    setPageOffset(null);
    setNotice("");
    void prepare(id)
      .then((document) => {
        if (generation !== generations.current[side]) return;
        const pages = orderedPages(document.project, document.doc.numPages);
        const page =
          initial && side === "right" && left === right
            ? (pages[pages.indexOf(document.page) + 1] ?? document.page)
            : document.page;
        setPanes((previous) => ({
          ...previous,
          [side]: { ...previous[side], document, page, loading: false },
        }));
      })
      .catch((error) => {
        if (generation !== generations.current[side]) return;
        setPanes((previous) => ({
          ...previous,
          [side]: {
            ...previous[side],
            loading: false,
            error: error instanceof Error ? error.message : String(error),
          },
        }));
      });
  };
  useEffect(() => {
    load("left", left, true);
    load("right", right, true);
    return () => {
      generations.current.left++;
      generations.current.right++;
    };
  }, [left, right, prepare]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !overlay) {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", key);
    const unsubscribe = window.desktop?.onEditCommand((command) => {
      if (window.document.activeElement?.closest("input,textarea"))
        void window.desktop
          ?.editText(command)
          .catch((error) =>
            setNotice(error instanceof Error ? error.message : String(error)),
          );
    });
    return () => {
      window.removeEventListener("keydown", key);
      unsubscribe?.();
    };
  }, [onClose, overlay]);
  const updateMetrics = useCallback((side: Side, next: ReviewMetrics) => {
    setMetrics((previous) =>
      previous[side].zoom === next.zoom && previous[side].fit === next.fit
        ? previous
        : { ...previous, [side]: next },
    );
  }, []);
  const moveCenter = useCallback(
    (side: Side, center: ReviewCenter) => {
      setPanes((previous) => ({
        ...previous,
        [side]: { ...previous[side], center },
        ...(linkViews
          ? { [other(side)]: { ...previous[other(side)], center } }
          : {}),
      }));
    },
    [linkViews],
  );
  const zoom = (side: Side, value: number | null) => {
    const next =
      value === null
        ? linkViews
          ? metrics[side].fit
          : null
        : Math.max(0.01, Math.min(4, value));
    setPanes((previous) => ({
      ...previous,
      [side]: { ...previous[side], zoom: next },
      ...(linkViews
        ? { [other(side)]: { ...previous[other(side)], zoom: next } }
        : {}),
    }));
  };
  const changePage = (side: Side, page: number) => {
    const originPages = pagesFor(panes[side]);
    if (!originPages.includes(page)) return;
    const partner = other(side),
      partnerPages = pagesFor(panes[partner]);
    const index =
      pageOffset === null
        ? null
        : partnerIndex(
            originPages.indexOf(page),
            side,
            pageOffset,
            partnerPages.length,
          );
    setPanes((previous) => ({
      ...previous,
      [side]: { ...previous[side], page },
      ...(index === null
        ? {}
        : { [partner]: { ...previous[partner], page: partnerPages[index] } }),
    }));
    setNotice(
      pageOffset !== null && index === null
        ? `${partner === "left" ? "Left" : "Right"} drawing has no sheet at the paired position. Its sheet has not changed.`
        : "",
    );
  };
  const ready = !!panes.left.document && !!panes.right.document;
  if (overlay && ready)
    return (
      <OverlayDialog
        initial={(["left", "right"] as const).map((side) => ({
          document: panes[side].document!,
          page: panes[side].page,
          rotation: panes[side].rotation,
          markups: panes[side].showMarkups,
        }))}
        documents={documents}
        prepare={prepare}
        onClose={() => {
          setOverlay(false);
          requestAnimationFrame(() =>
            document.getElementById("open-drawing-overlay")?.focus(),
          );
        }}
      />
    );
  return (
    <div
      className="side-review"
      role="dialog"
      aria-modal="true"
      aria-labelledby="side-review-title"
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        const focusable = Array.from(
          event.currentTarget.querySelectorAll<HTMLElement>(
            'button:not(:disabled),select:not(:disabled),input:not(:disabled),[tabindex="0"]',
          ),
        );
        const boundary = event.shiftKey ? focusable[0] : focusable.at(-1);
        if (window.document.activeElement === boundary) {
          event.preventDefault();
          (event.shiftKey ? focusable.at(-1) : focusable[0])?.focus();
        }
      }}
    >
      <header className="review-heading">
        <div>
          <h2 id="side-review-title">Side-by-side drawing review</h2>
          <p>
            Browse without changing your drawings. Choose Edit this sheet to
            resume marking up.
          </p>
        </div>
        <button
          autoFocus
          aria-label="Close side-by-side review"
          onClick={onClose}
        >
          <X size={20} />
        </button>
      </header>
      <div className="review-options">
        <button
          id="open-drawing-overlay"
          disabled={!ready}
          onClick={() => setOverlay(true)}
        >
          Overlay drawings
        </button>
        <label>
          Arrangement
          <select
            aria-label="Review arrangement"
            value={layout}
            onChange={(event) =>
              setLayout(event.target.value as "columns" | "rows")
            }
          >
            <option value="columns">Side by side</option>
            <option value="rows">Top and bottom</option>
          </select>
        </label>
        <label className="review-check">
          <input
            type="checkbox"
            checked={linkViews}
            disabled={!ready}
            onChange={(event) => {
              const linked = event.target.checked;
              setLinkViews(linked);
              if (linked)
                setPanes((previous) => ({
                  ...previous,
                  [active]: {
                    ...previous[active],
                    zoom: previous[active].zoom ?? metrics[active].zoom,
                  },
                  [other(active)]: {
                    ...previous[other(active)],
                    zoom: previous[active].zoom ?? metrics[active].zoom,
                    center: previous[active].center,
                  },
                }));
            }}
          />
          Link pan and zoom
        </label>
        <label className="review-check">
          <input
            type="checkbox"
            checked={pageOffset !== null}
            disabled={!ready}
            onChange={(event) => {
              setPageOffset(
                event.target.checked
                  ? pagesFor(panes.right).indexOf(panes.right.page) -
                      pagesFor(panes.left).indexOf(panes.left.page)
                  : null,
              );
              setNotice("");
            }}
          />
          Link page steps
        </label>
        <button
          disabled={!ready}
          onClick={() => {
            setPanes((previous) => ({
              left: previous.right,
              right: previous.left,
            }));
            setPageOffset((value) => (value === null ? null : -value));
            setNotice("");
          }}
        >
          <ArrowLeftRight size={16} />
          Swap drawings
        </button>
        <button
          disabled={!ready}
          onClick={() => {
            const value = linkViews
              ? Math.min(metrics.left.fit, metrics.right.fit)
              : null;
            setPanes((previous) => ({
              left: {
                ...previous.left,
                zoom: value,
                center: { x: 0.5, y: 0.5 },
              },
              right: {
                ...previous.right,
                zoom: value,
                center: { x: 0.5, y: 0.5 },
              },
            }));
          }}
        >
          Fit both
        </button>
      </div>
      <div
        className="review-panes"
        ref={area}
        data-layout={layout}
        style={
          layout === "columns"
            ? {
                gridTemplateColumns: `minmax(0, ${split}fr) 8px minmax(0, ${100 - split}fr)`,
              }
            : {
                gridTemplateRows: `minmax(0, ${split}fr) 8px minmax(0, ${100 - split}fr)`,
              }
        }
      >
        {(["left", "right"] as const).map((side, i) => {
          const pane = panes[side],
            title = side === "left" ? "Left" : "Right",
            pages = pagesFor(pane),
            index = pages.indexOf(pane.page);
          return (
            <section
              className={`review-pane ${active === side ? "active" : ""}`}
              key={side}
              aria-label={`${title} drawing`}
              style={
                layout === "columns"
                  ? { gridColumn: i * 2 + 1, gridRow: 1 }
                  : { gridRow: i * 2 + 1, gridColumn: 1 }
              }
              onFocusCapture={() => setActive(side)}
              onPointerDownCapture={() => setActive(side)}
            >
              <div className="review-pane-controls">
                <div className="review-selectors">
                  <label>
                    Document
                    <select
                      aria-label={`${title} document`}
                      value={pane.id}
                      onChange={(event) => load(side, event.target.value)}
                    >
                      {documents.map((item, index) => (
                        <option value={item.id} key={item.id}>
                          {index + 1}. {item.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Sheet
                    <select
                      aria-label={`${title} sheet`}
                      value={pane.document ? pane.page : ""}
                      disabled={!pane.document}
                      onChange={(event) =>
                        changePage(side, Number(event.target.value))
                      }
                    >
                      {!pane.document && <option value="">Opening…</option>}
                      {pages.map((page, position) => (
                        <option value={page} key={page}>
                          {position + 1} ·{" "}
                          {sourcePageDescription(pane.document!.project, page)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="review-pane-tools">
                  <button
                    aria-label={`${title} previous sheet`}
                    disabled={!pane.document || index <= 0}
                    onClick={() => changePage(side, pages[index - 1])}
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <span>
                    {pane.document ? `${index + 1} / ${pages.length}` : "—"}
                  </span>
                  <button
                    aria-label={`${title} next sheet`}
                    disabled={!pane.document || index >= pages.length - 1}
                    onClick={() => changePage(side, pages[index + 1])}
                  >
                    <ChevronRight size={16} />
                  </button>
                  <button
                    aria-label={`${title} zoom out`}
                    disabled={!pane.document}
                    onClick={() => zoom(side, zoomFor(side) - 0.1)}
                  >
                    <ZoomOut size={16} />
                  </button>
                  <label className="review-zoom">
                    <input
                      type="number"
                      aria-label={`${title} zoom percent`}
                      min="1"
                      max="400"
                      value={Math.round(zoomFor(side) * 100)}
                      disabled={!pane.document}
                      onChange={(event) => {
                        if (Number.isFinite(event.target.valueAsNumber))
                          zoom(side, event.target.valueAsNumber / 100);
                      }}
                    />
                    %
                  </label>
                  <button
                    aria-label={`${title} zoom in`}
                    disabled={!pane.document}
                    onClick={() => zoom(side, zoomFor(side) + 0.1)}
                  >
                    <ZoomIn size={16} />
                  </button>
                  <button
                    aria-label={`Fit ${side} sheet`}
                    disabled={!pane.document}
                    onClick={() => zoom(side, null)}
                  >
                    <Maximize size={16} />
                  </button>
                  <button
                    aria-label={`Rotate ${side} review view`}
                    disabled={!pane.document}
                    onClick={() =>
                      setPanes((previous) => ({
                        ...previous,
                        [side]: {
                          ...previous[side],
                          rotation: (previous[side].rotation + 90) % 360,
                        },
                      }))
                    }
                  >
                    <RotateCw size={16} />
                  </button>
                  <label className="review-check">
                    <input
                      type="checkbox"
                      checked={pane.showMarkups}
                      onChange={(event) =>
                        setPanes((previous) => ({
                          ...previous,
                          [side]: {
                            ...previous[side],
                            showMarkups: event.target.checked,
                          },
                        }))
                      }
                    />
                    Editable markups
                  </label>
                  <button
                    className="review-edit"
                    disabled={!pane.document}
                    onClick={() => onEdit(pane.id, pane.page)}
                  >
                    Edit this sheet
                  </button>
                </div>
              </div>
              {pane.document ? (
                <ReviewPane
                  side={side}
                  document={pane.document}
                  page={pane.page}
                  rotation={pane.rotation}
                  zoom={pane.zoom}
                  center={pane.center}
                  showMarkups={pane.showMarkups}
                  onCenter={moveCenter}
                  onMetrics={updateMetrics}
                />
              ) : (
                <div className="review-empty">
                  {pane.loading ? (
                    <p role="status">Opening {side} drawing…</p>
                  ) : (
                    <p role="alert">{pane.error}</p>
                  )}
                </div>
              )}
              <footer>
                {pane.document
                  ? `Page scale: ${pane.document.project.scales[pane.page]?.label ?? "Not set"} · Review rotation: ${pane.rotation}°`
                  : "Choose another document if this one cannot be opened."}
              </footer>
            </section>
          );
        })}
        <div
          role="separator"
          tabIndex={0}
          aria-label="Resize drawing panes"
          aria-orientation={layout === "columns" ? "vertical" : "horizontal"}
          aria-valuemin={25}
          aria-valuemax={75}
          aria-valuenow={Math.round(split)}
          className="review-divider"
          style={
            layout === "columns"
              ? { gridColumn: 2, gridRow: 1 }
              : { gridColumn: 1, gridRow: 2 }
          }
          onDoubleClick={() => setSplit(50)}
          onKeyDown={(event) => {
            const minus = layout === "columns" ? "ArrowLeft" : "ArrowUp",
              plus = layout === "columns" ? "ArrowRight" : "ArrowDown";
            if ([minus, plus, "Home", "End"].includes(event.key)) {
              event.preventDefault();
              setSplit((value) =>
                event.key === "Home"
                  ? 25
                  : event.key === "End"
                    ? 75
                    : Math.max(
                        25,
                        Math.min(75, value + (event.key === plus ? 5 : -5)),
                      ),
              );
            }
          }}
          onPointerDown={(event) => {
            resizing.current = true;
            event.currentTarget.setPointerCapture(event.pointerId);
            event.preventDefault();
          }}
          onPointerMove={(event) => {
            if (!resizing.current || !area.current) return;
            const box = area.current.getBoundingClientRect();
            const position =
              layout === "columns"
                ? (event.clientX - box.left) / box.width
                : (event.clientY - box.top) / box.height;
            setSplit(Math.max(25, Math.min(75, position * 100)));
          }}
          onPointerUp={(event) => {
            resizing.current = false;
            if (event.currentTarget.hasPointerCapture(event.pointerId))
              event.currentTarget.releasePointerCapture(event.pointerId);
          }}
          onLostPointerCapture={() => {
            resizing.current = false;
          }}
        />
      </div>
      <div
        className="review-status"
        role="status"
        aria-label="Review navigation status"
      >
        {notice ||
          (linkViews
            ? "Views share physical zoom and relative paper position; smaller sheets stop at their edges."
            : "Views move independently. Drag a sheet to pan.")}
        {pageOffset !== null &&
          ` · Right sheet offset: ${pageOffset >= 0 ? "+" : ""}${pageOffset}`}
      </div>
    </div>
  );
}
