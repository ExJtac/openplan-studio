import {
  registerDrawings,
  type RegistrationSheet,
  type RegistrationOptions,
} from "./registration";
self.onmessage = (
  event: MessageEvent<{
    reference: RegistrationSheet;
    moving: RegistrationSheet;
    options: RegistrationOptions;
  }>,
) => {
  try {
    const result = registerDrawings(
      event.data.reference,
      event.data.moving,
      event.data.options,
      (message) => self.postMessage({ kind: "progress", message }),
    );
    self.postMessage({ kind: "complete", result });
  } catch (error) {
    self.postMessage({
      kind: "error",
      message: error instanceof Error ? error.message : String(error),
    });
  }
};
