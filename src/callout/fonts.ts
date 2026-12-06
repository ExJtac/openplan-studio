import type { Font } from "@pdf-lib/fontkit";
import { useEffect, useSyncExternalStore } from "react";

export type CalloutFonts = readonly [Font, Font];
type FontState =
  | { state: "idle" | "loading" }
  | { state: "error"; message: string }
  | { state: "ready"; fonts: CalloutFonts };

export const calloutFontFiles = [
  "NotoSans-Regular.ttf",
  "NotoSansSymbols-Regular.ttf",
] as const;
const listeners = new Set<() => void>();
let snapshot: FontState = { state: "idle" };
let pending: Promise<CalloutFonts> | undefined;
const fontError =
  "Callout fonts could not load. Retry from the Callout editor, or reinstall OpenPlan Studio if the error persists.";

function publish(next: FontState) {
  snapshot = next;
  for (const listener of listeners) listener();
}
export function calloutFontSnapshot() {
  return snapshot;
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function loadCalloutFonts(retry = false): Promise<CalloutFonts> {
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
    read(calloutFontFiles[0]),
    read(calloutFontFiles[1]),
  ])
    .then(([{ default: fontkit }, regular, symbols]) => {
      const fonts: CalloutFonts = [
        fontkit.create(regular),
        fontkit.create(symbols),
      ];
      if (
        !fonts[0].hasGlyphForCodePoint(0x41) ||
        !fonts[1].hasGlyphForCodePoint(0x2300)
      )
        throw new Error("Unexpected bundled Callout font coverage");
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

export function useCalloutFonts() {
  const state = useSyncExternalStore(
    subscribe,
    calloutFontSnapshot,
    calloutFontSnapshot,
  );
  useEffect(() => {
    void loadCalloutFonts().catch(() => {});
  }, []);
  return state;
}
