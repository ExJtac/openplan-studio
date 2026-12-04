import type { Page } from "@playwright/test";

export function expectRadialCaptions(page: Page): Promise<void>;
export function verifyRadialMeasurements(page: Page): Promise<Uint8Array>;
