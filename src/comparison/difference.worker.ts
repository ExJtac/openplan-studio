import {
  compareDrawings,
  type DifferenceSource,
  type DifferenceSettings,
} from "./difference";
self.onmessage = (
  event: MessageEvent<{
    sources: [DifferenceSource, DifferenceSource];
    settings: DifferenceSettings;
  }>,
) => {
  try {
    const result = compareDrawings(
      event.data.sources,
      event.data.settings,
      (message) => self.postMessage({ kind: "progress", message }),
    );
    self.postMessage(
      { kind: "complete", result },
      { transfer: [result.regions.buffer] },
    );
  } catch (error) {
    self.postMessage({
      kind: "error",
      message: error instanceof Error ? error.message : String(error),
    });
  }
};
