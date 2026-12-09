import { test, expect, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";

async function setFeetScale(page: Page) {
  await page
    .getByRole("button", { name: "Set drawing scale", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Page scale", exact: true });
  // 1:72 in feet makes 72 PDF points exactly 6 ft.
  await dialog
    .getByLabel("Scale denominator (1 : …)", { exact: true })
    .fill("72");
  await dialog.getByLabel("Display units", { exact: true }).selectOption("ft");
  await dialog
    .getByRole("button", { name: "Apply to this page", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
}

test("the pointer readout follows length, polylength and area drafts without persisting hover points", async ({
  page,
}) => {
  const pdf = await PDFDocument.create();
  pdf.addPage([1400, 1000]);
  await page.goto("/");
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "readout.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await pdf.save()),
  });
  const surface = page.getByTestId("drawing-surface"),
    host = page.locator(".viewport"),
    readout = page.getByTestId("cursor-readout"),
    rows = page.locator(".register tbody tr");
  await expect(surface).toBeVisible();
  const sheet = (await surface.boundingBox())!,
    zoom = sheet.width / 1400;
  // Positions are PDF points from the sheet's top-left corner.
  const at = (x: number, y: number) =>
    [sheet.x + x * zoom, sheet.y + y * zoom] as const;
  const overflow = () =>
    host.evaluate((e) => [e.scrollWidth, e.scrollHeight] as const);
  const fitted = await overflow();

  // Without a scale the readout names the problem instead of a number.
  await page.getByRole("button", { name: "Polylength", exact: true }).click();
  await page.mouse.click(...at(200, 200));
  await expect(readout).toHaveCount(0);
  await page.mouse.move(...at(272, 200));
  await expect(readout).toHaveText("ScaleMissing page scale");
  await page.keyboard.press("Escape");
  await expect(readout).toHaveCount(0);
  await expect(rows).toHaveCount(0);

  await setFeetScale(page);

  // Length is drawn by dragging; the readout follows the moving end.
  await page.getByRole("button", { name: "Length", exact: true }).click();
  await page.mouse.move(...at(200, 200));
  await page.mouse.down();
  const [x, y] = at(272, 200);
  await page.mouse.move(x, y, { steps: 4 });
  await expect(readout).toHaveText("Length6 ft");
  // It sits beside the pointer, not in a fixed corner.
  const near = (await readout.boundingBox())!;
  expect(near.x).toBeGreaterThan(x);
  expect(near.x - x).toBeLessThan(40);
  expect(near.y).toBeGreaterThan(y);
  expect(near.y - y).toBeLessThan(40);
  await page.mouse.up();
  await expect(readout).toHaveCount(0);
  await expect(rows).toHaveCount(1);

  await page.getByRole("button", { name: "Polylength", exact: true }).click();
  await page.mouse.click(...at(200, 400));
  await page.mouse.move(...at(272, 400));
  await expect(readout).toHaveText("Segment6 ftTotal6 ft");
  await page.mouse.click(...at(272, 400));
  await page.mouse.move(...at(272, 436));
  await expect(readout).toHaveText("Segment3 ftTotal9 ftAngle90 °");
  // Leaving the sheet ends the hover; returning restores it from placed points.
  await page.mouse.move(sheet.x - 30, sheet.y + 400 * zoom);
  await expect(readout).toHaveCount(0);
  await page.mouse.move(...at(344, 400));
  await expect(readout).toHaveText("Segment6 ftTotal12 ftAngle180 °");
  await page.keyboard.press("Escape");
  await expect(readout).toHaveCount(0);
  // Only the finished length exists; no hover point became a vertex.
  await expect(rows).toHaveCount(1);

  await page.getByRole("button", { name: "Area", exact: true }).click();
  await page.mouse.click(...at(600, 400));
  await page.mouse.move(...at(672, 400));
  await expect(readout).toHaveText("Segment6 ft");
  await page.mouse.click(...at(672, 400));
  await page.mouse.move(...at(672, 472));
  await expect(readout).toHaveText("Segment6 ftArea18 ft²Angle90 °");

  // At the visible corner of the scroll area the readout turns inward. It
  // stays on screen and never adds scroll overflow.
  const visible = (await host.boundingBox())!,
    right = Math.min(visible.x + visible.width, sheet.x + sheet.width),
    bottom = Math.min(visible.y + visible.height, sheet.y + sheet.height);
  await expect(readout).not.toHaveAttribute("data-flip-x");
  await page.mouse.move(right - 30, bottom - 30);
  await expect(readout).toHaveAttribute("data-flip-x", "true");
  await expect(readout).toHaveAttribute("data-flip-y", "true");
  const corner = (await readout.boundingBox())!;
  expect(corner.x + corner.width).toBeLessThan(right - 30);
  expect(corner.y + corner.height).toBeLessThan(bottom - 30);
  expect(corner.x).toBeGreaterThan(visible.x);
  expect(corner.y).toBeGreaterThan(visible.y);
  expect(await overflow()).toEqual(fitted);
  await page.keyboard.press("Escape");
  await expect(readout).toHaveCount(0);
  await expect(rows).toHaveCount(1);

  // The readout can be turned off from the View menu. Drawing is unchanged.
  const setting = async () => {
    await page
      .getByRole("menubar", { name: "Application menu" })
      .getByRole("menuitem", { name: "View", exact: true })
      .click();
    return page
      .getByRole("menu", { name: "View", exact: true })
      .getByRole("menuitemcheckbox", { name: "Pointer Measurement Readout" });
  };
  const shown = await setting();
  await expect(shown).toHaveAttribute("aria-checked", "true");
  await shown.click();
  await expect(page.locator(".statusbar")).toContainText(
    "Pointer measurement readout off.",
  );
  await page.getByRole("button", { name: "Length", exact: true }).click();
  await page.mouse.move(...at(600, 200));
  await page.mouse.down();
  await page.mouse.move(...at(672, 200), { steps: 4 });
  await expect(readout).toHaveCount(0);
  await page.mouse.up();
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1)).toContainText("6 ft");
  // Turning it off is a preference, not an edit, and it outlives the page.
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(rows).toHaveCount(1);
  expect(errors).toEqual([]);
  await page.reload();
  const item = await setting();
  await expect(item).toHaveAttribute("aria-checked", "false");
  await item.click();
  await expect(await setting()).toHaveAttribute("aria-checked", "true");
});
