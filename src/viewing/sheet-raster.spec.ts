import { test, expect } from "@playwright/test";
import { PDFDocument, rgb } from "pdf-lib";
import { PNG } from "pngjs";

// 495 pt at the opening 90% zoom is a 445.5 px sheet: a fractional paper size
// whose centred origin moves by half a pixel for each pixel of window width.
const paper: [number, number] = [495, 380];

test("the sheet raster reaches the screen unresampled whatever the window width", async ({
  page,
}) => {
  const pdf = await PDFDocument.create();
  const sheet = pdf.addPage(paper);
  for (let i = 0; i < 58; i++)
    sheet.drawLine({
      start: { x: 40 + i * 7.3, y: 30 },
      end: { x: 40 + i * 7.3, y: 350 },
      thickness: 0.6,
      color: rgb(0, 0, 0),
    });
  for (let i = 0; i < 32; i++)
    sheet.drawLine({
      start: { x: 40, y: 40 + i * 9.7 },
      end: { x: 455, y: 40 + i * 9.7 },
      thickness: 0.6,
      color: rgb(0, 0, 0),
    });
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "hairlines.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await pdf.save()),
  });
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  const canvas = page.locator(".sheet canvas");
  const host = page.locator(".viewport");
  const fitted = await host.evaluate((e) => [
    e.scrollWidth - e.clientWidth,
    e.scrollHeight - e.clientHeight,
  ]);
  const origins = new Set<number>();
  for (const width of [1440, 1441, 1442, 1443]) {
    await page.setViewportSize({ width, height: 1050 });
    await expect(page.getByTestId("drawing-surface")).toBeVisible();
    await page.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done)),
        ),
    );
    const raster = await canvas.evaluate((element: HTMLCanvasElement) => {
      const box = element.getBoundingClientRect(),
        paper = element.closest(".sheet")!.getBoundingClientRect(),
        frame = element.closest(".viewport")!.getBoundingClientRect();
      return {
        visible:
          paper.left >= frame.left &&
          paper.top >= frame.top &&
          paper.right <= frame.right &&
          paper.bottom <= frame.bottom,
        left: box.left,
        top: box.top,
        css: [box.width, box.height],
        paper: [paper.width, paper.height],
        pixels: [element.width, element.height],
        density: window.devicePixelRatio,
        image: element.toDataURL("image/png"),
      };
    });
    origins.add(raster.left % 1);
    expect(raster.visible).toBe(true);
    // Paper geometry stays exact; only the raster is whole device pixels.
    expect(raster.paper[0]).toBeCloseTo(paper[0] * 0.9, 3);
    expect(raster.paper[1]).toBeCloseTo(paper[1] * 0.9, 3);
    for (const axis of [0, 1]) {
      expect(raster.css[axis] * raster.density).toBeCloseTo(
        raster.pixels[axis],
        3,
      );
      expect(raster.css[axis]).toBeLessThanOrEqual(raster.paper[axis] + 1e-3);
      expect(raster.paper[axis] - raster.css[axis]).toBeLessThan(
        1 / raster.density + 1e-3,
      );
    }
    const source = PNG.sync.read(
      Buffer.from(raster.image.split(",")[1], "base64"),
    );
    const margin = 2;
    const screen = PNG.sync.read(
      await page.screenshot({
        clip: {
          x: Math.floor(raster.left) - margin,
          y: Math.floor(raster.top) - margin,
          width: source.width + 2 * margin + 1,
          height: source.height + 2 * margin + 1,
        },
      }),
    );
    // The browser places the raster on a whole device pixel near its layout
    // origin. Find that placement, then require every pixel to match.
    let best = Infinity;
    for (let dy = 0; dy <= 2 * margin; dy++)
      for (let dx = 0; dx <= 2 * margin; dx++) {
        let differing = 0;
        for (let y = 0; y < source.height && differing < best; y++)
          for (let x = 0; x < source.width; x++) {
            const a = (y * source.width + x) * 4,
              b = ((y + dy) * screen.width + x + dx) * 4;
            if (
              Math.abs(source.data[a] - screen.data[b]) > 2 ||
              Math.abs(source.data[a + 1] - screen.data[b + 1]) > 2 ||
              Math.abs(source.data[a + 2] - screen.data[b + 2]) > 2
            )
              differing++;
          }
        best = Math.min(best, differing);
      }
    expect(best, `window width ${width}`).toBe(0);
    // A raster that is narrower than the paper must never add scroll range.
    expect(
      await host.evaluate((e) => [
        e.scrollWidth - e.clientWidth,
        e.scrollHeight - e.clientHeight,
      ]),
    ).toEqual(fitted);
  }
  // The widths above must exercise more than one sub-pixel sheet origin.
  expect(origins.size).toBeGreaterThan(1);
});

