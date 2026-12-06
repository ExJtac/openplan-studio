import type { Page } from "@playwright/test";
import type { Markup, Point } from "../model";

export const expectedSnapMarkups: {
  editable: Point[];
  added: { kind: string; points: Point[] }[];
  arcMidpoint: Point;
};
export function snapMarkupsAfterReopen(markups: Markup[]): {
  editable: Point[] | undefined;
  added: { kind: string; points: Point[] }[];
  arcMidpoint: Point | undefined;
};
export function verifyMarkupSnapping(
  page: Page,
  capture?: () => Promise<unknown>,
): Promise<Uint8Array>;
