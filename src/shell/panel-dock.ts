import { panelSides, type PanelSide } from "./panel-sizes";
import { panelChords, type PanelName } from "./shortcuts";

/** Every workspace panel, in the order the access rail lists them. */
export const panelNames = Object.keys(panelChords) as PanelName[];
/** Which side of the workspace each panel is docked to. */
export type PanelDock = Record<PanelName, PanelSide>;
/** The panel each side prefers to show when several are docked to it. */
export type ShownPanels = Record<PanelSide, PanelName>;

export const defaultDock: PanelDock = {
  pages: "left",
  bookmarks: "left",
  layers: "left",
  tools: "left",
  properties: "right",
  markups: "bottom",
};
export const defaultShown: ShownPanels = {
  left: "pages",
  right: "properties",
  bottom: "markups",
};
export const panelLabels: Record<PanelName, string> = {
  pages: "Sheets",
  bookmarks: "Bookmarks",
  layers: "Layers",
  tools: "Tool Chest",
  properties: "Properties",
  markups: "Markups List",
};
export const sideLabels: Record<PanelSide, string> = {
  left: "Left",
  right: "Right",
  bottom: "Bottom",
};
export const dockKey = "openplan.panel-dock.v1";

const isSide = (value: unknown): value is PanelSide =>
  panelSides.includes(value as PanelSide);
const isPanel = (value: unknown): value is PanelName =>
  panelNames.includes(value as PanelName);

/** A well-formed dock record naming a side for every panel, or null. */
export function dockFrom(value: unknown): PanelDock | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const dock = { ...defaultDock };
  for (const name of panelNames) {
    const side = record[name];
    if (!isSide(side)) return null;
    dock[name] = side;
  }
  return dock;
}

/** A well-formed record naming a panel for every side, or null. */
export function shownFrom(value: unknown): ShownPanels | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const shown = { ...defaultShown };
  for (const side of panelSides) {
    const name = record[side];
    if (!isPanel(name)) return null;
    shown[side] = name;
  }
  return shown;
}

/** Accepts only a well-formed stored record; anything else yields defaults. */
export function parseDock(raw: string | null): PanelDock {
  if (!raw) return defaultDock;
  try {
    return dockFrom(JSON.parse(raw)) ?? defaultDock;
  } catch {
    return defaultDock;
  }
}

/** The panels docked to a side, in rail order. */
export const dockedPanels = (dock: PanelDock, side: PanelSide): PanelName[] =>
  panelNames.filter((name) => dock[name] === side);

/**
 * The panel each side shows: its preferred panel while that is still docked
 * there, otherwise the first panel docked to it. A side with no panels shows
 * nothing.
 */
export function activePanels(
  dock: PanelDock,
  shown: ShownPanels,
): Record<PanelSide, PanelName | undefined> {
  const pick = (side: PanelSide) =>
    dock[shown[side]] === side ? shown[side] : dockedPanels(dock, side)[0];
  return { left: pick("left"), right: pick("right"), bottom: pick("bottom") };
}

const sameDock = (a: PanelDock, b: PanelDock) =>
  panelNames.every((name) => a[name] === b[name]);

type DockStorage = Pick<Storage, "getItem" | "setItem">;

/**
 * One shared arrangement for every open document, so a panel stays where it
 * was put when the active document changes. It is workspace view state: never
 * part of a project, a document session or editing undo.
 */
export function createDockStore(storage: () => DockStorage | undefined) {
  let dock: PanelDock | undefined;
  const listeners = new Set<() => void>();
  const get = () => {
    if (!dock) {
      try {
        dock = parseDock(storage()?.getItem(dockKey) ?? null);
      } catch {
        dock = defaultDock;
      }
    }
    return dock;
  };
  const commit = (next: PanelDock) => {
    if (sameDock(next, get())) return;
    dock = next;
    try {
      storage()?.setItem(dockKey, JSON.stringify(next));
    } catch {
      // Private browsing or a full quota must not break arranging panels.
    }
    for (const listener of listeners) listener();
  };
  return {
    get,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    move(name: PanelName, side: PanelSide) {
      if (isPanel(name) && isSide(side)) commit({ ...get(), [name]: side });
    },
    /** Sets every position at once, as applying a workspace profile does. */
    replace(next: PanelDock) {
      const valid = dockFrom(next);
      if (valid) commit(valid);
    },
  };
}
