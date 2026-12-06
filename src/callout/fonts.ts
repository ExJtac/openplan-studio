import type { Font } from "@pdf-lib/fontkit";
import { useEffect, useSyncExternalStore } from "react";

export type BoxedTextFonts = readonly [Font, Font];
type FontState =
  | { state: "idle" | "loading" }
  | { state: "error"; message: string }
  | { state: "ready"; fonts: BoxedTextFonts };

export const boxedTextFontFiles = [
  "NotoSans-Regular.ttf",
  "NotoSansSymbols-Regular.ttf",
] as const;
const listeners = new Set<() => void>();
let snapshot: FontState = { state: "idle" };
let pending: Promise<BoxedTextFonts> | undefined;
const fontError =
  "Text fonts could not load. Retry from the text editor, or reinstall OpenPlan Studio if the error persists.";

function publish(next: FontState) {
  snapshot = next;
  for (const listener of listeners) listener();
}
export function boxedTextFontSnapshot() {
  return snapshot;
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function loadBoxedTextFonts(retry = false): Promise<BoxedTextFonts> {
  if (snapshot.state === "ready") return Promise.resolve(snapshot.fonts);
  if (pending) return pending;
  if (snapshot.state === "error" && !retry)
    return Promise.reject(new Error(snapshot.message));
  const read = async (file: string) => {
    const response = await fetch(new URL(`fonts/${file}`, document.baseURI));
    if (!response.ok) throw new Error(`Missing bundled font ${file}`);
    return new Uint8Array(await response.arrayBuffer());
  };
  pending = Promise.all([
    import("@pdf-lib/fontkit"),
    read(boxedTextFontFiles[0]),
    read(boxedTextFontFiles[1]),
  ])
    .then(([{ default: fontkit }, regular, symbols]) => {
      const fonts: BoxedTextFonts = [
        fontkit.create(regular),
        fontkit.create(symbols),
      ];
      if (
        !fonts[0].hasGlyphForCodePoint(0x41) ||
        !fonts[1].hasGlyphForCodePoint(0x2300)
      )
        throw new Error("Unexpected bundled text font coverage");
      publish({ state: "ready", fonts });
      return fonts;
    })
    .catch(() => {
      publish({ state: "error", message: fontError });
      throw new Error(fontError);
    })
    .finally(() => {
      pending = undefined;
    });
  publish({ state: "loading" });
  return pending;
}

export function useBoxedTextFonts() {
  const state = useSyncExternalStore(
    subscribe,
    boxedTextFontSnapshot,
    boxedTextFontSnapshot,
  );
  useEffect(() => {
    void loadBoxedTextFonts().catch(() => {});
  }, []);
  return state;
}