test("zooming past the pixel limit reuses the completed sheet and rotation replaces it", async ({
  page,
}) => {
  const pdf = await PDFDocument.create();
  pdf.addPage([6000, 4000]);
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "large.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await pdf.save()),
  });
  const surface = page.getByTestId("drawing-surface");
  await expect(surface).toBeVisible();
  const canvas = page.locator(".sheet canvas");
  await expect(canvas).toHaveAttribute("width", "4898");
  const initial = await canvas.elementHandle();
  const width = await surface.evaluate((e) => e.getBoundingClientRect().width);
  await canvas.evaluate((e) =>
    new MutationObserver(() => e.setAttribute("data-resized", "true")).observe(
      e,
      { attributeFilter: ["width", "height"] },
    ),
  );
  for (let i = 0; i < 4; i++)
    await page.getByLabel("Zoom in", { exact: true }).click();
  await expect
    .poll(() => surface.evaluate((e) => e.getBoundingClientRect().width))
    .toBeGreaterThan(width);
  await expect(surface).toBeVisible();
  expect(await canvas.evaluate((e, first) => e === first, initial)).toBe(true);
  expect(await canvas.getAttribute("data-resized")).toBeNull();
  await page.getByRole("button", { name: "Rotate page", exact: true }).click();
  await expect(surface).toHaveAttribute("viewBox", "0 0 4000 6000");
  await expect(canvas).toHaveAttribute("width", "3265");
  expect(await canvas.evaluate((e, first) => e === first, initial)).toBe(false);
});

test("page turns reuse only the last two completed sheets with their own pixels", async ({
  page,
}) => {
  const pdf = await PDFDocument.create();
  for (const color of [rgb(1, 0, 0), rgb(0, 1, 0), rgb(0, 0, 1)]) {
    pdf
      .addPage(paper)
      .drawRectangle({ x: 0, y: 0, width: 495, height: 380, color });
  }
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "colors.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await pdf.save()),
  });
  const canvas = page.locator(".sheet canvas");
  async function check(index: number) {
    await expect(page.getByTestId("drawing-surface")).toHaveAttribute(
      "data-source-page",
      String(index),
    );
    const pixels = await canvas.evaluate((e: HTMLCanvasElement) =>
      Array.from(e.getContext("2d")!.getImageData(20, 20, 1, 1).data),
    );
    expect(pixels).toEqual([
      index === 1 ? 255 : 0,
      index === 2 ? 255 : 0,
      index === 3 ? 255 : 0,
      255,
    ]);
  }
  const next = page.getByLabel("Next page", { exact: true });
  const prev = page.getByLabel("Previous page", { exact: true });
  await check(1);
  const first = await canvas.elementHandle();
  await next.click();
  await check(2);
  const second = await canvas.elementHandle();
  await prev.click();
  await check(1);
  expect(await canvas.evaluate((e, old) => e === old, first)).toBe(true);
  await next.click();
  await check(2);
  expect(await canvas.evaluate((e, old) => e === old, second)).toBe(true);
  await next.click();
  await check(3);
  expect(await first!.evaluate((e) => (e as HTMLCanvasElement).width)).toBe(0);
  await prev.click();
  await check(2);
  expect(await canvas.evaluate((e, old) => e === old, second)).toBe(true);
  await prev.click();
  await check(1);
  expect(await canvas.evaluate((e, old) => e === old, first)).toBe(false);
});

test("zoom keeps the drawing interactive until the sharper raster arrives", async ({
  page,
}) => {
  const pdf = await PDFDocument.create();
  pdf.addPage(paper);
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "detail.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await pdf.save()),
  });
  const surface = page.getByTestId("drawing-surface");
  await expect(surface).toBeVisible();
  const original = await surface.elementHandle();
  const canvas = page.locator(".sheet canvas");
  await expect(canvas).toHaveAttribute("width", "445");
  await page.getByLabel("Zoom in", { exact: true }).click();
  await expect(canvas).toHaveAttribute("width", "495");
  expect(
    await surface.evaluate((node, before) => node === before, original),
  ).toBe(true);
  expect(
    await canvas.evaluate((node) => node.getBoundingClientRect().width),
  ).toBe(495);
});
