import { adjustment, type Matrix, type Paper } from "./geometry";

export type RegistrationSheet = {
  paper: Paper;
  width: number;
  height: number;
  ink: Uint8ClampedArray;
};
export type RegistrationOptions = {
  rotation: number;
  minimumScale: number;
  maximumScale: number;
  detail: 512 | 1024;
  quarterTurns: boolean;
};
export const registrationDefaults: RegistrationOptions = {
  rotation: 5,
  minimumScale: 0.9,
  maximumScale: 1.1,
  detail: 1024,
  quarterTurns: false,
};
export type RegistrationResult = {
  matrix: Matrix;
  angle: number;
  scale: number;
  offset: { x: number; y: number };
  score: number;
  alternativeScore: number;
  atBoundary: boolean;
  samples: number;
  dpi: number;
  options: RegistrationOptions;
};
type Image = {
  size: number;
  data: Float64Array;
  energy: number;
  neighbors?: { horizontal: number; vertical: number; diagonal: number };
};
type Candidate = {
  angle: number;
  scale: number;
  x: number;
  y: number;
  score: number;
  base: number;
};

/** In-place radix-two FFT. Forward uses negative phase; inverse normalizes. */
function fft(real: Float64Array, imaginary: Float64Array, inverse: boolean) {
  const n = real.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [real[i], real[j]] = [real[j], real[i]];
      [imaginary[i], imaginary[j]] = [imaginary[j], imaginary[i]];
    }
  }
  for (let length = 2; length <= n; length *= 2) {
    const theta = ((inverse ? 2 : -2) * Math.PI) / length,
      wr = Math.cos(theta),
      wi = Math.sin(theta);
    for (let start = 0; start < n; start += length) {
      let ur = 1,
        ui = 0;
      for (let i = 0; i < length / 2; i++) {
        const a = start + i,
          b = a + length / 2;
        const tr = real[b] * ur - imaginary[b] * ui,
          ti = real[b] * ui + imaginary[b] * ur;
        real[b] = real[a] - tr;
        imaginary[b] = imaginary[a] - ti;
        real[a] += tr;
        imaginary[a] += ti;
        const next = ur * wr - ui * wi;
        ui = ur * wi + ui * wr;
        ur = next;
      }
    }
  }
  if (inverse)
    for (let i = 0; i < n; i++) {
      real[i] /= n;
      imaginary[i] /= n;
    }
}
function spectrum(
  data: Float64Array,
  size: number,
  imaginary = new Float64Array(data.length),
  inverse = false,
) {
  const real = data.slice(),
    rowR = new Float64Array(size),
    rowI = new Float64Array(size);
  for (let y = 0; y < size; y++)
    fft(
      real.subarray(y * size, (y + 1) * size),
      imaginary.subarray(y * size, (y + 1) * size),
      inverse,
    );
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      rowR[y] = real[y * size + x];
      rowI[y] = imaginary[y * size + x];
    }
    fft(rowR, rowI, inverse);
    for (let y = 0; y < size; y++) {
      real[y * size + x] = rowR[y];
      imaginary[y * size + x] = rowI[y];
    }
  }
  return { real, imaginary };
}
function sample(image: Image, x: number, y: number) {
  if (x < 0 || y < 0 || x >= image.size - 1 || y >= image.size - 1) return 0;
  const ix = Math.floor(x),
    iy = Math.floor(y),
    fx = x - ix,
    fy = y - iy,
    i = iy * image.size + ix;
  return (
    (image.data[i] * (1 - fx) + image.data[i + 1] * fx) * (1 - fy) +
    (image.data[i + image.size] * (1 - fx) +
      image.data[i + image.size + 1] * fx) *
      fy
  );
}
/** Resample source ink into a common physical-paper grid using weighted
 * reduction or bilinear enlargement (never sparse forward-mapped holes). Centering each
 * sheet removes irrelevant page-origin offsets; correlation restores them. */
