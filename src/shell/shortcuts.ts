import type { Tool } from "../model";

/**
 * Tool chords use physical letter keys so Alt/Option combinations resolve the
 * same way on every platform keyboard layout.
 */
const toolChords: Partial<Record<Tool, string>> = {
  select: "V",
  hand: "Shift+V",
  "text-select": "Shift+T",
  line: "L",
  arrow: "A",
  rectangle: "R",
  ellipse: "E",
  arc: "Shift+C",
  cloud: "C",
  pen: "P",
  highlight: "H",
  text: "W",
  callout: "Q",
  "text-box": "T",
  image: "I",
  snapshot: "G",
  polygon: "Shift+P",
  path: "Shift+N",
  length: "Shift+Alt+L",
  polyline: "Shift+Alt+Q",
  area: "Shift+Alt+A",
  perimeter: "Shift+Alt+P",
  angle: "Shift+Alt+G",
  radius: "Shift+Alt+U",
  diameter: "Shift+Alt+D",
  count: "Shift+Alt+C",
  volume: "Shift+Alt+V",
};

const chordTools = new Map(
  Object.entries(toolChords).map(([tool, chord]) => [chord, tool as Tool]),
);

/** Left-panel tabs and docked panels, opened with Alt plus a letter. */
export const panelChords = {
  pages: "T",
  bookmarks: "B",
  layers: "Y",
  tools: "X",
  properties: "P",
  markups: "L",
} as const;
export type PanelName = keyof typeof panelChords;

const chordPanels = new Map<string, PanelName>(
  Object.entries(panelChords).map(([panel, letter]) => [
    letter,
    panel as PanelName,
  ]),
);

const apple =
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad/.test(navigator.platform);

/** Display text for a chord that uses the platform command key. */
export function commandChord(keys: string) {
  return `${apple ? "Cmd" : "Ctrl"}+${keys}`;
}

export function toolShortcut(tool: string): string | undefined {
  return toolChords[tool as Tool];
}

function letterOf(event: KeyboardEvent) {
  return /^Key([A-Z])$/.exec(event.code)?.[1];
}

export function toolForKey(event: KeyboardEvent): Tool | undefined {
  if (event.ctrlKey || event.metaKey) return undefined;
  const letter = letterOf(event);
  if (!letter) return undefined;
  return chordTools.get(
    (event.shiftKey ? "Shift+" : "") + (event.altKey ? "Alt+" : "") + letter,
  );
}

export function panelForKey(event: KeyboardEvent): PanelName | undefined {
  if (!event.altKey || event.shiftKey || event.ctrlKey || event.metaKey)
    return undefined;
  const letter = letterOf(event);
  return letter ? chordPanels.get(letter) : undefined;
}

export type ShortcutGroup = { title: string; rows: [string, string][] };

/** The chords this build really handles, for the Help reference. */
export function shortcutGroups(
  tools: readonly (readonly [string, string, unknown])[],
): ShortcutGroup[] {
  const toolRows = tools.flatMap(([id, name]): [string, string][] => {
    const chord = toolShortcut(id);
    return chord ? [[name, chord]] : [];
  });
  return [
    {
      title: "File and edit",
      rows: [
        ["Open", commandChord("O")],
        ["Save project", commandChord("S")],
        ["Undo", commandChord("Z")],
        ["Redo", commandChord("Shift+Z")],
        ["Cut / Copy / Paste", commandChord("X / C / V")],
        ["Duplicate", commandChord("D")],
        ["Select all", commandChord("A")],
        ["Group / Ungroup", commandChord("G / Shift+G")],
        ["Delete selection", "Delete"],
        ["Remove last vertex", "Backspace"],
        ["Finish shape", "Enter"],
        ["Cancel, back to Select", "Esc"],
        ["Tool Chest tools 1–9", "1–9"],
      ],
    },
    {
      title: "View and navigate",
      rows: [
        ["Actual size (100%)", commandChord("8")],
        ["Fit page", commandChord("9")],
        ["Fit width", commandChord("0")],
        ["Next / previous page", commandChord("Right / Left")],
        ["First / last page", "Home / End"],
        ["Previous / next view", "Alt+Left / Right"],
        ["Search", commandChord("F")],
        ["Pan temporarily", "Hold Space"],
        ["Show Grid", "Shift+F9"],
        ["Snap to Grid", commandChord("Shift+F9")],
        ["Snap to Content", commandChord("Shift+F8")],
        ["Snap to Markup", commandChord("Shift+F7")],
        ["Status bar", "F8"],
        ["Hide or show panels", "Shift+F4"],
      ],
    },
    {
      title: "Panels",
      rows: [
        ["Thumbnails", "Alt+T"],
        ["Bookmarks", "Alt+B"],
        ["Layers", "Alt+Y"],
        ["Tool Chest", "Alt+X"],
        ["Properties", "Alt+P"],
        ["Markups list", "Alt+L"],
      ],
    },
    { title: "Tools", rows: toolRows },
  ];
}
