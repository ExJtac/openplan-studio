import type { Page } from "@playwright/test";

export function expectWallArea(
  page: Page,
  total?: string,
  closed?: boolean,
): Promise<void>;
export function verifyWallArea(
  page: Page,
  options?: {
    capture?: (stage: "dialog" | "summary") => Promise<unknown>;
    nativeEdit?: (command: "undo" | "redo") => Promise<unknown>;
    inspectExcluded?: () => Promise<unknown>;
  },
): Promise<Uint8Array>;
