import { overlayBounds, rasterSize, type Matrix, type Paper } from "./geometry";

export type DifferenceSource = {
  paper: Paper;
  width: number;
  height: number;
  pixels: Uint8ClampedArray;
  matrix: Matrix;
  dpi: number;
};
export type DifferenceSettings = {
  threshold: number;
  proximity: number;
  minimumArea: number;
  grouping: number;
  margin: number;
};
export const defaultDifferenceSettings: DifferenceSettings = {
  threshold: 24,
  proximity: 1,
  minimumArea: 1,
  grouping: 2,
  margin: 0,
};
export type DifferenceResult = {
  bounds: ReturnType<typeof overlayBounds>;
  width: number;
  height: number;
  dpi: number;
  settings: DifferenceSettings;
  changedPixels: number;
  analyzedPixels: number;
  filteredPixels: number;
  /** Five integers per region: left, top, right, bottom, changed pixel count.
   * Packed storage keeps noisy scans bounded by the analysis grid, not millions
   * of JS objects. UI consumers materialize only the displayed result window. */
  regions: Uint32Array;
};
export const differencePixels = 4_000_000;
const pointsPerMm = 72 / 25.4;

function inverse(m: Matrix): Matrix {
  const det = m[0] * m[3] - m[1] * m[2];
  if (!m.every(Number.isFinite) || !Number.isFinite(det) || det <= 0)
    throw new Error(
      "Difference comparison requires a finite, non-mirrored alignment.",
    );
  const [a, b, c, d] = [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det];
  return [a, b, c, d, -a * m[4] - c * m[5], -b * m[4] - d * m[5]];
}
function alignedPixels(
  source: DifferenceSource,
  bounds: DifferenceResult["bounds"],
  width: number,
  height: number,
) {
  if (
    !Number.isInteger(source.width) ||
    !Number.isInteger(source.height) ||
    source.width < 1 ||
    source.height < 1 ||
    source.pixels.length !== source.width * source.height * 4 ||
    ![source.paper.width, source.paper.height, source.dpi].every(
      (v) => Number.isFinite(v) && v > 0,
    )
  )
    throw new Error("The rendered drawing has invalid pixel dimensions.");
  const m = inverse(source.matrix),
    out = new Uint8ClampedArray(width * height * 4);
  out.fill(255);
  for (let y = 0; y < height; y++) {
    const py = bounds.y + ((y + 0.5) * bounds.height) / height;
    for (let x = 0; x < width; x++) {
      const px = bounds.x + ((x + 0.5) * bounds.width) / width;
      const u = m[0] * px + m[2] * py + m[4],
        v = m[1] * px + m[3] * py + m[5];
      if (u < 0 || v < 0 || u >= source.paper.width || v >= source.paper.height)
        continue;
      const sx = Math.max(
          0,
          Math.min(
            source.width - 1,
            (u * source.width) / source.paper.width - 0.5,
          ),
        ),
        sy = Math.max(
          0,
          Math.min(
            source.height - 1,
            (v * source.height) / source.paper.height - 0.5,
          ),
        );
      const x0 = Math.floor(sx),
        y0 = Math.floor(sy),
        fx = sx - x0,
        fy = sy - y0;
      const i00 = (y0 * source.width + x0) * 4,
        i10 = (y0 * source.width + Math.min(x0 + 1, source.width - 1)) * 4,
        i01 = (Math.min(y0 + 1, source.height - 1) * source.width + x0) * 4,
        i11 =
          (Math.min(y0 + 1, source.height - 1) * source.width +
            Math.min(x0 + 1, source.width - 1)) *
          4;
      const w00 = ((1 - fx) * (1 - fy) * source.pixels[i00 + 3]) / 255,
        w10 = (fx * (1 - fy) * source.pixels[i10 + 3]) / 255,
        w01 = ((1 - fx) * fy * source.pixels[i01 + 3]) / 255,
        w11 = (fx * fy * source.pixels[i11 + 3]) / 255;
      const target = (y * width + x) * 4,
        white = 255 * (1 - w00 - w10 - w01 - w11);
      for (let c = 0; c < 3; c++)
        out[target + c] =
          white +
          source.pixels[i00 + c] * w00 +
          source.pixels[i10 + c] * w10 +
          source.pixels[i01 + c] * w01 +
          source.pixels[i11 + c] * w11;
    }
  }
  return out;
}
/** Symmetric local color matching tolerates small registration/antialias noise.
 * It never uses overlay tint, opacity or visibility as evidence of a change. */
