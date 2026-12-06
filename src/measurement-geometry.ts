import type { Markup } from "./model";

export function enclosesMarkupArea(kind: Markup["kind"]) {
  return (
    kind === "area" ||
    kind === "volume" ||
    kind === "perimeter" ||
    kind === "polygon"
  );
}

export function closesMarkupPath(markup: Pick<Markup, "kind" | "wall">) {
  return (
    enclosesMarkupArea(markup.kind) ||
    (markup.kind === "wall-area" && markup.wall?.closed === true)
  );
}