function imageFor(sheet: RegistrationSheet, side: number, size: number): Image {
  const data = new Float64Array(size * size),
    weights = new Float64Array(data.length);
  let mean = 0,
    squares = 0;
  for (const ink of sheet.ink) {
    const value = ink / 255;
    mean += value;
    squares += value * value;
  }
  if (squares / sheet.ink.length - (mean / sheet.ink.length) ** 2 < 1e-8)
    throw new Error(
      "A blank or uniform drawing has no internal detail to align. Use Center paper or matching points.",
    );
  if (
    size / side >
    Math.min(sheet.width / sheet.paper.width, sheet.height / sheet.paper.height)
  ) {
    let energy = 0;
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const u = ((x + 0.5 - size / 2) * side) / size + sheet.paper.width / 2,
          v = ((y + 0.5 - size / 2) * side) / size + sheet.paper.height / 2;
        if (u < 0 || v < 0 || u >= sheet.paper.width || v >= sheet.paper.height)
          continue;
        const sx = Math.max(
            0,
            Math.min(
              sheet.width - 1,
              (u * sheet.width) / sheet.paper.width - 0.5,
            ),
          ),
          sy = Math.max(
            0,
            Math.min(
              sheet.height - 1,
              (v * sheet.height) / sheet.paper.height - 0.5,
            ),
          );
        const ix = Math.floor(sx),
          iy = Math.floor(sy),
          fx = sx - ix,
          fy = sy - iy,
          right = Math.min(sheet.width - 1, ix + 1),
          bottom = Math.min(sheet.height - 1, iy + 1);
        const value =
          ((sheet.ink[iy * sheet.width + ix] * (1 - fx) +
            sheet.ink[iy * sheet.width + right] * fx) *
            (1 - fy) +
            (sheet.ink[bottom * sheet.width + ix] * (1 - fx) +
              sheet.ink[bottom * sheet.width + right] * fx) *
              fy) /
          255;
        data[y * size + x] = value;
        energy += value * value;
      }
    return { size, data, energy };
  }
  for (let y = 0; y < sheet.height; y++)
    for (let x = 0; x < sheet.width; x++) {
      const value = sheet.ink[y * sheet.width + x] / 255;
      const u =
          ((((x + 0.5) / sheet.width - 0.5) * sheet.paper.width) / side) *
            size +
          size / 2 -
          0.5,
        v =
          ((((y + 0.5) / sheet.height - 0.5) * sheet.paper.height) / side) *
            size +
          size / 2 -
          0.5;
      const ix = Math.floor(u),
        iy = Math.floor(v),
        fx = u - ix,
        fy = v - iy;
      for (let dy = 0; dy < 2; dy++)
        for (let dx = 0; dx < 2; dx++) {
          if (ix + dx < 0 || iy + dy < 0 || ix + dx >= size || iy + dy >= size)
            continue;
          const weight = (dx ? fx : 1 - fx) * (dy ? fy : 1 - fy),
            i = (iy + dy) * size + ix + dx;
          data[i] += value * weight;
          weights[i] += weight;
        }
    }
  let energy = 0;
  for (let i = 0; i < data.length; i++) {
    if (weights[i]) data[i] /= weights[i];
    energy += data[i] ** 2;
  }
  return { size, data, energy };
}
function warped(image: Image, angle: number, scale: number): Image {
  const data = new Float64Array(image.data.length),
    n = image.size,
    center = (n - 1) / 2;
  const radians = (angle * Math.PI) / 180,
    c = Math.cos(radians) / scale,
    s = Math.sin(radians) / scale;
  let energy = 0;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const value = sample(
        image,
        c * (x - center) + s * (y - center) + center,
        -s * (x - center) + c * (y - center) + center,
      );
      data[y * n + x] = value;
      energy += value * value;
    }
  return { size: n, data, energy };
}
/** Energy of the bilinearly translated image on its full padded plane.
 * Normalizing by unshifted energy biases the score toward integer translations,
 * because interpolation changes energy even when the physical fit improves. */
