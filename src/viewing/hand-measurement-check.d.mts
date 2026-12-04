import type { Page } from "@playwright/test";
export function verifyHandAndPolylength(page: Page): Promise<Uint8Array>;
type CaptionLayout = { x: number; y: number; rotation: number }[];
export function readCaptionLayout(page: Page): Promise<CaptionLayout>;
export function verifyCaptionEditing(page: Page): Promise<CaptionLayout>;

type Box = { x: number; y: number; width: number; height: number };
export function expectCursorAnchor(
  before: Box,
  after: Box,
  point: { x: number; y: number },
): void;
