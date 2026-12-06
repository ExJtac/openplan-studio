import type { Page } from "@playwright/test";

export const calloutText: string;
export function expectCallout(page: Page): Promise<void>;
export function verifyCallout(
  page: Page,
  capture?: (stage: "overflow-dialog" | "authored") => Promise<unknown>,
  verifyBlockedExport?: boolean,
): Promise<Uint8Array>;
