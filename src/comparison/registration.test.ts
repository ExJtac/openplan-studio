import { describe, expect, it } from "vitest";
import { adjustment, identity, transform, type Matrix } from "./geometry";
import {
  registerDrawings,
  registrationDefaults,
  type RegistrationSheet,
} from "./registration";

function pattern(x: number, y: number) {
  if (x < 15 || x > 180 || y < 18 || y > 142) return 0;
  if (x < 17 || x > 178 || y < 20 || y > 140) return 255;
  if (Math.abs(x - 55) < 1.3 && y < 90) return 255;
  if (Math.abs(y - 90) < 1.2 && x < 130) return 255;
  if (Math.abs(x - 130) < 1.2 && y > 45) return 255;
  if (x > 80 && x < 115 && y > 35 && y < 55) return 180;
  if ((x - 154) ** 2 + (y - 112) ** 2 < 70) return 220;
  if (x > 30 && x < 45 && y > 110 && y < 126) return 255;
  return 0;
}
function sheet(
  matrix: Matrix = identity(),
  width = 200,
  height = 160,
): RegistrationSheet {
  const w = width * 2,
    h = height * 2,
    ink = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = transform(matrix, { x: (x + 0.5) / 2, y: (y + 0.5) / 2 });
      ink[y * w + x] = pattern(p.x, p.y);
    }
  return { width: w, height: h, paper: { width, height }, ink };
}
function expectPlacement(actual: Matrix, expected: Matrix, tolerance: number) {
  for (const p of [
    { x: 20, y: 20 },
    { x: 160, y: 20 },
    { x: 100, y: 130 },
  ]) {
    const a = transform(actual, p),
      b = transform(expected, p);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(tolerance);
  }
}
describe("automatic physical-paper alignment", () => {
  it("supports caller-selected print scales beyond the default near-one range", () => {
    const target = adjustment(-80, -60, 2.5, 1.75);
    const result = registerDrawings(sheet(), sheet(target), {
      ...registrationDefaults,
      minimumScale: 1.5,
      maximumScale: 2,
    });
    expectPlacement(result.matrix, target, 0.7);
    expect(result.score).toBeGreaterThan(0.85);
  }, 15000);
  it("enlarges low-resolution ink without sampling holes and preserves its input", () => {
    const reference: RegistrationSheet = {
      paper: { width: 60, height: 60 },
      width: 30,
      height: 30,
      ink: new Uint8ClampedArray(900),
    };
    const moving = { ...reference, ink: new Uint8ClampedArray(900) };
    for (let y = 5; y < 22; y++)
      for (let x = 4; x < 20; x++) {
        if (x === 4 || y === 5 || (x > 12 && y > 15)) {
          reference.ink[y * 30 + x] = 255;
          moving.ink[(y + 2) * 30 + x + 3] = 255;
        }
      }
    const original = moving.ink.slice();
    const result = registerDrawings(reference, moving, {
      ...registrationDefaults,
      rotation: 0,
      minimumScale: 1,
      maximumScale: 1,
    });
    expectPlacement(result.matrix, adjustment(-6, -4, 0, 1), 0.15);
    expect(moving.ink).toEqual(original);
  });
  it("retains competing fits for symmetric drawings instead of treating a high score as confidence", () => {
    const input: RegistrationSheet = {
      paper: { width: 100, height: 100 },
      width: 100,
      height: 100,
      ink: new Uint8ClampedArray(10000),
    };
    for (let y = 20; y < 80; y++)
      for (let x = 20; x < 80; x++)
        if (x < 23 || x > 76 || y < 23 || y > 76) input.ink[y * 100 + x] = 255;
    const result = registerDrawings(input, input, {
      ...registrationDefaults,
      rotation: 0,
      minimumScale: 1,
      maximumScale: 1,
      quarterTurns: true,
    });
    expect(result.score).toBeGreaterThan(0.99);
    expect(result.alternativeScore).toBeGreaterThan(0.99);
  });
  it("recovers translation without changing scale or orientation", () => {
    const target = adjustment(12, -8, 0, 1);
    const result = registerDrawings(sheet(), sheet(target), {
      rotation: 0,
      minimumScale: 1,
      maximumScale: 1,
      detail: 512,
      quarterTurns: false,
    });
    expectPlacement(result.matrix, target, 0.5);
    expect(result.angle).toBe(0);
    expect(result.scale).toBe(1);
    expect(result.score).toBeGreaterThan(0.85);
  });
  it("recovers deskew and uniform scale together with physical translation", () => {
    const target = adjustment(8, -3, 3.2, 1.035);
    const result = registerDrawings(
      sheet(),
      sheet(target),
      registrationDefaults,
    );
    expectPlacement(result.matrix, target, 0.6);
    expect(result.score).toBeGreaterThan(0.85);
    expect(result.atBoundary).toBe(false);
  }, 15000);
  it("finds a quarter-turn when explicitly included in the search", () => {
    const target = adjustment(200, 0, 90, 1);
    const result = registerDrawings(sheet(), sheet(target, 160, 200), {
      ...registrationDefaults,
      quarterTurns: true,
    });
    expectPlacement(result.matrix, target, 0.6);
    expect(result.score).toBeGreaterThan(0.9);
  }, 15000);
  it("reports a search boundary and rejects blank or malformed input", () => {
    const target = adjustment(8, -3, 5, 1);
    const result = registerDrawings(sheet(), sheet(target), {
      rotation: 5,
      minimumScale: 1,
      maximumScale: 1,
      detail: 512,
      quarterTurns: false,
    });
    expect(result.atBoundary).toBe(true);
    const blank = sheet();
    blank.ink.fill(0);
    expect(() =>
      registerDrawings(blank, sheet(), registrationDefaults),
    ).toThrow(/blank or uniform/);
    expect(() =>
      registerDrawings(sheet(), sheet(), {
        ...registrationDefaults,
        rotation: NaN,
      }),
    ).toThrow(/rotation search/);
    expect(() =>
      registerDrawings(sheet(), { ...sheet(), width: 0 }, registrationDefaults),
    ).toThrow(/dimensions/);
  }, 15000);
});
