/** One lifecycle owner for cancellable, read-only comparison workers. */
export function runAnalysis<Input, Output>(
  createWorker: () => Worker,
  input: Input,
  signal: AbortSignal,
  progress: (message: string) => void,
): Promise<Output> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const worker = createWorker();
    const cleanup = () => {
      worker.terminate();
      signal.removeEventListener("abort", abort);
    };
    const abort = () => {
      cleanup();
      reject(new DOMException("Analysis canceled.", "AbortError"));
    };
    signal.addEventListener("abort", abort, { once: true });
    worker.onmessage = (
      event: MessageEvent<
        | { kind: "progress" | "error"; message: string }
        | { kind: "complete"; result: Output }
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
      reject(new Error(event.message || "Analysis worker failed to start."));
    };
    worker.onmessageerror = () => {
      cleanup();
      reject(new Error("Analysis results could not be read."));
    };
    try {
      worker.postMessage(input);
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}
