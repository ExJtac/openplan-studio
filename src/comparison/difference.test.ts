import { describe, expect, it } from "vitest";
import {
  compareDrawings,
  differenceRegion,
  defaultDifferenceSettings,
  type DifferenceSource,
} from "./difference";
import { identity } from "./geometry";
import { differenceMarkups, differenceCSV } from "./difference-review";

function source(width = 40, height = 30): DifferenceSource {
  const pixels = new Uint8ClampedArray(width * height * 4);
  pixels.fill(255);
  return {
    width,
    height,
    paper: { width, height },
    dpi: 72,
    matrix: identity(),
    pixels,
  };
}
function ink(
  s: DifferenceSource,
  x: number,
  y: number,
  width: number,
  height: number,
  color = [0, 0, 0],
) {
  for (let v = y; v < y + height; v++)
    for (let u = x; u < x + width; u++)
      s.pixels.set([...color, 255], (v * s.width + u) * 4);
  return s;
}
const strict = {
  ...defaultDifferenceSettings,
  threshold: 0,
  proximity: 0,
  minimumArea: 0,
  grouping: 0,
};
describe("drawing differences", () => {
  it("finds additions and deletions symmetrically, while identical artwork has no candidates", () => {
    const a = ink(source(), 2, 3, 5, 4),
      b = ink(source(), 22, 15, 6, 3);
    const result = compareDrawings([a, b], strict);
    expect(compareDrawings([a, a], strict).changedPixels).toBe(0);
    expect(result.changedPixels).toBe(38);
    expect([...result.regions]).toEqual([2, 3, 7, 7, 20, 22, 15, 28, 18, 18]);
    expect([...compareDrawings([b, a], strict).regions]).toEqual([
      ...result.regions,
    ]);
  });
  it("detects color-only changes with almost equal luminance and applies the RGB threshold", () => {
    const a = ink(source(), 4, 5, 6, 4, [255, 0, 0]),
      b = ink(source(), 4, 5, 6, 4, [0, 76, 0]);
    expect(compareDrawings([a, b], strict).changedPixels).toBe(24);
    const pale = ink(source(), 4, 5, 6, 4, [245, 245, 245]);
    expect(
      compareDrawings([source(), pale], { ...strict, threshold: 10 })
        .changedPixels,
    ).toBe(0);
    expect(
      compareDrawings([source(), pale], { ...strict, threshold: 9 })
        .changedPixels,
    ).toBe(24);
  });
  it("tolerates one-pixel registration noise in both directions without losing a new isolated item", () => {
    const a = ink(source(), 5, 5, 5, 10),
      b = ink(source(), 6, 5, 5, 10);
    expect(compareDrawings([a, b], strict).changedPixels).toBe(20);
    expect(
      compareDrawings([a, b], { ...strict, proximity: 1 }).changedPixels,
    ).toBe(0);
    ink(b, 25, 20, 4, 4);
    expect(
      compareDrawings([a, b], { ...strict, proximity: 1 }).changedPixels,
    ).toBe(16);
  });
  it("uses aligned physical geometry, negative bounds and white paper outside each sheet", () => {
    const a = ink(source(), 5, 8, 5, 4),
      b = ink(source(), 8, 10, 5, 4);
    b.matrix = [1, 0, 0, 1, -3, -2];
    const result = compareDrawings([a, b], strict);
    expect(result.bounds).toEqual({ x: -3, y: -2, width: 43, height: 32 });
    expect(result.changedPixels).toBe(0);
    // A 90-degree physical-paper placement has the same pixels in reference space.
    const rotated = ink(source(30, 40), 8, 30, 4, 5);
    rotated.matrix = [0, 1, -1, 0, 40, 0];
    expect(compareDrawings([a, rotated], strict).changedPixels).toBe(0);
  });
  it("groups nearby changes without inflating changed area, filters noise and accounts for ignored margins", () => {
    const b = ink(ink(ink(source(), 4, 4, 2, 2), 8, 4, 2, 2), 30, 20, 1, 1);
    const grouped = compareDrawings([source(), b], {
      ...strict,
      grouping: 0.8,
      minimumArea: 0.2,
    });
    expect([...grouped.regions]).toEqual([4, 4, 10, 6, 8]);
    expect(grouped.filteredPixels).toBe(1);
    expect(differenceRegion(grouped, 0).area).toBeCloseTo(8 * (25.4 / 72) ** 2);
    const edge = ink(source(), 0, 0, 2, 30);
    const margin = compareDrawings([source(), edge], { ...strict, margin: 1 });
    expect(margin.changedPixels).toBe(0);
    expect(margin.analyzedPixels).toBe(34 * 24);
    expect(
      compareDrawings([source(), edge], { ...strict, margin: 100 })
        .analyzedPixels,
    ).toBe(0);
  });
  it("rejects malformed settings, pixels and transforms instead of reporting an empty comparison", () => {
    const a = source();
    expect(() =>
      compareDrawings([a, a], { ...strict, threshold: NaN }),
    ).toThrow(/threshold/);
    expect(() => compareDrawings([a, a], { ...strict, proximity: 4 })).toThrow(
      /proximity/,
    );
    expect(() =>
      compareDrawings([a, { ...a, pixels: new Uint8ClampedArray(4) }], strict),
    ).toThrow(/dimensions/);
    expect(() =>
      compareDrawings([a, { ...a, matrix: [0, 0, 0, 1, 0, 0] }], strict),
    ).toThrow(/alignment/);
    expect(() =>
      compareDrawings([a, { ...a, matrix: [-1, 0, 0, 1, 40, 0] }], strict),
    ).toThrow(/alignment/);
  });
  it("maps clouds to output PDF coordinates and retains review notes and excluded rows in CSV", () => {
    const a = source(),
      b = ink(source(), 4, 5, 6, 4);
    b.matrix = [1, 0, 0, 1, -2, -1];
    const result = compareDrawings([a, b], strict);
    const reviews = {
      0: { status: "Accepted" as const, note: '=a,"b"\n雪', include: true },
    };
    const [cloud] = differenceMarkups(
      result,
      reviews,
      "2026-01-01T00:00:00Z",
      [0],
    );
    expect(cloud.points).toEqual([
      { x: 1, y: 19 },
      { x: 13, y: 29 },
    ]);
    expect(cloud.calibration).toEqual({ kind: "imported", scale: null });
    expect(cloud.status).toBe("Accepted");
    const sources: Parameters<typeof differenceCSV>[2] = [
      { name: "Previous.pdf", page: 2 },
      { name: "=Revised.pdf", page: 3 },
    ];
    expect(differenceCSV(result, reviews, sources)).toContain(
      '"\'=a,""b""\n雪"',
    );
    expect(differenceCSV(result, reviews, sources)).toContain(
      '"Previous.pdf","2","\'=Revised.pdf","3"',
    );
    const negative = { ...result, bounds: { ...result.bounds, x: -20 } };
    expect(differenceCSV(negative, reviews, sources)).toContain(
      '"-5.644444444444444"',
    );
    reviews[0].include = false;
    expect(
      differenceMarkups(result, reviews, "2026-01-01T00:00:00Z", [0]),
    ).toEqual([]);
    expect(differenceCSV(result, reviews, sources)).toContain('"false"');
  });
});
