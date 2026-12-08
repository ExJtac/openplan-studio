/** Workspace panels whose size the user can change. */
export const panelSides = ["left", "right", "bottom"] as const;
export type PanelSide = (typeof panelSides)[number];
/** CSS pixels: a width for the side panels, a height for the bottom panel. */
export type PanelSizes = Record<PanelSide, number>;

export const panelSizesKey = "openplan.panel-sizes.v1";
export const panelStep = 16;
/**
 * The smallest drawing area a resize leaves beside or above a panel. The height
 * is the workbench's own CSS minimum, so a taller list cannot push the status
 * bar out of the window.
 */
export const minimumDrawing = { width: 320, height: 270 };
export const panelLimits: Record<
  PanelSide,
  { min: number; max: number; initial: number }
> = {
  left: { min: 160, max: 420, initial: 197 },
  right: { min: 200, max: 480, initial: 240 },
  bottom: { min: 120, max: 520, initial: 198 },
};
export const defaultPanelSizes: PanelSizes = {
  left: panelLimits.left.initial,
  right: panelLimits.right.initial,
  bottom: panelLimits.bottom.initial,
};

/**
 * Keeps a size inside its panel's limits. `room` is the largest size the
 * current window leaves for the panel; the minimum wins when they conflict so a
 * panel never collapses to nothing.
 */
export function clampPanelSize(
  side: PanelSide,
  size: number,
  room = Infinity,
): number {
  const { min, max, initial } = panelLimits[side];
  if (!Number.isFinite(size)) return initial;
  return Math.round(Math.max(min, Math.min(size, max, room)));
}

/** A well-formed size record with each size inside its limits, or null. */
export function panelSizesFrom(value: unknown): PanelSizes | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const sizes = { ...defaultPanelSizes };
  for (const side of panelSides) {
    const size = record[side];
    if (typeof size !== "number" || !Number.isFinite(size)) return null;
    sizes[side] = clampPanelSize(side, size);
  }
  return sizes;
}

/** Accepts only a well-formed stored record; anything else yields defaults. */
export function parsePanelSizes(raw: string | null): PanelSizes {
  if (!raw) return defaultPanelSizes;
  try {
    return panelSizesFrom(JSON.parse(raw)) ?? defaultPanelSizes;
  } catch {
    return defaultPanelSizes;
  }
}

/**
 * The size a key press asks for, or null when the key does not resize. Arrow
 * keys follow the direction the panel edge moves on screen.
 */
export function panelKeySize(
  side: PanelSide,
  key: string,
  current: number,
  room = Infinity,
): number | null {
  const grow =
    side === "left" ? "ArrowRight" : side === "right" ? "ArrowLeft" : "ArrowUp";
  const shrink =
    side === "left"
      ? "ArrowLeft"
      : side === "right"
        ? "ArrowRight"
        : "ArrowDown";
  if (key === grow) return clampPanelSize(side, current + panelStep, room);
  if (key === shrink) return clampPanelSize(side, current - panelStep, room);
  if (key === "Home") return panelLimits[side].min;
  if (key === "End") return clampPanelSize(side, panelLimits[side].max, room);
  return null;
}

type SizeStorage = Pick<Storage, "getItem" | "setItem">;

/**
 * One shared record for every open document, so panels keep their size when the
 * active document changes. It is workspace view state: never part of a project,
 * a document session or editing undo.
 */
export function createPanelSizeStore(storage: () => SizeStorage | undefined) {
  let sizes: PanelSizes | undefined;
  const listeners = new Set<() => void>();
  const get = () => {
    if (!sizes) {
      try {
        sizes = parsePanelSizes(storage()?.getItem(panelSizesKey) ?? null);
      } catch {
        sizes = defaultPanelSizes;
      }
    }
    return sizes;
  };
  const commit = (next: PanelSizes) => {
    sizes = next;
    try {
      storage()?.setItem(panelSizesKey, JSON.stringify(sizes));
    } catch {
      // Private browsing or a full quota must not break resizing.
    }
    for (const listener of listeners) listener();
  };
  return {
    get,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    set(side: PanelSide, size: number) {
      const next = clampPanelSize(side, size);
      if (next !== get()[side]) commit({ ...get(), [side]: next });
    },
    /** Sets every size at once, as applying a saved workspace profile does. */
    replace(next: PanelSizes) {
      const valid = panelSizesFrom(next);
      if (valid && panelSides.some((side) => valid[side] !== get()[side]))
        commit(valid);
    },
  };
}
