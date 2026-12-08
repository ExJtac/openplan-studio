import { expect, test } from "vitest";
import {
  panelChords,
  panelForKey,
  shortcutGroups,
  toolForKey,
  toolShortcut,
} from "./shortcuts";

function key(code: string, modifiers: Partial<KeyboardEvent> = {}) {
  return {
    code,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    ...modifiers,
  } as KeyboardEvent;
}

test("tool chords resolve by physical key and yield to command chords", () => {
  expect(toolForKey(key("KeyV"))).toBe("select");
  expect(toolForKey(key("KeyV", { shiftKey: true }))).toBe("hand");
  expect(toolForKey(key("KeyH"))).toBe("highlight");
  expect(toolForKey(key("KeyL"))).toBe("line");
  expect(toolForKey(key("KeyL", { shiftKey: true, altKey: true }))).toBe(
    "length",
  );
  expect(toolForKey(key("KeyV", { shiftKey: true, altKey: true }))).toBe(
    "volume",
  );
  expect(toolForKey(key("KeyV", { metaKey: true }))).toBeUndefined();
  expect(toolForKey(key("KeyC", { ctrlKey: true }))).toBeUndefined();
  expect(toolForKey(key("Digit1"))).toBeUndefined();
  expect(toolForKey(key("KeyZ"))).toBeUndefined();
});

test("every tool chord resolves back to its own tool", () => {
  const chorded = [
    "select",
    "hand",
    "text-select",
    "line",
    "arrow",
    "rectangle",
    "ellipse",
    "arc",
    "cloud",
    "pen",
    "highlight",
    "text",
    "callout",
    "text-box",
    "image",
    "snapshot",
    "polygon",
    "path",
    "length",
    "polyline",
    "area",
    "perimeter",
    "angle",
    "radius",
    "diameter",
    "count",
    "volume",
  ];
  for (const tool of chorded) {
    const parts = toolShortcut(tool)!.split("+");
    const event = key(`Key${parts.at(-1)}`, {
      shiftKey: parts.includes("Shift"),
      altKey: parts.includes("Alt"),
    });
    expect(toolForKey(event), tool).toBe(tool);
  }
  expect(toolShortcut("wall-area")).toBeUndefined();
  expect(toolShortcut("not-a-tool")).toBeUndefined();
});

test("panel chords need Alt alone and never collide with tool chords", () => {
  for (const [panel, letter] of Object.entries(panelChords)) {
    const event = key(`Key${letter}`, { altKey: true });
    expect(panelForKey(event)).toBe(panel);
    expect(toolForKey(event)).toBeUndefined();
  }
  expect(panelForKey(key("KeyL"))).toBeUndefined();
  expect(
    panelForKey(key("KeyL", { altKey: true, shiftKey: true })),
  ).toBeUndefined();
  expect(
    panelForKey(key("KeyL", { altKey: true, ctrlKey: true })),
  ).toBeUndefined();
});

test("the shortcut reference lists only tools that have a chord", () => {
  const groups = shortcutGroups([
    ["select", "Select", null],
    ["highlight", "Highlight", null],
    ["wall-area", "Wall area", null],
  ]);
  expect(groups.at(-1)).toEqual({
    title: "Tools",
    rows: [
      ["Select", "V"],
      ["Highlight", "H"],
    ],
  });
});
