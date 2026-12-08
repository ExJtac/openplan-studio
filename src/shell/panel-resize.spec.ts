import { test, expect, type Page } from "@playwright/test";

const key = "openplan.panel-sizes.v1";
const extent = (page: Page, selector: string, side: "width" | "height") =>
  page
    .locator(selector)
    .evaluate((el, s) => el.getBoundingClientRect()[s], side);
const sizes = async (page: Page) => ({
  left: await extent(page, ".left-panel-content", "width"),
  right: await extent(page, ".right-panel", "width"),
  bottom: await extent(page, ".register", "height"),
});
const openSample = async (page: Page) => {
  await page.getByRole("button", { name: "Open sample drawing" }).click();
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
};

test("workspace panels resize by keyboard and drag, keep the drawing area, reset and persist", async ({
  page,
}) => {
  await page.goto("/");
  await page.evaluate((k) => localStorage.removeItem(k), key);
  await page.reload();
  await openSample(page);
  const left = page.getByRole("separator", { name: "Resize left panel" });
  const right = page.getByRole("separator", {
    name: "Resize properties panel",
  });
  const bottom = page.getByRole("separator", { name: "Resize markups list" });
  expect(await sizes(page)).toEqual({ left: 197, right: 240, bottom: 198 });
  await expect(left).toHaveAttribute("aria-valuenow", "197");
  await expect(left).toHaveAttribute("aria-orientation", "vertical");
  await expect(bottom).toHaveAttribute("aria-orientation", "horizontal");

  // Arrow keys follow the direction each panel edge moves.
  await left.focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowLeft");
  await right.focus();
  await page.keyboard.press("ArrowLeft");
  await bottom.focus();
  await page.keyboard.press("ArrowUp");
  expect(await sizes(page)).toEqual({ left: 213, right: 256, bottom: 214 });
  await expect(left).toHaveAttribute("aria-valuenow", "213");

  // Home and End reach the limits.
  await left.focus();
  await page.keyboard.press("Home");
  expect((await sizes(page)).left).toBe(160);
  await page.keyboard.press("End");
  expect((await sizes(page)).left).toBe(420);

  // Dragging the properties edge left widens that panel.
  const box = (await right.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 60, box.y + 40, { steps: 4 });
  await page.mouse.up();
  expect((await sizes(page)).right).toBe(316);
  await page.mouse.move(box.x - 300, box.y + 80);
  expect((await sizes(page)).right).toBe(316);

  // Sizes are workspace view state: they survive a reload and add no undo.
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();
  await page.reload();
  await openSample(page);
  expect(await sizes(page)).toEqual({ left: 420, right: 316, bottom: 214 });

  // A small window keeps room for the drawing and never scrolls sideways.
  await page.setViewportSize({ width: 900, height: 700 });
  await left.focus();
  await page.keyboard.press("Home");
  await page.keyboard.press("End");
  await right.focus();
  await page.keyboard.press("End");
  await bottom.focus();
  await page.keyboard.press("End");
  const small = await sizes(page);
  expect(small.left).toBeGreaterThanOrEqual(160);
  expect(small.right).toBeGreaterThanOrEqual(200);
  expect(await extent(page, ".center", "width")).toBeGreaterThanOrEqual(319);
  expect(small.bottom).toBeGreaterThan(214);
  expect(
    await page.evaluate(() => {
      const status = document.querySelector(".statusbar")!;
      return (
        document.documentElement.scrollWidth <= window.innerWidth &&
        status.getBoundingClientRect().bottom <= window.innerHeight + 0.5
      );
    }),
  ).toBe(true);
  await page.setViewportSize({ width: 1440, height: 1050 });

  // Enter or a double-click restores a default.
  await left.dblclick();
  await bottom.focus();
  await page.keyboard.press("Enter");
  await right.focus();
  await page.keyboard.press("Enter");
  expect(await sizes(page)).toEqual({ left: 197, right: 240, bottom: 198 });

  // A hidden panel offers no handle.
  await page.keyboard.press("Shift+F4");
  await expect(left).toBeHidden();
  await expect(right).toBeHidden();
  await expect(bottom).toBeHidden();
  await page.keyboard.press("Shift+F4");
  await expect(right).toBeVisible();
});
