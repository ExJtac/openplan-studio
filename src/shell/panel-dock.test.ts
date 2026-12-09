import { describe, expect, it } from "vitest";
import {
  activePanels,
  createDockStore,
  defaultDock,
  defaultShown,
  dockedPanels,
  dockFrom,
  dockKey,
  panelNames,
  parseDock,
  shownFrom,
} from "./panel-dock";

const memory = (initial?: string) => {
  const values = new Map<string, string>();
  if (initial !== undefined) values.set(dockKey, initial);
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
};

describe("panel dock", () => {
  it("lists the panels of a side in rail order", () => {
    expect(panelNames).toEqual([
      "pages",
      "bookmarks",
      "layers",
      "tools",
      "properties",
      "markups",
    ]);
    expect(dockedPanels(defaultDock, "left")).toEqual([
      "pages",
      "bookmarks",
      "layers",
      "tools",
    ]);
    const moved = { ...defaultDock, markups: "right", pages: "right" } as const;
    expect(dockedPanels(moved, "right")).toEqual([
      "pages",
      "properties",
      "markups",
    ]);
    expect(dockedPanels(moved, "bottom")).toEqual([]);
  });

  it("shows the preferred panel only while it is docked to that side", () => {
    expect(activePanels(defaultDock, defaultShown)).toEqual(defaultShown);
    expect(
      activePanels(defaultDock, { ...defaultShown, left: "layers" }).left,
    ).toBe("layers");
    // The preferred left panel moved away: the first remaining one shows.
    const moved = {
      ...defaultDock,
      pages: "bottom",
      markups: "right",
    } as const;
    expect(activePanels(moved, defaultShown)).toEqual({
      left: "bookmarks",
      right: "properties",
      bottom: "pages",
    });
    const emptied = { ...defaultDock, properties: "left" } as const;
    expect(activePanels(emptied, defaultShown).right).toBeUndefined();
  });

  it("accepts only complete records with known sides and panels", () => {
    expect(dockFrom({ ...defaultDock, tools: "bottom" })).toEqual({
      ...defaultDock,
      tools: "bottom",
    });
    expect(dockFrom({ ...defaultDock, tools: "top" })).toBeNull();
    expect(dockFrom({ pages: "left" })).toBeNull();
    expect(dockFrom(null)).toBeNull();
    expect(
      shownFrom({ left: "tools", right: "markups", bottom: "pages" }),
    ).toEqual({ left: "tools", right: "markups", bottom: "pages" });
    expect(shownFrom({ ...defaultShown, left: "nowhere" })).toBeNull();
    expect(shownFrom({ left: "pages" })).toBeNull();
    expect(parseDock("{broken")).toBe(defaultDock);
    expect(parseDock('{"pages":"left"}')).toBe(defaultDock);
    expect(parseDock(null)).toBe(defaultDock);
  });

  it("shares one persisted arrangement and notifies only on a real change", () => {
    const storage = memory();
    const store = createDockStore(() => storage);
    let notified = 0;
    const stop = store.subscribe(() => notified++);
    expect(store.get()).toBe(defaultDock);
    store.move("layers", "right");
    expect(store.get()).toEqual({ ...defaultDock, layers: "right" });
    expect(notified).toBe(1);
    expect(createDockStore(() => storage).get()).toEqual(store.get());
    store.move("layers", "right");
    store.move("layers", "top" as never);
    store.move("nowhere" as never, "left");
    store.replace({ pages: "left" } as never);
    expect(notified).toBe(1);
    store.replace(defaultDock);
    expect(store.get()).toEqual(defaultDock);
    expect(notified).toBe(2);
    expect(JSON.parse(storage.values.get(dockKey)!)).toEqual(defaultDock);
    stop();
  });

  it("keeps working when storage is unreadable or refuses a write", () => {
    const failing = createDockStore(() => ({
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("quota");
      },
    }));
    expect(failing.get()).toBe(defaultDock);
    failing.move("markups", "left");
    expect(failing.get().markups).toBe("left");
    expect(createDockStore(() => memory("[1,2]")).get()).toBe(defaultDock);
  });
});
