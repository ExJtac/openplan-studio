import { expect, it } from "vitest";
import {
  paperPosition,
  partnerIndex,
  reviewCenter,
  reviewScroll,
} from "./review-navigation";

it("keeps the same relative paper position when panes have different sizes", () => {
  const center = { x: 0.8, y: 0.75 };
  const paper = { width: 1000, height: 800 },
    viewport = { width: 400, height: 300 };
  expect(reviewScroll(center, paper, viewport)).toEqual({
    left: 624,
    top: 474,
  });
  expect(reviewCenter({ left: 624, top: 474 }, paper, viewport)).toEqual(
    center,
  );
  expect(
    reviewScroll(
      center,
      { width: 2000, height: 1600 },
      { width: 700, height: 500 },
    ),
  ).toEqual({ left: 1274, top: 974 });
});
it("centers fitting paper and clamps oversized paper at its real scroll edges", () => {
  const paper = { width: 200, height: 100 },
    viewport = { width: 400, height: 300 };
  expect(paperPosition(paper, viewport)).toEqual({
    left: 100,
    top: 100,
    width: 400,
    height: 300,
  });
  expect(reviewScroll({ x: 0, y: 1 }, paper, viewport)).toEqual({
    left: 0,
    top: 0,
  });
  expect(reviewCenter({ left: 0, top: 0 }, paper, viewport)).toEqual({
    x: 0.5,
    y: 0.5,
  });
  expect(
    reviewScroll({ x: 1, y: 1 }, { width: 1000, height: 800 }, viewport),
  ).toEqual({ left: 648, top: 548 });
});
it("retains paired working-sheet offsets, including missing partners and reverse navigation", () => {
  expect(partnerIndex(1, "left", 2, 5)).toBe(3);
  expect(partnerIndex(3, "left", 2, 5)).toBeNull();
  expect(partnerIndex(2, "left", 2, 5)).toBe(4);
  expect(partnerIndex(1, "right", 2, 5)).toBeNull();
  expect(partnerIndex(3, "right", 2, 5)).toBe(1);
  expect(partnerIndex(1, "right", -2, 5)).toBe(3);
});
