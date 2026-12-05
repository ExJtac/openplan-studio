import type { Page } from "@playwright/test";

export function expectRiseDropCaptions(
  page: Page,
  total?: number,
  plan?: number[],
): Promise<void>;
export function verifyRiseDrop(
  page: Page,
  editorScreenshot?: string,
): Promise<Uint8Array>;