function matches(
  a: Uint8ClampedArray,
  at: number,
  b: Uint8ClampedArray,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  threshold: number,
) {
  for (let dy = -radius; dy <= radius; dy++) {
    if (y + dy < 0 || y + dy >= height) continue;
    for (let dx = -radius; dx <= radius; dx++) {
      if (x + dx < 0 || x + dx >= width) continue;
      const other = ((y + dy) * width + x + dx) * 4;
      if (
        Math.abs(a[at] - b[other]) <= threshold &&
        Math.abs(a[at + 1] - b[other + 1]) <= threshold &&
        Math.abs(a[at + 2] - b[other + 2]) <= threshold
      )
        return true;
    }
  }
  return false;
}
function dilate(
  mask: Uint8Array,
  width: number,
  height: number,
  rx: number,
  ry: number,
) {
  const horizontal = new Uint8Array(mask.length),
    result = new Uint8Array(mask.length);
  for (let y = 0; y < height; y++) {
    let sum = 0;
    const row = y * width;
    for (let x = 0; x <= Math.min(rx, width - 1); x++) sum += mask[row + x];
    for (let x = 0; x < width; x++) {
      horizontal[row + x] = sum > 0 ? 1 : 0;
      if (x - rx >= 0) sum -= mask[row + x - rx];
      if (x + rx + 1 < width) sum += mask[row + x + rx + 1];
    }
  }
  for (let x = 0; x < width; x++) {
    let sum = 0;
    for (let y = 0; y <= Math.min(ry, height - 1); y++)
      sum += horizontal[y * width + x];
    for (let y = 0; y < height; y++) {
      result[y * width + x] = sum > 0 ? 1 : 0;
      if (y - ry >= 0) sum -= horizontal[(y - ry) * width + x];
      if (y + ry + 1 < height) sum += horizontal[(y + ry + 1) * width + x];
    }
  }
  return result;
}
export function compareDrawings(
  sources: [DifferenceSource, DifferenceSource],
  settings: DifferenceSettings,
  progress: (message: string) => void = () => {},
): DifferenceResult {
  if (
    !Number.isInteger(settings.threshold) ||
    settings.threshold < 0 ||
    settings.threshold > 255 ||
    !Number.isInteger(settings.proximity) ||
    settings.proximity < 0 ||
    settings.proximity > 3 ||
    ![settings.minimumArea, settings.grouping, settings.margin].every(
      (v) => Number.isFinite(v) && v >= 0,
    )
  )
    throw new Error(
      "Use a color threshold of 0–255, proximity of 0–3 pixels, and nonnegative area, grouping and margin.",
    );
  const bounds = overlayBounds(sources),
    dpi = Math.min(...sources.map((s) => s.dpi));
  if (!Number.isFinite(dpi) || dpi <= 0)
    throw new Error("Drawing resolution is unavailable.");
  const { width, height } = rasterSize(bounds, dpi, differencePixels);
  progress("Aligning original drawing colors…");
  const [a, b] = sources.map((s) => alignedPixels(s, bounds, width, height));
  const mask = new Uint8Array(width * height),
    marginX = (settings.margin * pointsPerMm * width) / bounds.width,
    marginY = (settings.margin * pointsPerMm * height) / bounds.height;
  progress("Finding changed pixels…");
  let changedPixels = 0,
    analyzedPixels = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (
        x + 0.5 < marginX ||
        y + 0.5 < marginY ||
        width - x - 0.5 < marginX ||
        height - y - 0.5 < marginY
      )
        continue;
      analyzedPixels++;
      const at = (y * width + x) * 4;
      if (
        Math.max(
          Math.abs(a[at] - b[at]),
          Math.abs(a[at + 1] - b[at + 1]),
          Math.abs(a[at + 2] - b[at + 2]),
        ) <= settings.threshold
      )
        continue;
      if (
        !matches(
          a,
          at,
          b,
          x,
          y,
          width,
          height,
          settings.proximity,
          settings.threshold,
        ) ||
        !matches(
          b,
          at,
          a,
          x,
          y,
          width,
          height,
          settings.proximity,
          settings.threshold,
        )
      ) {
        mask[y * width + x] = 1;
        changedPixels++;
      }
    }
  }
  progress("Grouping changed regions…");
  const grown = dilate(
    mask,
    width,
    height,
    Math.min(
      width,
      Math.ceil((settings.grouping * pointsPerMm * width) / bounds.width / 2),
    ),
    Math.min(
      height,
      Math.ceil((settings.grouping * pointsPerMm * height) / bounds.height / 2),
    ),
  );
  const queue = new Uint32Array(mask.length),
    packed = new Uint32Array(changedPixels * 5);
  const pixelArea =
    ((bounds.width / width) * bounds.height) / height / pointsPerMm ** 2;
  let length = 0,
    filteredPixels = 0;
  for (let start = 0; start < grown.length; start++) {
    if (!grown[start]) continue;
    let head = 0,
      tail = 1,
      left = width,
      top = height,
      right = 0,
      bottom = 0,
      count = 0;
    queue[0] = start;
    grown[start] = 0;
    while (head < tail) {
      const i = queue[head++],
        x = i % width,
        y = Math.floor(i / width);
      if (mask[i]) {
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x + 1);
        bottom = Math.max(bottom, y + 1);
        count++;
      }
      for (let dy = -1; dy <= 1; dy++) {
        if (y + dy < 0 || y + dy >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (x + dx < 0 || x + dx >= width) continue;
          const next = (y + dy) * width + x + dx;
          if (grown[next]) {
            grown[next] = 0;
            queue[tail++] = next;
          }
        }
      }
    }
    if (count && count * pixelArea >= settings.minimumArea) {
      packed.set([left, top, right, bottom, count], length);
      length += 5;
    } else filteredPixels += count;
  }
  return {
    bounds,
    width,
    height,
    dpi: Math.min(width / bounds.width, height / bounds.height) * 72,
    settings: { ...settings },
    changedPixels,
    analyzedPixels,
    filteredPixels,
    regions: packed.slice(0, length),
  };
}
export function differenceRegion(result: DifferenceResult, index: number) {
  if (
    !Number.isInteger(index) ||
    index < 0 ||
    index * 5 >= result.regions.length
  )
    throw new Error("Difference region is unavailable.");
  const i = index * 5,
    [left, top, right, bottom, pixels] = result.regions.subarray(i, i + 5);
  const sx = result.bounds.width / result.width,
    sy = result.bounds.height / result.height;
  return {
    index,
    x: result.bounds.x + left * sx,
    y: result.bounds.y + top * sy,
    width: (right - left) * sx,
    height: (bottom - top) * sy,
    pixels,
    area: (pixels * sx * sy) / pointsPerMm ** 2,
  };
}
