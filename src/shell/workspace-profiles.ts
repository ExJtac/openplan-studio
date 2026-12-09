import { listViewFrom, type ListView } from "../markups-list/list-view";
import {
  defaultDock,
  defaultShown,
  dockFrom,
  shownFrom,
  type PanelDock,
  type ShownPanels,
} from "./panel-dock";
import { panelSizesFrom, type PanelSizes } from "./panel-sizes";

/** Profiles saved before panels could move name only the open left tab. */
const leftTabs = ["pages", "bookmarks", "layers", "tools"] as const;
type LeftTab = (typeof leftTabs)[number];
export const panelFlags = ["left", "right", "markups", "status"] as const;
export type PanelVisibility = Record<(typeof panelFlags)[number], boolean>;

/**
 * The parts of the workspace a profile keeps: which sides are open, where each
 * panel is docked, the panel each side shows, panel sizes and the Markups list
 * presentation. It is workspace view state: never part of a project, a
 * document session or editing undo.
 */
export type WorkspaceLayout = {
  panels: PanelVisibility;
  dock: PanelDock;
  shown: ShownPanels;
  sizes: PanelSizes;
  list: ListView;
};
export type WorkspaceProfile = WorkspaceLayout & { name: string };

export const profilesKey = "openplan.workspace-profiles.v1";
export const maximumProfiles = 24;
export const maximumProfileName = 40;

/** The stored form of a typed name: single spaces, trimmed, bounded length. */
export function profileName(input: string): string {
  return input.replace(/\s+/g, " ").trim().slice(0, maximumProfileName).trim();
}
/** Names differing only by letter case address the same profile. */
const sameName = (a: string, b: string) =>
  a.toLocaleLowerCase() === b.toLocaleLowerCase();

function layoutFrom(value: unknown): WorkspaceLayout | null {
  if (!value || typeof value !== "object") return null;
  const { panels, tab, dock, shown, sizes, list } = value as Record<
    string,
    unknown
  >;
  if (!panels || typeof panels !== "object") return null;
  const flags = panels as Record<string, unknown>;
  if (!panelFlags.every((flag) => typeof flags[flag] === "boolean"))
    return null;
  // An earlier profile has no dock: every panel was on its default side.
  const validDock = dock === undefined ? defaultDock : dockFrom(dock);
  const validShown =
    shown !== undefined
      ? shownFrom(shown)
      : leftTabs.includes(tab as LeftTab)
        ? { ...defaultShown, left: tab as LeftTab }
        : null;
  const validSizes = panelSizesFrom(sizes),
    validList = listViewFrom(list);
  if (!validDock || !validShown || !validSizes || !validList) return null;
  return {
    panels: {
      left: flags.left as boolean,
      right: flags.right as boolean,
      markups: flags.markups as boolean,
      status: flags.status as boolean,
    },
    dock: validDock,
    shown: validShown,
    sizes: validSizes,
    list: validList,
  };
}

/**
 * Reads stored profiles. A malformed entry is skipped rather than applied, and
 * a later entry never replaces an earlier one of the same name.
 */
export function parseProfiles(raw: string | null): WorkspaceProfile[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    const profiles: WorkspaceProfile[] = [];
    for (const item of value) {
      if (profiles.length === maximumProfiles) break;
      const layout = layoutFrom(item);
      const name: unknown = (item as { name?: unknown } | null)?.name;
      if (!layout || typeof name !== "string") continue;
      const stored = profileName(name);
      if (!stored || profiles.some((p) => sameName(p.name, stored))) continue;
      profiles.push({ name: stored, ...layout });
    }
    return profiles;
  } catch {
    return [];
  }
}

export type SaveResult =
  | { profiles: WorkspaceProfile[]; name: string; replaced: boolean }
  | { error: string };

/** Adds a profile, or replaces the one already saved under the same name. */
export function saveProfile(
  profiles: WorkspaceProfile[],
  input: string,
  layout: WorkspaceLayout,
): SaveResult {
  const name = profileName(input);
  if (!name) return { error: "Enter a name for the profile." };
  const valid = layoutFrom(layout);
  if (!valid) return { error: "This layout cannot be saved." };
  const index = profiles.findIndex((p) => sameName(p.name, name));
  if (index < 0 && profiles.length >= maximumProfiles)
    return {
      error: `At most ${maximumProfiles} profiles are kept. Delete one first.`,
    };
  const profile = { name, ...valid };
  return {
    name,
    replaced: index >= 0,
    profiles:
      index < 0
        ? [...profiles, profile]
        : profiles.map((p, i) => (i === index ? profile : p)),
  };
}

export function removeProfile(
  profiles: WorkspaceProfile[],
  name: string,
): WorkspaceProfile[] {
  return profiles.filter((p) => !sameName(p.name, name));
}

type ProfileStorage = Pick<Storage, "getItem" | "setItem">;

/**
 * One shared list for every open document. A failed write keeps the profile
 * for this session and reports that it will not survive a restart.
 */
export function createProfileStore(storage: () => ProfileStorage | undefined) {
  let profiles: WorkspaceProfile[] | undefined;
  const listeners = new Set<() => void>();
  const get = () => {
    if (!profiles) {
      try {
        profiles = parseProfiles(storage()?.getItem(profilesKey) ?? null);
      } catch {
        profiles = [];
      }
    }
    return profiles;
  };
  /** Returns whether the list reached storage. */
  const commit = (next: WorkspaceProfile[]) => {
    profiles = next;
    let stored = true;
    try {
      const target = storage();
      if (target) target.setItem(profilesKey, JSON.stringify(next));
      else stored = false;
    } catch {
      stored = false;
    }
    for (const listener of listeners) listener();
    return stored;
  };
  return {
    get,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    save(
      input: string,
      layout: WorkspaceLayout,
    ):
      { error: string } | { name: string; replaced: boolean; stored: boolean } {
      const result = saveProfile(get(), input, layout);
      if ("error" in result) return result;
      return {
        name: result.name,
        replaced: result.replaced,
        stored: commit(result.profiles),
      };
    },
    remove(name: string) {
      const next = removeProfile(get(), name);
      if (next.length !== get().length) commit(next);
    },
  };
}
