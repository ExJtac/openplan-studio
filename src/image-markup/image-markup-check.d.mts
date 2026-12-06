import type { Page } from "@playwright/test";

type ImageFile = { name: string; mimeType: string; buffer: Buffer };
export const pngName: string;
export const jpegName: string;
export function imageFixturePDF(): Promise<Uint8Array>;
export function imageFiles(page: Page): Promise<ImageFile[]>;
export function expectImages(page: Page, count?: number): Promise<void>;
export function verifyImageMarkup(
  page: Page,
  capture?: () => Promise<unknown>,
): Promise<{ bytes: Uint8Array; files: ImageFile[] }>;
