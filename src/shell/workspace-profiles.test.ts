import { describe, expect, it } from "vitest";
import { defaultListView } from "../markups-list/list-view";
import { defaultDock, defaultShown } from "./panel-dock";
import {
  createPanelSizeStore,
  defaultPanelSizes,
  panelLimits,
  panelSizesKey,
} from "./panel-sizes";
import {
  createProfileStore,
  maximumProfileName,
  maximumProfiles,
  parseProfiles,
  profileName,
  profilesKey,
  removeProfile,
  saveProfile,
  type WorkspaceLayout,
} from "./workspace-profiles";

const layout: WorkspaceLayout = {
  panels: { left: true, right: false, markups: true, status: false },
  dock: { ...defaultDock, layers: "right", markups: "left" },
  shown: { left: "markups", right: "layers", bottom: "markups" },
  sizes: { left: 260, right: 300, bottom: 150 },
  list: {
    hidden: ["author", "layer"],
    sort: { column: "page", descending: true },
  },
};
const memory = (initial: Record<string, string> = {}) => {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
};

describe("workspace profiles", () => {
  it("normalizes names and treats letter case as the same profile", () => {
    expect(profileName("  Take \t off  ")).toBe("Take off");
    expect(profileName("   ")).toBe("");
    expect(profileName("x".repeat(60))).toHaveLength(maximumProfileName);

    const first = saveProfile([], " Takeoff ", layout);
    if ("error" in first) throw new Error(first.error);
    expect(first).toMatchObject({ name: "Takeoff", replaced: false });
    const second = saveProfile(first.profiles, "TAKEOFF", {
      ...layout,
      shown: defaultShown,
    });
    if ("error" in second) throw new Error(second.error);
    expect(second.replaced).toBe(true);
    expect(second.profiles).toEqual([
      { name: "TAKEOFF", ...layout, shown: defaultShown },
    ]);
    expect(removeProfile(second.profiles, "takeoff")).toEqual([]);
  });

  it("rejects an empty name, an invalid layout and more than the limit", () => {
    expect(saveProfile([], "  ", layout)).toEqual({
      error: "Enter a name for the profile.",
    });
    expect(
      saveProfile([], "Bad", {
        ...layout,
        dock: { ...defaultDock, layers: "top" as never },
      }),
    ).toEqual({ error: "This layout cannot be saved." });
    expect(
      saveProfile([], "Bad", {
        ...layout,
        shown: { ...defaultShown, left: "nowhere" as never },
      }),
    ).toEqual({ error: "This layout cannot be saved." });
    let profiles = [] as ReturnType<typeof parseProfiles>;
    for (let i = 0; i < maximumProfiles; i++) {
      const result = saveProfile(profiles, `Profile ${i}`, layout);
      if ("error" in result) throw new Error(result.error);
      profiles = result.profiles;
    }
    expect(saveProfile(profiles, "One more", layout)).toHaveProperty("error");
    // Replacing an existing profile is still allowed at the limit.
    expect(saveProfile(profiles, "profile 3", layout)).toHaveProperty(
      "replaced",
      true,
    );
  });

  it("keeps saved sizes inside the panel limits and skips malformed entries", () => {
    const stored = JSON.stringify([
      { name: "Wide", ...layout, sizes: { left: 9000, right: 1, bottom: 150 } },
      { name: "wide", ...layout },
      { name: "No sizes", ...layout, sizes: { left: 200 } },
      {
        name: "Bad column",
        ...layout,
        list: { hidden: ["price"], sort: null },
      },
      { name: "Bad panels", ...layout, panels: { left: 1 } },
      { name: "Bad dock", ...layout, dock: { pages: "left" } },
      { name: 7, ...layout },
      null,
      { name: "Plain", ...layout, list: defaultListView },
    ]);
    expect(parseProfiles(stored)).toEqual([
      {
        name: "Wide",
        ...layout,
        sizes: {
          left: panelLimits.left.max,
          right: panelLimits.right.min,
          bottom: 150,
        },
      },
      { name: "Plain", ...layout, list: defaultListView },
    ]);
    // A profile saved before panels could move names only the left tab.
    const { dock: _dock, shown: _shown, ...earlier } = layout;
    expect(
      parseProfiles(
        JSON.stringify([
          { name: "Earlier", ...earlier, tab: "tools" },
          { name: "No tab", ...earlier },
        ]),
      ),
    ).toEqual([
      {
        name: "Earlier",
        ...earlier,
        dock: defaultDock,
        shown: { ...defaultShown, left: "tools" },
      },
    ]);
    expect(parseProfiles("{broken")).toEqual([]);
    expect(parseProfiles('{"name":"x"}')).toEqual([]);
    expect(parseProfiles(null)).toEqual([]);
  });

  it("shares one persisted list and reports a write that did not reach storage", () => {
    const storage = memory();
    const store = createProfileStore(() => storage);
    let notified = 0;
    const stop = store.subscribe(() => notified++);
    expect(store.get()).toEqual([]);
    expect(store.save("Review", layout)).toEqual({
      name: "Review",
      replaced: false,
      stored: true,
    });
    expect(notified).toBe(1);
    expect(createProfileStore(() => storage).get()).toEqual([
      { name: "Review", ...layout },
    ]);
    expect(store.save("", layout)).toHaveProperty("error");
    expect(notified).toBe(1);
    store.remove("missing");
    expect(notified).toBe(1);
    store.remove("review");
    expect(notified).toBe(2);
    expect(JSON.parse(storage.values.get(profilesKey)!)).toEqual([]);
    stop();

    const failing = createProfileStore(() => ({
      getItem: () => null,
      setItem: () => {
        throw new Error("quota");
      },
    }));
    expect(failing.save("Session", layout)).toMatchObject({ stored: false });
    expect(failing.get()).toHaveLength(1);
  });
});

describe("panel sizes applied from a profile", () => {
  it("replaces every size at once, clamps them and ignores a malformed record", () => {
    const storage = memory();
    const store = createPanelSizeStore(() => storage);
    let notified = 0;
    store.subscribe(() => notified++);
    store.replace({ left: 260, right: 9000, bottom: 150 });
    expect(store.get()).toEqual({
      left: 260,
      right: panelLimits.right.max,
      bottom: 150,
    });
    expect(notified).toBe(1);
    expect(JSON.parse(storage.values.get(panelSizesKey)!)).toEqual(store.get());
    store.replace(store.get());
    store.replace({ left: Number.NaN } as never);
    expect(notified).toBe(1);
    store.replace(defaultPanelSizes);
    expect(store.get()).toEqual(defaultPanelSizes);
  });
});
