import type { Page } from "@playwright/test";
export const captureCorners: readonly [
  readonly [number, number],
  readonly [number, number],
];
export const workingCrop: {
  x: number;
  y: number;
  width: number;
  height: number;
};
export function snapshotPDFPoint(
  x: number,
  y: number,
): { x: number; y: number };
export function snapshotFixturePDF(): Promise<Uint8Array>;
export function dragSnapshotRegion(
  page: Page,
  from?: readonly [number, number],
  to?: readonly [number, number],
): Promise<void>;
export function captureAndPlaceSnapshot(
  page: Page,
  capture?: () => Promise<unknown>,
): Promise<Uint8Array>;
