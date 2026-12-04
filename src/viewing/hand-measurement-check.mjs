import { expect } from "@playwright/test";
import { PDFDocument } from "pdf-lib";

// Browsers quantize scroll positions and sheet offsets to CSS pixels. Compare
// the visible anchor in pixels, not a fraction of a platform-dependent page size.
export function expectCursorAnchor(before, after, point) {
  for (const [axis, size] of [
    ["x", "width"],
    ["y", "height"],
  ]) {
    const restored =
      after[axis] + ((point[axis] - before[axis]) * after[size]) / before[size];
    expect(Math.abs(restored - point[axis])).toBeLessThanOrEqual(1.25);
  }
}

export async function verifyHandAndPolylength(page) {
  const pdf = await PDFDocument.create();
  pdf
    .addPage([1400, 1000])
    .drawText("Synthetic hand and polylength test", { x: 100, y: 900 });
  const original = await pdf.save();
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "hand-measurement.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(original),
  });
  const surface = page.getByTestId("drawing-surface"),
    host = page.locator(".viewport");
  await expect(surface).toBeVisible();
  const frame = await host.boundingBox();
  const cursor = {
    x: frame.x + frame.width / 2,
    y: frame.y + frame.height / 2,
  };
  await page.getByRole("button", { name: "Hand", exact: true }).click();
  const before = await host.evaluate((e) => ({
    x: e.scrollLeft,
    y: e.scrollTop,
  }));
  await page.mouse.move(cursor.x, cursor.y);
  await page.mouse.down();
  await page.mouse.move(cursor.x - 100, cursor.y - 80, { steps: 5 });
  await page.mouse.up();
  await expect
    .poll(() => host.evaluate((e) => e.scrollLeft))
    .toBeCloseTo(before.x + 100, 0);
  await expect
    .poll(() => host.evaluate((e) => e.scrollTop))
    .toBeCloseTo(before.y + 80, 0);
  await expect(page.locator("tbody tr")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Undo", exact: true }),
  ).toBeDisabled();
  const oldBox = await surface.boundingBox();
  await page.mouse.move(cursor.x, cursor.y);
  await page.mouse.wheel(0, -200);
  await expect
    .poll(async () => (await surface.boundingBox()).width)
    .toBeGreaterThan(oldBox.width * 1.4);
  await expect(surface).toBeVisible();
  const zoomed = await surface.boundingBox();
  expectCursorAnchor(oldBox, zoomed, cursor);
  await page.keyboard.down("Control");
  const top = await host.evaluate((e) => e.scrollTop);
  await page.mouse.wheel(0, 30);
  await page.keyboard.up("Control");
  await expect
    .poll(() => host.evaluate((e) => e.scrollTop))
    .toBeGreaterThan(top + 20);
  expect((await surface.boundingBox()).width).toBeCloseTo(zoomed.width, 0);

  await page
    .getByRole("button", { name: "Set drawing scale", exact: true })
    .click();
  const scale = page.getByRole("dialog", { name: "Page scale", exact: true });
  await scale.getByText("Scale presets", { exact: true }).click();
  await scale
    .getByLabel("Scale preset", { exact: true })
    .selectOption("arch-96");
  await scale.getByLabel("Separate horizontal and vertical scales").check();
  await scale.getByLabel("Vertical scale denominator").fill("192");
  await scale.getByLabel("Length format").selectOption("feet-inches");
  await scale.getByLabel("Fraction precision").selectOption("32");
  await scale
    .getByRole("button", { name: "Apply to this page", exact: true })
    .click();
  await page.getByRole("button", { name: "Polylength", exact: true }).click();
  const zoom = (await surface.boundingBox()).width / 1400;
  await page.mouse.click(cursor.x, cursor.y);
  await page.mouse.move(cursor.x + 9 * zoom, cursor.y);
  const live = page.getByLabel("Live measurement", { exact: true });
  await expect(live).toContainText("1'-0\"");
  await expect(live).toContainText("1 placed point(s)");
  // Temporary pan must retain the tool and the unfinished polyline, without vertices.
  await page.keyboard.down("Space");
  const panStart = await host.evaluate((e) => e.scrollLeft);
  await page.mouse.down();
  await page.mouse.move(cursor.x - 30, cursor.y, { steps: 3 });
  await page.mouse.up();
  await page.keyboard.up("Space");
  await expect
    .poll(() => host.evaluate((e) => e.scrollLeft))
    .toBeGreaterThan(panStart + 20);
  await expect(live).toContainText("1 placed point(s)");
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(cursor.x - 50, cursor.y - 15, { steps: 3 });
  await page.mouse.up({ button: "middle" });
  await expect(live).toContainText("1 placed point(s)");
  await page.keyboard.press("Backspace");
  await expect(live).toHaveCount(0);

  // Exact nine-PDF-unit segments: 1 foot horizontally, 2 feet vertically.
  await page.mouse.click(cursor.x, cursor.y);
  await page.mouse.click(cursor.x + 9 * zoom, cursor.y);
  await page.mouse.move(cursor.x + 9 * zoom, cursor.y + 9 * zoom);
  await expect(live).toContainText("3'-0\"");
  await expect(live).toContainText("Segment: 2'-0\"");
  await page.mouse.dblclick(cursor.x + 9 * zoom, cursor.y + 9 * zoom);
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(live).toHaveCount(0);
  await expect(page.locator("tbody tr")).toContainText("3'-0\"");
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await page.locator("tbody tr").click();
  await page.getByLabel("Show segment lengths", { exact: true }).check();
  await expect(
    surface.locator('[data-measurement-caption="segment"]'),
  ).toHaveCount(2);
  await expect(
    surface.locator('[data-measurement-caption="segment"]').nth(0),
  ).toHaveText("1'-0\"");
  await expect(
    surface.locator('[data-measurement-caption="segment"]').nth(1),
  ).toHaveText("2'-0\"");
  await page.getByLabel("Show caption", { exact: true }).uncheck();
  await expect(surface.locator("[data-measurement-caption]")).toHaveCount(0);
  await expect(page.locator("tbody tr")).toContainText("3'-0\"");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(surface.locator("[data-measurement-caption]")).toHaveCount(3);
  await page.locator("tbody tr").click();
  await page.getByLabel("Include label", { exact: true }).check();
  await page.getByLabel("Label / comment", { exact: true }).fill("Conduit");
  await expect(
    surface.locator('[data-measurement-caption="total"]'),
  ).toContainText("Conduit · 3'-0\"");
  return original;
}
