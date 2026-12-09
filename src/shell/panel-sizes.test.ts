import { describe, expect, it } from "vitest";
import {
  clampPanelSize,
  createPanelSizeStore,
  defaultPanelSizes,
  panelKeySize,
  panelLimits,
  panelSizesKey,
  panelStep,
  parsePanelSizes,
} from "./panel-sizes";

const memory = (initial?: string) => {
  const values = new Map<string, string>();
  if (initial !== undefined) values.set(panelSizesKey, initial);
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
};

describe("panel sizes", () => {
  it("keeps sizes inside the panel limits and the room the window leaves", () => {
    expect(clampPanelSize("left", 10)).toBe(panelLimits.left.min);
    expect(clampPanelSize("left", 9000)).toBe(panelLimits.left.max);
    expect(clampPanelSize("right", 400, 310.4)).toBe(310);
    // A cramped window never collapses the panel below its minimum.
    expect(clampPanelSize("right", 400, 50)).toBe(panelLimits.right.min);
    expect(clampPanelSize("bottom", Number.NaN)).toBe(
      panelLimits.bottom.initial,
    );
  });

  it("restores only a complete, numeric stored record", () => {
    expect(parsePanelSizes(null)).toEqual(defaultPanelSizes);
    expect(parsePanelSizes("{")).toEqual(defaultPanelSizes);
    expect(parsePanelSizes('{"left":300}')).toEqual(defaultPanelSizes);
    expect(parsePanelSizes('{"left":"300","right":300,"bottom":300}')).toEqual(
      defaultPanelSizes,
    );
    expect(parsePanelSizes('{"left":300,"right":9999,"bottom":1}')).toEqual({
      left: 300,
      right: panelLimits.right.max,
      bottom: panelLimits.bottom.min,
    });
  });

  it("maps keys to the direction each panel edge moves", () => {
    expect(panelKeySize("left", "ArrowRight", 200)).toBe(200 + panelStep);
    expect(panelKeySize("left", "ArrowLeft", 200)).toBe(200 - panelStep);
    expect(panelKeySize("right", "ArrowLeft", 240)).toBe(240 + panelStep);
    expect(panelKeySize("right", "ArrowRight", 240)).toBe(240 - panelStep);
    expect(panelKeySize("bottom", "ArrowUp", 198)).toBe(198 + panelStep);
    expect(panelKeySize("bottom", "ArrowDown", 198)).toBe(198 - panelStep);
    expect(panelKeySize("left", "Home", 300)).toBe(panelLimits.left.min);
    expect(panelKeySize("left", "End", 300, 350)).toBe(350);
    expect(panelKeySize("left", "ArrowUp", 300)).toBeNull();
    expect(panelKeySize("bottom", "a", 300)).toBeNull();
  });

  it("shares one persisted record between subscribers", () => {
    const storage = memory('{"left":300,"right":260,"bottom":220}');
    const store = createPanelSizeStore(() => storage);
    let calls = 0;
    const stop = store.subscribe(() => calls++);
    expect(store.get().left).toBe(300);
    store.set("left", 316);
    store.set("left", 316);
    expect(calls).toBe(1);
    expect(store.get()).toEqual({ left: 316, right: 260, bottom: 220 });
    expect(JSON.parse(storage.values.get(panelSizesKey)!)).toEqual(store.get());
    stop();
    store.set("bottom", 9999);
    expect(calls).toBe(1);
    expect(store.get().bottom).toBe(panelLimits.bottom.max);
  });

  it("stays usable when storage is unavailable", () => {
    const store = createPanelSizeStore(() => {
      throw new Error("blocked");
    });
    expect(store.get()).toEqual(defaultPanelSizes);
    store.set("right", 300);
    expect(store.get().right).toBe(300);
  });
});
