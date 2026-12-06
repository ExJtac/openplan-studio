import { expect } from "@playwright/test";
import { PDFDocument, PDFName, PDFNumber, degrees, rgb } from "pdf-lib";

export const boxText = "⌀48 ±0.2 mm near wall frame\n\nSlope 3°\n";
const top = { x: 142, y: 26 };
const corner = { x: 258, y: 56 };
const undo = process.platform === "darwin" ? "Meta+z" : "Control+z";

export async function textBoxFixture() {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([360, 320]);
  page.setCropBox(20, 30, 250, 220);
  page.setRotation(degrees(90));
  page.node.set(PDFName.of("UserUnit"), PDFNumber.of(2));
  page.drawLine({
    start: { x: 55, y: 91 },
    end: { x: 55, y: 168 },
    thickness: 2,
    color: rgb(0.08, 0.22, 0.7),
  });
  return pdf.save();
}

export async function expectTextBox(page) {
  const row = page.locator("tbody tr").filter({ hasText: "⌀48" });
  await expect(row).toHaveCount(1);
  await expect(row.locator("td").nth(0)).toHaveText("Text box");
  const shape = page.getByTestId("drawing-surface").locator("[data-text-box]");
  await expect(shape).toHaveCount(1);
  await expect(shape.locator("line")).toHaveCount(0);
  await expect(shape.locator(":scope > path")).toHaveCount(0);
  await expect(shape.locator("[data-text-box-ink] path").first()).toBeVisible();
  await expect(shape.locator("[data-text-box-warning]")).toHaveCount(0);
}

export async function verifyTextBox(page, capture) {
  const original = await textBoxFixture();
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "Text box layout.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(original),
  });
  await expect(
    page.getByRole("tab", { name: "Text box layout.pdf", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByText("Document opened locally", { exact: true }),
  ).toBeVisible();
  const button = (name) => page.getByRole("button", { name, exact: true });
  const surface = page.getByTestId("drawing-surface");
  const step = page.getByLabel("Text box placement");
  const staged = surface.getByTestId("text-box-placement-point");
  const shape = surface.locator("[data-text-box]");
  const rows = page.locator("tbody tr");
  const create = page.getByRole("dialog", {
    name: "Create text box",
    exact: true,
  });
  const edit = page.getByRole("dialog", { name: "Edit text box", exact: true });
  const textField = (dialog) =>
    dialog.getByRole("textbox", { name: "Text box text", exact: true });
  const resize = surface.getByTestId("text-box-corner-handle");
  const click = (position) => surface.click({ position });
  const hover = (position) => surface.hover({ position });
  const drag = async (from, to) => {
    const bounds = await surface.boundingBox();
    await page.mouse.move(bounds.x + from.x, bounds.y + from.y);
    await page.mouse.down();
    await page.mouse.move(bounds.x + to.x, bounds.y + to.y, { steps: 3 });
    await page.mouse.up();
  };

  await button("Zoom in").click();
  await expect(
    page.locator(".view-controls").getByText("100%", { exact: true }),
  ).toBeVisible();
  await button("Text box").press("Enter");
  await expect(step).toHaveText("Choose the first text box corner");
  await click(top);
  await expect(staged).toHaveCount(1);
  await page.keyboard.press("Backspace");
  await expect(staged).toHaveCount(0);
  await click(top);
  await click({ x: corner.x, y: top.y });
  await expect(step.getByRole("alert")).toContainText(
    "positive width and height",
  );
  await expect(step).toBeInViewport({ ratio: 1 });
  await hover(corner);
  await expect(shape).toHaveCount(1);
  await expect(shape.locator("[data-text-box-ink]")).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(rows).toHaveCount(0);
  await click(corner);
  await expect(textField(create)).toBeFocused();
  await textField(create).fill("Discard this note");
  await page.keyboard.press("Escape");
  await expect(surface).toBeFocused();
  await expect(button("Undo")).toBeDisabled();
  await click(top);
  await click(corner);
  await textField(create).fill(boxText);
  await create.getByLabel("Text alignment").selectOption("center");
  await expect(button("Apply text box")).toBeDisabled();
  if (capture) await capture("overflow-dialog");
  await button("Fit height").press("Enter");
  await expect(button("Apply text box")).toBeFocused();
  await button("Apply text box").press("Enter");
  await expectTextBox(page);
  await expect(rows.first().locator("td").nth(2)).toHaveText("—");
  await expect(surface.getByTestId("text-box-tip-handle")).toHaveCount(0);
  await expect(surface.getByTestId("text-box-box-handle")).toHaveCount(0);
  expect(Number(await resize.getAttribute("cy"))).toBeGreaterThan(top.y + 78);

  await drag({ x: 149, y: 46 }, { x: 163, y: 55 });
  expect(Number(await resize.getAttribute("cx"))).toBeCloseTo(corner.x + 14, 0);
  await button("Undo").click();
  await rows.first().click();
  expect(Number(await resize.getAttribute("cx"))).toBeCloseTo(corner.x, 0);
  const bottom = Number(await resize.getAttribute("cy"));
  await drag({ x: corner.x, y: bottom }, corner);
  await expect(shape.locator("[data-text-box-warning]")).toHaveCount(1);
  await button("Edit text box").press("Enter");
  await expect(textField(edit)).toHaveValue(boxText);
  await textField(edit).evaluate((node) =>
    node.setSelectionRange(node.value.length, node.value.length),
  );
  await page.keyboard.insertText("X");
  await expect(textField(edit)).toHaveValue(`${boxText}X`);
  await textField(edit).press(undo);
  await expect(textField(edit)).toHaveValue(boxText);
  await button("Fit height").press("Enter");
  await button("Apply text box").press("Enter");
  await expect(button("Edit text box")).toBeFocused();
  await expectTextBox(page);
  await page.getByRole("checkbox", { name: "Snap to Markup" }).check();
  await button("Line").click();
  await hover({ x: (top.x + corner.x) / 2, y: top.y - 5 });
  await expect(surface.getByTestId("markup-snap-guide")).toHaveAttribute(
    "data-target-kind",
    "midpoint",
  );
  await page.keyboard.press("Escape");
  await expectTextBox(page);
  if (capture) await capture("authored");
  return original;
}