function translatedEnergy(image: Image, x: number, y: number) {
  if (!image.neighbors) {
    let horizontal = 0,
      vertical = 0,
      diagonal = 0;
    const n = image.size,
      data = image.data;
    for (let py = 0; py < n; py++)
      for (let px = 0; px < n; px++) {
        const i = py * n + px,
          value = data[i];
        if (px + 1 < n) horizontal += value * data[i + 1];
        if (py + 1 < n) {
          vertical += value * data[i + n];
          if (px + 1 < n) diagonal += value * data[i + n + 1];
          if (px > 0) diagonal += value * data[i + n - 1];
        }
      }
    image.neighbors = { horizontal, vertical, diagonal };
  }
  const fx = x - Math.floor(x),
    fy = y - Math.floor(y),
    crossX = fx * (1 - fx),
    crossY = fy * (1 - fy),
    axisX = 1 - 2 * crossX,
    axisY = 1 - 2 * crossY;
  return (
    image.energy * axisX * axisY +
    2 * crossX * axisY * image.neighbors.horizontal +
    2 * crossY * axisX * image.neighbors.vertical +
    2 * crossX * crossY * image.neighbors.diagonal
  );
}
function similarity(reference: Image, moving: Image, x: number, y: number) {
  let dot = 0;
  const n = reference.size;
  for (let py = 0; py < n; py++)
    for (let px = 0; px < n; px++) {
      const v = reference.data[py * n + px];
      if (v) dot += v * sample(moving, px - x, py - y);
    }
  // Full-image energies prevent a tiny cropped overlap from looking perfect.
  return Math.min(
    1,
    dot / Math.sqrt(reference.energy * translatedEnergy(moving, x, y) || 1),
  );
}
function shifts(ref: ReturnType<typeof spectrum>, moving: Image) {
  const b = spectrum(moving.data, moving.size),
    real = new Float64Array(b.real.length),
    imaginary = new Float64Array(real.length);
  for (let i = 0; i < real.length; i++) {
    const r = ref.real[i] * b.real[i] + ref.imaginary[i] * b.imaginary[i],
      v = ref.imaginary[i] * b.real[i] - ref.real[i] * b.imaginary[i],
      magnitude = Math.hypot(r, v);
    if (magnitude > 1e-12) {
      real[i] = r / magnitude;
      imaginary[i] = v / magnitude;
    }
  }
  const correlation = spectrum(real, moving.size, imaginary, true).real,
    n = moving.size;
  const peaks: { x: number; y: number }[] = [];
  for (let k = 0; k < 4; k++) {
    let at = -1,
      best = -Infinity;
    for (let i = 0; i < correlation.length; i++) {
      const x = i % n,
        y = Math.floor(i / n);
      if (
        peaks.some(
          (p) =>
            Math.min(Math.abs(x - p.x), n - Math.abs(x - p.x)) < 5 &&
            Math.min(Math.abs(y - p.y), n - Math.abs(y - p.y)) < 5,
        )
      )
        continue;
      if (correlation[i] > best) {
        best = correlation[i];
        at = i;
      }
    }
    if (at >= 0) peaks.push({ x: at % n, y: Math.floor(at / n) });
  }
  return peaks.map((p) => ({
    x: p.x > n / 2 ? p.x - n : p.x,
    y: p.y > n / 2 ? p.y - n : p.y,
  }));
}
export function registerDrawings(
  reference: RegistrationSheet,
  moving: RegistrationSheet,
  options: RegistrationOptions,
  progress: (message: string) => void = () => {},
): RegistrationResult {
  if (
    !Number.isFinite(options.rotation) ||
    options.rotation < 0 ||
    options.rotation > 45 ||
    ![options.minimumScale, options.maximumScale].every(
      (v) => Number.isFinite(v) && v > 0,
    ) ||
    options.minimumScale > options.maximumScale ||
    ![512, 1024].includes(options.detail) ||
    typeof options.quarterTurns !== "boolean"
  )
    throw new Error(
      "Use a rotation search of 0–45 degrees, positive ordered scale bounds, and a supported detail level.",
    );
  for (const sheet of [reference, moving])
    if (
      !Number.isInteger(sheet.width) ||
      !Number.isInteger(sheet.height) ||
      sheet.width < 1 ||
      sheet.height < 1 ||
      sheet.ink.length !== sheet.width * sheet.height ||
      ![sheet.paper.width, sheet.paper.height].every(
        (v) => Number.isFinite(v) && v > 0,
      )
    )
      throw new Error("Rendered drawing dimensions are invalid.");
  const minScale = options.minimumScale,
    maxScale = options.maximumScale;
  const side =
    Math.max(
      Math.hypot(reference.paper.width, reference.paper.height),
      Math.hypot(moving.paper.width, moving.paper.height) * maxScale,
    ) * 1.05;
  const coarse = 128,
    final = options.detail;
  progress("Preparing grayscale drawing detail…");
  const a = imageFor(reference, side, coarse),
    b = imageFor(moving, side, coarse),
    refFFT = spectrum(a.data, coarse);
  const bases = options.quarterTurns ? [0, 90, 180, 270] : [0];
  const angles = options.rotation
    ? [-1, -0.5, 0, 0.5, 1].map((v) => v * options.rotation)
    : [0];
  const scales =
    minScale === maxScale
      ? [minScale]
      : [0, 0.25, 0.5, 0.75, 1].map(
          (v) => minScale + v * (maxScale - minScale),
        );
  const candidates: Candidate[] = [];
  let samples = 0;
  for (const base of bases)
    for (const angle of angles)
      for (const scale of scales) {
        progress(
          `Searching alignment ${++samples} of ${bases.length * angles.length * scales.length}…`,
        );
        const image = warped(b, base + angle, scale);
        for (const shift of shifts(refFFT, image))
          candidates.push({
            base,
            angle: base + angle,
            scale,
            ...shift,
            score: similarity(a, image, shift.x, shift.y),
          });
      }
  candidates.sort((a, b) => b.score - a.score);
  const initial = candidates[0];
  if (!initial || initial.score < 0.05)
    throw new Error(
      "No useful shared drawing detail was found in this search. Check sheet selection, search ranges or use matching points.",
    );
  const alternatives = candidates
    .filter(
      (c) =>
        Math.hypot(c.x - initial.x, c.y - initial.y) > 5 ||
        Math.abs(c.angle - initial.angle) > Math.max(3, options.rotation / 2),
    )
    .slice(0, 3);
  progress("Refining rotation, scale and position…");
  const highA = imageFor(reference, side, final),
    highB = imageFor(moving, side, final);
  let best = {
    ...initial,
    x: (initial.x * final) / coarse,
    y: (initial.y * final) / coarse,
  };
  let image = warped(highB, best.angle, best.scale);
  best.score = similarity(highA, image, best.x, best.y);
  let dx = final / coarse,
    da = options.rotation / 2,
    ds = (maxScale - minScale) / 4;
  for (let level = 0; level < 9; level++) {
    for (let iteration = 0; iteration < 8; iteration++) {
      let next = best,
        nextImage = image;
      for (const key of ["x", "y", "angle", "scale"] as const) {
        const step = key === "angle" ? da : key === "scale" ? ds : dx;
        if (!step) continue;
        for (const direction of [-1, 1]) {
          const proposal = { ...best, [key]: best[key] + direction * step };
          if (
            Math.abs(proposal.angle - proposal.base) >
              options.rotation + 1e-10 ||
            proposal.scale < minScale - 1e-10 ||
            proposal.scale > maxScale + 1e-10
          )
            continue;
          const raster =
            key === "angle" || key === "scale"
              ? warped(highB, proposal.angle, proposal.scale)
              : image;
          proposal.score = similarity(highA, raster, proposal.x, proposal.y);
          samples++;
          if (proposal.score > next.score + 1e-7) {
            next = proposal;
            nextImage = raster;
          }
        }
      }
      if (next === best) break;
      best = next;
      image = nextImage;
    }
    dx /= 2;
    da /= 2;
    ds /= 2;
    progress(`Refining alignment detail ${level + 1} of 9…`);
  }
  const alternativeScore = Math.max(
    0,
    ...alternatives.map((c) =>
      similarity(
        highA,
        warped(highB, c.angle, c.scale),
        (c.x * final) / coarse,
        (c.y * final) / coarse,
      ),
    ),
  );
  const offset = { x: (best.x * side) / final, y: (best.y * side) / final };
  const matrix = adjustment(0, 0, best.angle, best.scale);
  matrix[4] =
    reference.paper.width / 2 +
    offset.x -
    (matrix[0] * moving.paper.width) / 2 -
    (matrix[2] * moving.paper.height) / 2;
  matrix[5] =
    reference.paper.height / 2 +
    offset.y -
    (matrix[1] * moving.paper.width) / 2 -
    (matrix[3] * moving.paper.height) / 2;
  return {
    matrix,
    angle: best.angle,
    scale: best.scale,
    offset,
    score: best.score,
    alternativeScore,
    atBoundary:
      (options.rotation > 0 &&
        Math.abs(best.angle - best.base) >= options.rotation - 0.05) ||
      (maxScale > minScale &&
        Math.min(best.scale - minScale, maxScale - best.scale) < 0.001),
    samples,
    dpi: (final / side) * 72,
    options: { ...options },
  };
}
