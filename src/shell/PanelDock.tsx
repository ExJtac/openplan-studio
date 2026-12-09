import { useEffect, useRef, useSyncExternalStore } from "react";
import {
  createDockStore,
  defaultDock,
  panelLabels,
  panelNames,
  sideLabels,
  type PanelDock,
} from "./panel-dock";
import { panelSides, type PanelSide } from "./panel-sizes";
import type { PanelName } from "./shortcuts";

const store = createDockStore(() => globalThis.localStorage);
/** Where each workspace panel is docked, shared by every open document. */
export const usePanelDock = (): PanelDock =>
  useSyncExternalStore(store.subscribe, store.get);
/** Sets every panel position at once, as applying a workspace profile does. */
export const applyPanelDock = (dock: PanelDock) => store.replace(dock);
export const movePanel = (name: PanelName, side: PanelSide) =>
  store.move(name, side);

/** Marks a drag as a workspace panel, so file drops are never mistaken for one. */
export const panelDragType = "application/x-openplan-panel";

/**
 * Drop zones on the three workspace edges, shown only while a panel button is
 * being dragged. The zone of the panel's present side is marked as current.
 */
export function DockTargets({
  panel,
  current,
  onDock,
}: {
  panel: PanelName;
  current: PanelSide;
  onDock: (side: PanelSide) => void;
}) {
  return (
    <div className="dock-targets">
      {panelSides.map((side) => (
        <div
          key={side}
          className="dock-target"
          data-side={side}
          data-current={side === current || undefined}
          role="button"
          aria-label={`Dock ${panelLabels[panel]} ${sideLabels[side].toLowerCase()}`}
          onDragOver={(event) => {
            if (!event.dataTransfer.types.includes(panelDragType)) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
          }}
          onDrop={(event) => {
            if (!event.dataTransfer.types.includes(panelDragType)) return;
            event.preventDefault();
            event.stopPropagation();
            onDock(side);
          }}
        >
          {sideLabels[side]}
        </div>
      ))}
    </div>
  );
}

/**
 * The keyboard way to arrange panels: one position choice per panel. Choices
 * apply at once; the caller owns showing the moved panel.
 */
export function ArrangePanelsDialog({
  onMove,
  onClose,
}: {
  onMove: (name: PanelName, side: PanelSide) => void;
  onClose: () => void;
}) {
  const dock = usePanelDock();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => element?.close();
  }, []);
  const changed = panelNames.some((name) => dock[name] !== defaultDock[name]);
  return (
    <dialog
      ref={dialog}
      role="dialog"
      aria-label="Arrange panels"
      className="shortcuts-dialog arrange-dialog"
      onClose={(event) => {
        // A development remount reopens the dialog before the first close
        // event arrives; only a dialog that is really closed reports it.
        if (!event.currentTarget.open) onClose();
      }}
    >
      <header>
        <b>Arrange panels</b>
        <button onClick={onClose}>Close</button>
      </header>
      <div className="arrange-body">
        <p>
          Choose the side each panel opens on. Panels that share a side take
          turns: the panel buttons on the left edge switch between them. You can
          also drag a panel button onto an edge of the window.
        </p>
        {panelNames.map((name) => (
          <label key={name}>
            <span>{panelLabels[name]}</span>
            <select
              aria-label={`${panelLabels[name]} position`}
              value={dock[name]}
              onChange={(event) =>
                onMove(name, event.target.value as PanelSide)
              }
            >
              {panelSides.map((side) => (
                <option key={side} value={side}>
                  {sideLabels[side]}
                </option>
              ))}
            </select>
          </label>
        ))}
        <button disabled={!changed} onClick={() => applyPanelDock(defaultDock)}>
          Reset to default
        </button>
      </div>
    </dialog>
  );
}
