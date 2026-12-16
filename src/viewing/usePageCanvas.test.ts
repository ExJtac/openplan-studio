import { expect, test, vi } from "vitest";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { previewQueue } from "./render-priority";
import { rasterPixels } from "./usePageCanvas";

test("a page raster is whole canvas pixels that stay inside the paper", () => {
  // 495 pt at 90% is a 445.5 px sheet; the raster must not exceed it.
  expect(rasterPixels({ width: 495, height: 640 }, 0.9)).toEqual({
    width: 445,
    height: 576,
  });
  for (const density of [1, 1.25, 1.5, 2, 3])
    for (const zoom of [0.01, 0.37, 0.9, 1, 1.1, 2.5, 64]) {
      const paper = { width: 612, height: 792.5 },
        ratio = density * zoom,
        pixels = rasterPixels(paper, ratio);
      for (const side of ["width", "height"] as const) {
        expect(Number.isInteger(pixels[side])).toBe(true);
        expect(pixels[side]).toBeGreaterThanOrEqual(1);
        // Less than one device pixel of paper is left without raster.
        if (paper[side] * ratio >= 1) {
          expect(pixels[side]).toBeLessThanOrEqual(paper[side] * ratio + 1e-6);
          expect(paper[side] * ratio - pixels[side]).toBeLessThan(1);
        }
      }
    }
});

test("floating-point error does not drop a whole pixel column", () => {
  // 0.1 * 3 is 0.30000000000000004 and 4.35 * 100 is 434.99999999999994.
  expect(rasterPixels({ width: 4.35, height: 0.1 }, 100).width).toBe(435);
  expect(rasterPixels({ width: 1000, height: 1000 }, 0.1 * 3)).toEqual({
    width: 300,
    height: 300,
  });
  // A page smaller than one pixel still has a canvas.
  expect(rasterPixels({ width: 0.2, height: 0.2 }, 1)).toEqual({
    width: 1,
    height: 1,
  });
});

test("thumbnail work yields to both active panes, skips hidden sheets and runs serially", async () => {
  const frames: (() => Promise<void>)[] = [];
  vi.stubGlobal("requestAnimationFrame", (job: () => Promise<void>) =>
    frames.push(job),
  );
  try {
    const doc = {} as PDFDocumentProxy;
    const queue = previewQueue(doc);
    const order: string[] = [];
    const cancel = queue.enqueue(async () => {
      order.push("hidden");
    });
    const first = queue.hold(),
      second = previewQueue(doc).hold();
    cancel();
    let finish!: () => void;
    queue.enqueue(async () => {
      order.push("visible");
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
    });
    queue.enqueue(async () => {
      order.push("last");
    });
    await frames.shift()!();
    expect(order).toEqual([]);
    first();
    first();
    expect(frames).toHaveLength(0);
    second();
    const running = frames.shift()!();
    expect(order).toEqual(["visible"]);
    expect(frames).toHaveLength(0);
    const next = queue.hold();
    finish();
    await running;
    expect(frames).toHaveLength(0);
    next();
    await frames.shift()!();
    expect(order).toEqual(["visible", "last"]);
    expect(frames).toHaveLength(0);
  } finally {
    vi.unstubAllGlobals();
  }
});
