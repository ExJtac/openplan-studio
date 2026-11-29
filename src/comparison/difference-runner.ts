import type {
  DifferenceSource,
  DifferenceSettings,
  DifferenceResult,
} from "./difference";

export function analyzeDifferences(
  sources: [DifferenceSource, DifferenceSource],
  settings: DifferenceSettings,
  signal: AbortSignal,
  progress: (message: string) => void,
): Promise<DifferenceResult> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const worker = new Worker(
      new URL("./difference.worker.ts", import.meta.url),
      { type: "module" },
    );
    const cleanup = () => {
      worker.terminate();
      signal.removeEventListener("abort", abort);
    };
    const abort = () => {
      cleanup();
      reject(new DOMException("Difference analysis canceled.", "AbortError"));
    };
    signal.addEventListener("abort", abort, { once: true });
    worker.onmessage = (
      event: MessageEvent<
        | { kind: "progress" | "error"; message: string }
        | { kind: "complete"; result: DifferenceResult }
      >,
    ) => {
      if (event.data.kind === "progress") progress(event.data.message);
      else if (event.data.kind === "complete") {
        cleanup();
        resolve(event.data.result);
      } else {
        cleanup();
        reject(new Error(event.data.message));
      }
    };
    worker.onerror = (event) => {
      cleanup();
      reject(new Error(event.message || "Difference worker failed to start."));
    };
    worker.onmessageerror = () => {
      cleanup();
      reject(new Error("Difference results could not be read."));
    };
    try {
      worker.postMessage({ sources, settings });
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}
