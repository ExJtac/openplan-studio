import { expect, it } from "vitest";
import {
  adjustment,
  alignPoints,
  identity,
  multiply,
  overlayBounds,
  pdfPlacement,
  rasterSize,
  transform,
} from "./geometry";
it("maps two physical anchors with uniform scale and rotation", () => {
  const m = alignPoints(
    [
      { x: 20, y: 40 },
      { x: 120, y: 40 },
    ],
    [
      { x: 30, y: 10 },
      { x: 30, y: 210 },
    ],
  );
  expect(transform(m, { x: 20, y: 40 })).toEqual({ x: 30, y: 10 });
  expect(transform(m, { x: 120, y: 40 })).toEqual({ x: 30, y: 210 });
  expect(transform(m, { x: 20, y: 90 })).toEqual({ x: -70, y: 10 });
});
it("three anchors preserve an affine mapping including independent axes and shear", () => {
  const source = [
    { x: 20, y: 30 },
    { x: 120, y: 30 },
    { x: 20, y: 130 },
  ];
  const expected: [number, number, number, number, number, number] = [
    2, 0.3, 0.5, 1.2, -40, 25,
  ];
  const m = alignPoints(
    source,
    source.map((p) => transform(expected, p)),
  );
  m.forEach((v, i) => expect(v).toBeCloseTo(expected[i], 10));
});
it("rejects coincident, collinear, reflected and nonfinite anchors", () => {
  const triangle = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 0, y: 100 },
  ];
  expect(() =>
    alignPoints([triangle[0], triangle[0]], triangle.slice(0, 2)),
  ).toThrow(/distinct/);
  expect(() =>
    alignPoints(
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 200, y: 0 },
      ],
      triangle,
    ),
  ).toThrow(/triangle/);
  expect(() =>
    alignPoints(triangle, [triangle[0], triangle[2], triangle[1]]),
  ).toThrow(/mirror/);
  expect(() =>
    alignPoints([{ x: NaN, y: 0 }, triangle[1]], triangle.slice(0, 2)),
  ).toThrow(/anchors/);
});
it("unions transformed sheet corners without clipping negative offsets", () => {
  const bounds = overlayBounds([
    { paper: { width: 600, height: 400 }, matrix: identity() },
    { paper: { width: 200, height: 100 }, matrix: adjustment(-50, 450, 90, 1) },
  ]);
  expect(bounds.x).toBeCloseTo(-150);
  expect(bounds.y).toBe(0);
  expect(bounds.width).toBeCloseTo(750);
  expect(bounds.height).toBe(650);
});
it("PDF placement matches top-left preview coordinates through affine transforms", () => {
  const paper = { width: 400, height: 300 },
    m = multiply(adjustment(-80, 50, 37, 1.5), [1, 0.2, 0.3, 1, 0, 0]);
  const bounds = overlayBounds([
    { paper, matrix: m },
    { paper: { width: 600, height: 400 }, matrix: identity() },
  ]);
  const pdf = pdfPlacement(m, paper, bounds);
  for (const p of [
    { x: 0, y: 0 },
    { x: 400, y: 300 },
    { x: 140, y: 230 },
  ]) {
    const expected = transform(m, p),
      actual = transform(pdf, { x: p.x, y: paper.height - p.y });
    expect(actual.x).toBeCloseTo(expected.x - bounds.x, 10);
    expect(actual.y).toBeCloseTo(bounds.height - (expected.y - bounds.y), 10);
  }
});
it("bounds raster allocation by area and canvas edge while reporting its physical scale", () => {
  const size = rasterSize({ width: 5184, height: 3456 }, 216, 8_000_000);
  expect(size.width * size.height).toBeLessThanOrEqual(8_000_000);
  expect(size.factor * 72).toBeLessThan(216);
  const thin = rasterSize({ width: 1_000_000, height: 10 }, 216, 8_000_000);
  expect(thin.width).toBeLessThanOrEqual(16384);
  expect(thin.height).toBeGreaterThanOrEqual(1);
  expect(() => adjustment(0, 0, 0, 0)).toThrow(/positive/);
});
