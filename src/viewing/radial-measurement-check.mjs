import { expect } from "@playwright/test";
import { PDFDocument, PDFName, PDFNumber, degrees } from "pdf-lib";

export async function expectRadialCaptions(page) {
  const surface = page.getByTestId("drawing-surface");
  for (const [kind, caption] of [
    ["radius", "R 10'-0\""],
    ["diameter", "⌀ 20'-0\""],
  ])
    await expect(
      surface.locator(
        `[data-measurement-kind="${kind}"] [data-measurement-caption="total"]`,
      ),
    ).toHaveText(caption);
}

export async function verifyRadialMeasurements(page) {
  const pdf = await PDFDocument.create();
  const sheet = pdf.addPage([360, 320]);
  sheet.setCropBox(20, 30, 250, 220);
  sheet.setRotation(degrees(90));
  sheet.node.set(PDFName.of("UserUnit"), PDFNumber.of(2));
  const original = await pdf.save();
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "directional-dimensions.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(original),
  });
  const surface = page.getByTestId("drawing-surface");
  await expect(surface).toBeVisible();
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await expect(
    page.locator(".view-controls").getByText("100%", { exact: true }),
  ).toBeVisible();
  await expect(surface).toBeVisible();
  await page
    .getByRole("button", { name: "Set drawing scale", exact: true })
    .click();
  const scale = page.getByRole("dialog", { name: "Page scale", exact: true });
  await scale.getByText("Scale presets", { exact: true }).click();
  await scale.getByLabel("Scale preset").selectOption("arch-96");
  await scale.getByLabel("Separate horizontal and vertical scales").check();
  await scale.getByLabel("Vertical scale denominator").fill("192");
  await scale.getByLabel("Length format").selectOption("feet-inches");
  await scale
    .getByRole("button", { name: "Apply to this page", exact: true })
    .click();

  const { x, y } = await surface.boundingBox();
  const click = (u, v) => page.mouse.click(x + u, y + v);
  const live = page.getByLabel("Live measurement", { exact: true });
  const rows = page.locator("tbody tr");
  const radius = page.getByRole("button", { name: "Radius", exact: true });
  await radius.click();
  await click(80, 90);
  await click(80, 90);
  await expect(live).toContainText("1 placed point(s)");
  await expect(rows).toHaveCount(0);
  await radius.press("Escape");
  await expect(live).toHaveCount(0);
  await expect(rows).toHaveCount(0);

  await radius.click();
  await click(80, 90);
  await expect(live).toContainText("Choose an edge point");
  // Physical paper is calibrated at 9 pt/ft horizontally and 4.5 pt/ft vertically.
  await page.mouse.move(x + 152, y + 117);
  await expect(live).toContainText("Radius: 10'-0\"");
  await click(152, 117);
  await expect(rows).toHaveCount(1);
  await expect(live).toHaveCount(0);

  await page.getByRole("button", { name: "Diameter", exact: true }).click();
  await click(90, 210);
  await expect(live).toContainText("Choose the opposite edge");
  await page.mouse.move(x + 198, y + 282);
  await expect(live).toContainText("Diameter: 20'-0\"");
  await click(198, 282);
  await expect(rows).toHaveCount(2);
  await expectRadialCaptions(page);

  await page.getByRole("button", { name: "Select", exact: true }).click();
  const diameter = rows.filter({ hasText: "diameter" });
  await diameter.click();
  await expect(page.getByTestId("vertex-1")).toBeVisible();
  await page.mouse.move(x + 198, y + 282);
  await page.mouse.down();
  await page.mouse.move(x + 198, y + 237);
  await page.mouse.up();
  await expect(diameter).not.toContainText("20'-0\"");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(diameter).toContainText("20'-0\"");
  await expectRadialCaptions(page);
  await rows.filter({ hasText: "radius" }).click();
  const rotation = page.getByLabel("Caption rotation (° clockwise)");
  await rotation.fill("31");
  await rotation.press("Enter");
  await expect(
    surface.locator(
      '[data-measurement-kind="radius"] [data-measurement-caption="total"]',
    ),
  ).toHaveAttribute("transform", /^rotate\(3[01]/);
  await page.keyboard.press("Escape");
  return original;
}
