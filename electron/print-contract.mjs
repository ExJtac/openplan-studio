export const printResolutions = [72, 150, 300];
export const maxPrintBytes = 64 * 1024 * 1024;
const maxSheetPixels = 40_000_000;
const maxJobPixels = 96_000_000;
const maxCanvasSide = 16_384;

export function printRasterSize(width, height, dpi) {
  if (!printResolutions.includes(dpi))
    throw new Error("Choose an available print resolution.");
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  )
    throw new Error("A selected sheet has invalid paper dimensions.");
  const pixelWidth = Math.floor((width * dpi) / 72);
  const pixelHeight = Math.floor((height * dpi) / 72);
  if (
    pixelWidth > maxCanvasSide ||
    pixelHeight > maxCanvasSide ||
    pixelWidth * pixelHeight > maxSheetPixels
  )
    throw new Error(
      `A sheet at ${dpi} dpi exceeds the ${maxSheetPixels / 1_000_000} megapixel or ${maxCanvasSide} pixel per-side print limit. Choose a lower resolution.`,
    );
  if (!pixelWidth || !pixelHeight)
    throw new Error(`A selected sheet is too small to print at ${dpi} dpi.`);
  return { pixelWidth, pixelHeight };
}

export function checkPrintJobBudget(pixels, bytes) {
  if (pixels > maxJobPixels || bytes > maxPrintBytes)
    throw new Error(
      `The print job exceeds the ${maxJobPixels / 1_000_000} megapixel or ${maxPrintBytes / (1024 * 1024)} MiB image limit. Choose fewer sheets or a lower resolution.`,
    );
}
