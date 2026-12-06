import { expect } from "@playwright/test";
import { PDFDocument, PDFName, PDFNumber, degrees, rgb } from "pdf-lib";

export const calloutText = "⌀20 ±0.5 mm\n\nSlope 5°\n";
const tip = { x: 75, y: 99 };
const top = { x: 112, y: 51 };
const corner = { x: 270, y: 75 };
const textSize = 12;
const undo = process.platform === "darwin" ? "Meta+z" : "Control+z";
const redo = process.platform === "darwin" ? "Meta+Shift+z" : "Control+Shift+z";

export async function expectCallout(page) {
  await expect(page.locator("tbody tr").filter({ hasText: "⌀20" })).toHaveCount(
    1,
  );
  const ink = page.getByTestId("drawing-surface").locator("[data-callout-ink]");
  await expect(ink).toHaveCount(1);
  await expect(ink.locator("path").first()).toBeVisible();
  await expect(ink.locator("[data-callout-warning]")).toHaveCount(0);
}

export async function verifyCallout(
  page,
  capture,
  verifyBlockedExport = false,
) {
  const pdf = await PDFDocument.create();
  const sheet = pdf.addPage([360, 320]);
  sheet.setCropBox(20, 30, 250, 220);
  sheet.setRotation(degrees(90));
  sheet.node.set(PDFName.of("UserUnit"), PDFNumber.of(2));
  sheet.drawLine({
    start: { x: 66, y: 83 },
    end: { x: 66, y: 174 },
    thickness: 2,
    color: rgb(0.09, 0.25, 0.78),
  });
  pdf.addPage([320, 300]);
  const original = await pdf.save();
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "Clearance callout.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(original),
  });
  const tab = page.getByRole("tab", {
    name: "Clearance callout.pdf",
    exact: true,
  });
  await expect(tab).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByText("Document opened locally", { exact: true }),
  ).toBeVisible();
  const button = (name) => page.getByRole("button", { name, exact: true });
  const surface = page.getByTestId("drawing-surface");
  const step = page.getByLabel("Callout placement");
  const rows = page.locator("tbody tr");
  const geometry = surface.locator("[data-callout]");
  const draftPoints = surface.getByTestId("callout-placement-point");
  const creation = page.getByRole("dialog", {
    name: "Create callout",
    exact: true,
  });
  const editor = page.getByRole("dialog", {
    name: "Edit callout text",
    exact: true,
  });
  const edit = button("Edit callout text");
  const changeSize = (dialog) => dialog.getByLabel("Text size (pt)");
  const textField = (dialog) =>
    dialog.getByRole("textbox", { name: "Callout text", exact: true });
  const snap = page.getByRole("checkbox", { name: "Snap to Markup" });
  const tipHandle = surface.getByTestId("callout-tip-handle");
  const boxHandle = surface.getByTestId("callout-box-handle");
  const boxCorner = surface.getByTestId("callout-corner-handle");
  const click = (position) => surface.click({ position });
  const hover = (position) => surface.hover({ position });
  const reset = async () => {
    await click(tip);
    await click(top);
    await click(corner);
    await expect(creation).toBeVisible();
  };
  const drag = async (handle, position) => {
    await handle.scrollIntoViewIfNeeded();
    const anchor = await handle.boundingBox();
    const box = await surface.boundingBox();
    await page.mouse.move(
      anchor.x + anchor.width / 2,
      anchor.y + anchor.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(box.x + position.x, box.y + position.y, { steps: 3 });
    await page.mouse.up();
  };

  await button("Zoom in").click();
  await expect(
    page.locator(".view-controls").getByText("100%", { exact: true }),
  ).toBeVisible();
  await button("Callout").press("Enter");
  await expect(step).toHaveText("Choose the leader tip");
  await click(tip);
  await click(top);
  await expect(draftPoints).toHaveCount(2);
  await click({ x: corner.x, y: top.y });
  await expect(step.getByRole("alert")).toContainText(
    "positive width and height",
  );
  await expect(step).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Backspace");
  await expect(draftPoints).toHaveCount(1);
  await click(top);
  await hover(corner);
  await expect(geometry).toHaveCount(1);
  await expect(surface.locator("[data-callout-warning]")).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(creation).toHaveCount(0);
  await expect(rows).toHaveCount(0);
  await click(corner);
  await expect(textField(creation)).toBeFocused();
  await creation
    .getByRole("button", { name: "Cancel", exact: true })
    .press("Enter");
  await expect(surface).toBeFocused();
  await expect(button("Undo")).toBeDisabled();

  await reset();
  const input = textField(creation);
  await input.fill("⌀20 📏");
  await expect(
    creation.getByRole("status").filter({ hasText: "U+1F4CF" }),
  ).toBeVisible();
  await expect(button("Apply callout")).toBeDisabled();
  await input.fill(calloutText);
  await expect(input).toHaveValue(calloutText);
  await expect(changeSize(creation)).toHaveValue(String(textSize));
  await creation.getByLabel("Text alignment").selectOption("right");
  await input.press("Control+End");
  await page.keyboard.insertText("Z");
  await expect(input).toHaveValue(`${calloutText}Z`);
  await input.press(undo);
  await expect(input).toHaveValue(calloutText);
  await input.press(redo);
  await expect(input).toHaveValue(`${calloutText}Z`);
  await input.press(undo);
  await expect(input).toHaveValue(calloutText);
  await expect(button("Apply callout")).toBeDisabled();
  if (capture) await capture("overflow-dialog");
  await button("Fit height").press("Enter");
  await expect(button("Apply callout")).toBeFocused();
  await button("Apply callout").press("Enter");
  await expect(creation).toHaveCount(0);
  await expectCallout(page);
  await expect(rows.first().locator("td").nth(2)).toHaveText("—");

  // Tip and box have different owners. An invalid inside-tip edit creates no undo.
  const movedTip = { x: 62, y: 100 };
  await drag(tipHandle, movedTip);
  expect(Number(await tipHandle.getAttribute("cx"))).toBeCloseTo(movedTip.x, 0);
  await button("Undo").click();
  await rows.first().click();
  const boxX = Number(await boxHandle.getAttribute("cx"));
  const boxY = Number(await boxHandle.getAttribute("cy"));
  await drag(boxHandle, { x: boxX + 12, y: boxY + 7 });
  expect(Number(await boxHandle.getAttribute("cx"))).toBeCloseTo(boxX + 12, 0);
  expect(Number(await tipHandle.getAttribute("cx"))).toBeCloseTo(tip.x, 0);
  await button("Undo").click();
  await rows.first().click();
  await drag(tipHandle, { x: boxX - 14, y: boxY - 5 });
  await expect(
    page.getByRole("alert").filter({ hasText: "outside the text box" }),
  ).toBeVisible();
  expect(Number(await tipHandle.getAttribute("cx"))).toBeCloseTo(tip.x, 0);
  await button("Dismiss error").click();
  await button("Undo").click();
  await expect(rows).toHaveCount(0);
  await button("Redo").click();
  await expectCallout(page);
  await rows.first().click();

  const ink = surface.locator("[data-callout-ink] path");
  const inkCount = await ink.count();
  await drag(boxCorner, { x: corner.x, y: corner.y + 3 });
  await expect(surface.locator("[data-callout-warning]")).toHaveCount(1);
  await expect(ink).toHaveCount(inkCount);
  if (verifyBlockedExport) {
    await button("Export PDF").click();
    await expect(
      page.getByRole("alert").filter({ hasText: "⌀20 ±0.5 mm" }),
    ).toContainText("needs a taller box");
    await button("Dismiss error").click();
  }
  await edit.press("Enter");
  await expect(textField(editor)).toHaveValue(calloutText);
  await button("Fit height").press("Enter");
  await expect(button("Apply callout")).toBeFocused();
  await button("Apply callout").press("Enter");
  await expect(edit).toBeFocused();
  await expectCallout(page);
  await edit.press("Enter");
  await textField(editor).fill("Discard this draft");
  await page.keyboard.press("Escape");
  await expect(edit).toBeFocused();
  await expectCallout(page);

  await snap.check();
  await button("Callout").click();
  await hover({ x: tip.x + 5, y: tip.y });
  await expect(surface.getByTestId("markup-snap-guide")).toHaveAttribute(
    "data-target-kind",
    "endpoint",
  );
  await page.keyboard.press("Escape");
  await expect(step).toHaveCount(0);
  await expectCallout(page);
  if (capture) await capture("authored");
  return original;
}
