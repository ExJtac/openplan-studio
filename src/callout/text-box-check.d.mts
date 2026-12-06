import type { Page } from "@playwright/test";

export const boxText: string;
export function textBoxFixture(): Promise<Uint8Array>;
export function expectTextBox(page: Page): Promise<void>;
export function verifyTextBox(
  page: Page,
  capture?: (stage: "overflow-dialog" | "authored") => Promise<unknown>,
): Promise<Uint8Array>;
