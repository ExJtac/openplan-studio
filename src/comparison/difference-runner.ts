import { runAnalysis } from "./analysis-worker";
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
  return runAnalysis(
    () =>
      new Worker(new URL("./difference.worker.ts", import.meta.url), {
        type: "module",
      }),
    { sources, settings },
    signal,
    progress,
  );
}
