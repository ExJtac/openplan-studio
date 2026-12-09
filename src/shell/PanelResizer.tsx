import { useRef, useSyncExternalStore } from "react";
import {
  clampPanelSize,
  createPanelSizeStore,
  minimumDrawing,
  panelKeySize,
  panelLimits,
  type PanelSide,
  type PanelSizes,
} from "./panel-sizes";

const store = createPanelSizeStore(() => globalThis.localStorage);
/** The shared panel sizes of the workspace. */
export const usePanelSizes = (): PanelSizes =>
  useSyncExternalStore(store.subscribe, store.get);
/** Sets every panel size at once, as applying a workspace profile does. */
export const applyPanelSizes = (sizes: PanelSizes) => store.replace(sizes);

const panelSelector: Record<PanelSide, string> = {
  left: ".left-panel-content",
  right: ".right-panel",
  bottom: ".register",
};
const labels: Record<PanelSide, string> = {
  left: "Resize left panel",
  right: "Resize properties panel",
  bottom: "Resize markups list",
};
const extent = (element: Element | null | undefined, side: PanelSide) => {
  const box = element?.getBoundingClientRect();
  return box ? (side === "bottom" ? box.height : box.width) : 0;
};

/** The panel's rendered size and the largest size the window leaves for it. */
function measure(handle: HTMLElement, side: PanelSide) {
  const app = handle.closest(".app");
  const panel = app?.querySelector(panelSelector[side]);
  const size = extent(panel, side);
  // The stylesheet also caps each panel against the window; a stored size
  // beyond that cap would move nothing.
  const style = panel ? getComputedStyle(panel) : undefined;
  const cap = parseFloat(
    (side === "bottom" ? style?.maxHeight : style?.maxWidth) ?? "",
  );
  const free =
    size +
    extent(app?.querySelector(".center"), side) -
    (side === "bottom" ? minimumDrawing.height : minimumDrawing.width);
  return { size, room: Number.isFinite(cap) ? Math.min(free, cap) : free };
}

/**
 * A window splitter on the edge of a workspace panel. Dragging, the arrow keys,
 * Home and End resize the panel; Enter or a double-click restores its default.
 */
export function PanelResizer({ side }: { side: PanelSide }) {
  const sizes = usePanelSizes();
  const drag = useRef<{ pointer: number; size: number; room: number } | null>(
    null,
  );
  const position = (e: React.PointerEvent) =>
    side === "bottom" ? e.clientY : e.clientX;
  const reset = () => store.set(side, panelLimits[side].initial);
  return (
    <div
      className="panel-resizer"
      data-side={side}
      role="separator"
      tabIndex={0}
      aria-label={labels[side]}
      title={`${labels[side]} (drag, arrow keys, or double-click to reset)`}
      aria-orientation={side === "bottom" ? "horizontal" : "vertical"}
      aria-valuemin={panelLimits[side].min}
      aria-valuemax={panelLimits[side].max}
      aria-valuenow={sizes[side]}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.focus();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = {
          pointer: position(e),
          ...measure(e.currentTarget, side),
        };
      }}
      onPointerMove={(e) => {
        const start = drag.current;
        if (!start) return;
        const moved = position(e) - start.pointer;
        store.set(
          side,
          clampPanelSize(
            side,
            start.size + (side === "left" ? moved : -moved),
            start.room,
          ),
        );
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
      onLostPointerCapture={() => (drag.current = null)}
      onDoubleClick={reset}
      onKeyDown={(e) => {
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        const { size, room } = measure(e.currentTarget, side);
        const next =
          e.key === "Enter"
            ? panelLimits[side].initial
            : panelKeySize(side, e.key, size, room);
        if (next === null) return;
        // Arrow keys belong to the splitter while it has focus.
        e.preventDefault();
        e.stopPropagation();
        store.set(side, next);
      }}
    />
  );
}
