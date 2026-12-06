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
  await page.mouse.click(cursor.x - 45, cursor.y + 25);
  await expect(surface).toBeFocused();
  const selectPanStart = await host.evaluate((e) => e.scrollLeft);
  await page.keyboard.down("Space");
  await page.mouse.down();
  await page.mouse.move(cursor.x - 75, cursor.y + 25, { steps: 3 });
  await page.mouse.up();
  await page.keyboard.up("Space");
  await expect
    .poll(() => host.evaluate((e) => e.scrollLeft))
    .toBeGreaterThan(selectPanStart + 20);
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

export async function readCaptionLayout(page) {
  const captions = page
    .getByTestId("drawing-surface")
    .locator("[data-measurement-caption]");
  await expect(captions).toHaveCount(3);
  return captions.evaluateAll((nodes) =>
    nodes.map((node) => ({
      x: Number(node.getAttribute("x")),
      y: Number(node.getAttribute("y")),
      rotation: Number(
        node.getAttribute("transform")?.match(/^rotate\(([^ ]+)/)?.[1] ?? 0,
      ),
    })),
  );
}

export async function verifyCaptionEditing(page) {
  const surface = page.getByTestId("drawing-surface");
  const total = surface.locator('[data-measurement-caption="total"]');
  const segments = surface.locator('[data-measurement-caption="segment"]');
  const target = page.getByLabel("Caption to edit");
  const angle = page.getByLabel("Caption rotation (° clockwise)");
  const drag = async (caption, dx, dy, beforeRelease) => {
    await expect(caption).toBeInViewport();
    const box = await caption.boundingBox();
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 4 });
    await beforeRelease?.();
    await page.mouse.up();
  };
  const rotate = async (value) => {
    await angle.fill(String(value));
    await angle.press("Enter");
  };
  const automatic = await readCaptionLayout(page);
  const zoom = (await surface.boundingBox()).width / 1400;
  await drag(total, 115, -80);
  const movedTotal = await readCaptionLayout(page);
  // Pointer events and browser layout can quantize fractional CSS positions.
  expect(
    Math.abs((movedTotal[2].x - automatic[2].x) * zoom - 115),
  ).toBeLessThanOrEqual(1.25);
  expect(
    Math.abs((movedTotal[2].y - automatic[2].y) * zoom + 80),
  ).toBeLessThanOrEqual(1.25);
  expect(movedTotal.slice(0, 2)).toEqual(automatic.slice(0, 2));
  // Typing an angle leaves a single undo item and keeps the placement pivot.
  await angle.fill("");
  await angle.pressSequentially("36");
  expect(await readCaptionLayout(page)).toEqual(movedTotal);
  await angle.press("Enter");
  await expect(angle).toHaveValue("36");
  let layout = await readCaptionLayout(page);
  expect(layout[2].rotation).toBeCloseTo(36, 8);
  expect(layout[2].x).toBeCloseTo(movedTotal[2].x, 8);
  expect(layout[2].y).toBeCloseTo(movedTotal[2].y, 8);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  expect(await readCaptionLayout(page)).toEqual(movedTotal);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  expect(await readCaptionLayout(page)).toEqual(layout);
  await drag(segments.first(), -74, 65);
  await expect(target).toHaveValue("0");
  await rotate(-28);
  layout = await readCaptionLayout(page);
  expect(
    Math.abs((layout[0].x - automatic[0].x) * zoom + 74),
  ).toBeLessThanOrEqual(1.25);
  expect(
    Math.abs((layout[0].y - automatic[0].y) * zoom - 65),
  ).toBeLessThanOrEqual(1.25);
  expect(layout[0].rotation).toBeCloseTo(-28, 8);
  expect(layout[1]).toEqual(automatic[1]);
  await target.selectOption("1");
  await rotate(22);
  const rotatedOnly = (await readCaptionLayout(page))[1];
  expect(rotatedOnly.x).toBeCloseTo(automatic[1].x, 8);
  expect(rotatedOnly.y).toBeCloseTo(automatic[1].y, 8);
  expect(rotatedOnly.rotation).toBeCloseTo(22, 8);
  await page.getByRole("button", { name: "Reset caption placement" }).click();
  expect(await readCaptionLayout(page)).toEqual(layout);
  for (const cancel of [
    () => page.keyboard.press("Escape"),
    () =>
      surface.dispatchEvent("pointercancel", {
        pointerId: 1,
        pointerType: "mouse",
      }),
  ]) {
    await drag(total, 45, 30, async () => {
      expect((await readCaptionLayout(page))[2].x).not.toBeCloseTo(layout[2].x);
      await cancel();
    });
    expect(await readCaptionLayout(page)).toEqual(layout);
  }
  // Canceled drags leave Reset as the most recent undo item.
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  expect((await readCaptionLayout(page))[1]).toEqual(rotatedOnly);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  expect(await readCaptionLayout(page)).toEqual(layout);
  await expect(page.locator("tbody tr")).toContainText("3'-0\"");
  return layout;
}
