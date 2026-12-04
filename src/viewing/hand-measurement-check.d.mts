import type { Page } from "@playwright/test";
export function verifyHandAndPolylength(page: Page): Promise<Uint8Array>;

type Box = { x: number; y: number; width: number; height: number };
export function expectCursorAnchor(
  before: Box,
  after: Box,
  point: { x: number; y: number },
): void;
