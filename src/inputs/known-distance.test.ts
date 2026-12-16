import { expect, test } from "vitest";
import { knownDistance } from "./known-distance";

test("calibration understands feet, inches, fractions and explicit metric distances", () => {
  expect(knownDistance("10′ 6″", "ft")).toBeCloseTo(10.5);
  expect(knownDistance("10'-6 1/2\"", "in")).toBeCloseTo(126.5);
  expect(knownDistance("1/4 in", "mm")).toBeCloseTo(6.35);
  expect(knownDistance("3000 mm", "m")).toBeCloseTo(3);
  expect(knownDistance("10 ft 3 in", "m")).toBeCloseTo(3.1242);
  expect(knownDistance("20.5", "in")).toBeCloseTo(20.5);
});
test("calibration rejects missing, ambiguous, nonpositive and invalid dimensions", () => {
  for (const value of [
    "",
    "0",
    "-3",
    "3 4",
    "90'-12\"",
    "1/0",
    "1.2/3",
    "3mm x 4mm",
    "5 m 3 ft",
  ])
    expect(() => knownDistance(value, "ft")).toThrow();
});
