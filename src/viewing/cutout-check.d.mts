import type { Page } from "@playwright/test";

export function expectCutoutQuantities(
  page: Page,
  area?: string,
  volume?: string,
): Promise<void>;
export function verifyCutouts(
  page: Page,
  capture?: (name: "edit" | "summary") => Promise<unknown>,
): Promise<Uint8Array>;
