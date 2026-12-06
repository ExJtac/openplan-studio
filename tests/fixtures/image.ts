import { expect } from "@playwright/test";
import { PNG } from "pngjs";
export function redBounds(bytes: Buffer, minimumChroma?: number) {
  const p = PNG.sync.read(bytes);
  let left = p.width,
    top = p.height,
    right = -1,
    bottom = -1;
  for (let y = 0; y < p.height; y++)
    for (let x = 0; x < p.width; x++) {
      const i = (y * p.width + x) * 4;
      const red = p.data[i],
        green = p.data[i + 1],
        blue = p.data[i + 2];
      const ink =
        minimumChroma === undefined
          ? red > 150 && green < 125 && blue < 125
          : red - Math.max(green, blue) >= minimumChroma;
      if (ink) {
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x);
        bottom = Math.max(bottom, y);
      }
    }
  expect(right).toBeGreaterThan(left);
  return [left, top, right, bottom];
}
