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

export function expectAdvancedCutouts(page: Page): Promise<void>;
export function verifyAdvancedCutouts(page: Page): Promise<Uint8Array>;

export function expectEllipseCutouts(page: Page): Promise<void>;
export function verifyEllipseCutouts(
  page: Page,
  capture?: (name: "edit" | "summary") => Promise<unknown>,
): Promise<Uint8Array>;
