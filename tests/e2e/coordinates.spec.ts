import { test, expect } from "@playwright/test";
import { PDFDocument, PDFName, PDFNumber, degrees } from "pdf-lib";
import { PNG } from "pngjs";
function redBounds(bytes: Buffer) {
  const p = PNG.sync.read(bytes);
  let left = p.width,
    top = p.height,
    right = -1,
    bottom = -1;
  for (let y = 0; y < p.height; y++)
    for (let x = 0; x < p.width; x++) {
      const i = (y * p.width + x) * 4;
      if (p.data[i] > 150 && p.data[i + 1] < 125 && p.data[i + 2] < 125) {
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x);
        bottom = Math.max(bottom, y);
      }
    }
  expect(right).toBeGreaterThan(left);
  return [left, top, right, bottom];
}
test("flattened export preserves crop offsets, UserUnit and all page rotations", async ({
  page,
}, info) => {
  const pdf = await PDFDocument.create();
  for (const r of [0, 90, 180, 270]) {
    const p = pdf.addPage([400, 300]);
    p.setCropBox(20, 30, 240, 180);
    p.setRotation(degrees(r));
    p.node.set(PDFName.of("UserUnit"), PDFNumber.of(2));
  }
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "coordinate-fixture.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await pdf.save()),
  });
  const before: number[][] = [];
  for (let i = 0; i < 4; i++) {
    await expect(page.getByTestId("drawing-surface")).toBeVisible();
    await page.getByRole("button", { name: "Rectangle", exact: true }).click();
    const b = (await page.getByTestId("drawing-surface").boundingBox())!;
    await page.mouse.move(b.x + b.width * 0.2, b.y + b.height * 0.25);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width * 0.65, b.y + b.height * 0.7);
    await page.mouse.up();
    await page.keyboard.press("Escape");
    before.push(redBounds(await page.getByTestId("sheet").screenshot()));
    if (i < 3)
      await page
        .getByRole("button", { name: "Next page", exact: true })
        .click();
  }
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export PDF", exact: true }).click();
  const result = await download;
  const file = info.outputPath("coordinates.pdf");
  await result.saveAs(file);
  page.on("dialog", (d) => d.accept());
  await page.getByLabel("Open PDF or project").setInputFiles(file);
  await expect(
    page.getByText("Document opened locally", { exact: true }),
  ).toBeVisible();
  for (let i = 0; i < 4; i++) {
    await expect(page.getByTestId("drawing-surface")).toBeVisible();
    const after = redBounds(await page.getByTestId("sheet").screenshot());
    for (let j = 0; j < 4; j++)
      expect(Math.abs(before[i][j] - after[j])).toBeLessThanOrEqual(2);
    if (i < 3)
      await page
        .getByRole("button", { name: "Next page", exact: true })
        .click();
  }
});
