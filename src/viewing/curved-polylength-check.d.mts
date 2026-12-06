import type { Page } from "@playwright/test";

export function expectCurvedPolylength(page: Page): Promise<void>;
export function verifyCurvedPolylength(
  page: Page,
  capture?: (stage: "draft" | "properties") => Promise<unknown>,
): Promise<Uint8Array>;
