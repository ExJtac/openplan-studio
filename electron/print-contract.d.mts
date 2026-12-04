export const printResolutions: readonly [72, 150, 300];
export const maxPrintBytes: number;
export type PrintResolution = (typeof printResolutions)[number];
export type PrintRequest = {
  dpi: PrintResolution;
  sheets: { width: number; height: number; png: Uint8Array }[];
};
export type PrintResult = "submitted" | "cancelled";
export function printRasterSize(
  width: number,
  height: number,
  dpi: PrintResolution,
): { pixelWidth: number; pixelHeight: number };
export function checkPrintJobBudget(pixels: number, bytes: number): void;
