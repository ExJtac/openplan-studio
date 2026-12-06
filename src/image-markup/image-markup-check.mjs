import { expect } from "@playwright/test";
import { PDFDocument, PDFName, PDFNumber, degrees, rgb } from "pdf-lib";

export const pngName = "Transparent field detail.png";
export const jpegName = "Oriented field photo.jpg";

export async function imageFixturePDF() {
  const pdf = await PDFDocument.create();
  const sheet = pdf.addPage([360, 320]);
  sheet.setCropBox(20, 30, 250, 220);
  sheet.setRotation(degrees(90));
  sheet.node.set(PDFName.of("UserUnit"), PDFNumber.of(2));
  sheet.drawLine({
    start: { x: 75, y: 65 },
    end: { x: 75, y: 158 },
    thickness: 4,
    color: rgb(0.08, 0.24, 0.8),
  });
  return pdf.save();
}

export async function imageFiles(page) {
  const images = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 96;
    canvas.height = 60;
    const context = canvas.getContext("2d");
    context.fillStyle = "#ee851c";
    context.fillRect(0, 0, 96, 60);
    context.clearRect(31, 18, 54, 28);
    context.fillStyle = "rgba(238, 133, 28, 0.5)";
    context.fillRect(67, 18, 18, 28);
    const png = canvas.toDataURL("image/png").split(",")[1];
    canvas.width = 120;
    canvas.height = 72;
    for (const [x, y, color] of [
      [0, 0, "#d52129"],
      [60, 0, "#28b454"],
      [0, 36, "#3158d1"],
      [60, 36, "#f5d925"],
    ]) {
      context.fillStyle = color;
      context.fillRect(x, y, 60, 36);
    }
    return { png, jpeg: canvas.toDataURL("image/jpeg", 0.98).split(",")[1] };
  });
  const jpeg = Buffer.from(images.jpeg, "base64");
  // EXIF 5 transposes raw axes, moving the blue corner to upper right.
  const exif = Buffer.from([
    0x45, 0x78, 0x69, 0x66, 0, 0, 0x49, 0x49, 42, 0, 8, 0, 0, 0, 1, 0, 0x12, 1,
    3, 0, 1, 0, 0, 0, 5, 0, 0, 0, 0, 0, 0, 0,
  ]);
  return [
    {
      name: pngName,
      mimeType: "image/png",
      buffer: Buffer.from(images.png, "base64"),
    },
    {
      name: jpegName,
      mimeType: "image/jpeg",
      buffer: Buffer.concat([
        jpeg.subarray(0, 2),
        Buffer.from([0xff, 0xe1, 0, exif.length + 2]),
        exif,
        jpeg.subarray(2),
      ]),
    },
  ];
}

export async function expectImages(page, count = 2) {
  const surface = page.getByTestId("drawing-surface");
  await expect(surface.locator("[data-image-frame] image")).toHaveCount(count);
  const rows = page.locator("tbody tr").filter({
    hasText: /Transparent field detail\.png|Oriented field photo\.jpg/,
  });
  await expect(rows).toHaveCount(count);
}

export async function verifyImageMarkup(page, capture) {
  const bytes = await imageFixturePDF();
  const files = await imageFiles(page);
  const open = page.getByLabel("Open PDF or project");
  await open.setInputFiles({
    name: "Image detail sheet.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(bytes),
  });
  await expect(
    page.getByRole("tab", { name: "Image detail sheet.pdf", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByText("Document opened locally", { exact: true }),
  ).toBeVisible();
  const surface = page.getByTestId("drawing-surface");
  const button = (name) => page.getByRole("button", { name, exact: true });
  const status = page.getByLabel("Image placement");
  const anchor = surface.getByTestId("image-placement-point");
  const fileInput = page.getByLabel("Choose local PNG or JPEG");
  const undo = process.platform === "darwin" ? "Meta+z" : "Control+z";
  const revealPaperPoints = (...points) =>
    surface.evaluate(async (svg, points) => {
      const viewport = svg.closest(".viewport");
      const clip = viewport.getBoundingClientRect();
      const left = clip.left + viewport.clientLeft;
      const top = clip.top + viewport.clientTop;
      const paper = svg.viewBox.baseVal;
      const project = () => {
        const rect = svg.getBoundingClientRect();
        return points.map(([x, y]) => ({
          x: rect.left + (x * rect.width) / paper.width,
          y: rect.top + (y * rect.height) / paper.height,
        }));
      };
      const margin = 12;
      const offset = (values, start, length) => {
        const low = Math.min(...values);
        const high = Math.max(...values);
        if (low < start + margin) return low - start - margin;
        return Math.max(0, high - (start + length - margin));
      };
      const projected = project();
      const dx = offset(
        projected.map((point) => point.x),
        left,
        viewport.clientWidth,
      );
      const dy = offset(
        projected.map((point) => point.y),
        top,
        viewport.clientHeight,
      );
      if (dx || dy) {
        // Complete any scroll before the actual move, which supplies the
        // fresh hover point after the editor invalidates it on scroll.
        viewport.scrollBy(dx, dy);
        await new Promise(requestAnimationFrame);
      }
      const visible = project();
      for (const { x, y } of visible) {
        if (!svg.contains(document.elementFromPoint(x, y)))
          throw new Error(
            `Image fixture paper point is clipped at client (${x}, ${y}).`,
          );
      }
      return visible;
    }, points);
  const click = async (point) => {
    const [client] = await revealPaperPoints(point);
    await page.mouse.click(client.x, client.y);
  };
  const choose = async (file) => {
    await button("Image").press("Enter");
    await fileInput.setInputFiles(file);
    await expect(status).toHaveText("Choose the first image corner");
  };
  const drag = async (from, to) => {
    const [start, end] = await revealPaperPoints(from, to);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 3 });
    await page.mouse.up();
  };

  const first = [84, 62],
    opposite = [242, 164];
  await choose(files[0]);
  await click(first);
  await expect(anchor).toHaveCount(1);
  await click([opposite[0], first[1]]);
  await expect(status.getByRole("alert")).toContainText(
    "positive width and height",
  );
  await expect(status).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Escape");
  await expect(anchor).toHaveCount(0);
  await expect(button("Undo")).toBeDisabled();

  await choose(files[0]);
  await click(first);
  await expect(anchor).toHaveCount(1);
  const [preview] = await revealPaperPoints(opposite);
  await page.mouse.move(preview.x, preview.y);
  await expect(surface.locator("[data-image-frame] image")).toHaveCount(1);
  await expect(page.locator("tbody tr")).toHaveCount(0);
  if (capture) await capture();
  await click(opposite);
  await expectImages(page, 1);
  const handle = surface.getByTestId("image-corner-handle");
  await expect(handle).toBeVisible();
  const initial = await handle.getAttribute("cx");
  const far = await handle.evaluate((node) => [
    node.cx.baseVal.value,
    node.cy.baseVal.value,
  ]);
  await drag(far, [far[0] + 32, far[1] + 20]);
  await expect(handle).not.toHaveAttribute("cx", initial);
  await page.keyboard.press(undo);
  await page.locator("tbody tr").filter({ hasText: pngName }).click();
  await expect(handle).toHaveAttribute("cx", initial);
  await drag([105, 82], [125, 98]);
  await expect(handle).not.toHaveAttribute("cx", initial);
  await page.keyboard.press(undo);

  await choose(files[1]);
  await click([274, 56]);
  await click([360, 191]);
  await expectImages(page);
  return { bytes, files };
}
