import type { Page } from "@playwright/test";
import type { Point } from "../model";

export const expectedArcGeometry: {
  points: Point[];
  midpoint: Point;
  halfSweep: number;
};
export function expectArcMarkup(page: Page): Promise<void>;
export function verifyArcMarkup(
  page: Page,
  capture?: (stage: "placement" | "geometry") => Promise<unknown>,
): Promise<Uint8Array>;
