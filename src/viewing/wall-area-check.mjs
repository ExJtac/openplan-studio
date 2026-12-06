import { expect } from "@playwright/test";
import { PDFDocument, PDFName, PDFNumber, degrees, rgb } from "pdf-lib";
import JSZip from "jszip";

export async function expectWallArea(page, total = "71 ft²", closed = true) {
  const surface = page.getByTestId("drawing-surface");
  await expect(
    surface.locator('[data-measurement-caption="total"]'),
  ).toHaveText(total);
  await expect(
    surface.locator('[data-measurement-caption="segment"]'),
  ).toHaveText(closed ? ["3'-0\"", "4'-0\"", "5'-0\""] : ["3'-0\"", "4'-0\""]);
  await expect(page.locator("tbody tr")).toContainText(total);
}
async function wallFixture() {
  const pdf = await PDFDocument.create();
  const sheet = pdf.addPage([360, 320]);
  sheet.setCropBox(20, 30, 250, 220);
  sheet.setRotation(degrees(90));
  sheet.node.set(PDFName.of("UserUnit"), PDFNumber.of(2));
  sheet.drawLine({
    start: { x: 60, y: 58 },
    end: { x: 60, y: 96 },
    thickness: 1.5,
    color: rgb(0.08, 0.3, 0.8),
  });
  const original = await pdf.save();
  const archive = new JSZip();
  archive.file("document.pdf", original);
  archive.file(
    "project.json",
    JSON.stringify({
      format: "openplan-studio",
      version: 14,
      name: "West walls.pdf",
      scales: {
        0: {
          metersPerPoint: (0.3048 * 2) / 9,
          metersPerPointY: 0.3048 / 9,
          unit: "ft",
          label: "Separate X/Y scales",
          lengthFormat: "feet-inches",
        },
      },
      markups: [],
      hiddenLayers: [],
      rotations: {},
    }),
  );
  return {
    original,
    bytes: await archive.generateAsync({ type: "nodebuffer" }),
  };
}
async function expectWallControlsFit(props) {
  const overflow = await props.evaluate((element) => {
    const side = element.closest(".right-panel");
    const right =
      side.getBoundingClientRect().left + side.clientLeft + side.clientWidth;
    return Math.max(
      side.scrollWidth - side.clientWidth,
      element.getBoundingClientRect().right - right,
    );
  });
  expect(overflow).toBeLessThanOrEqual(1);
}

export async function verifyWallArea(
  page,
  { capture, nativeEdit, inspectExcluded } = {},
) {
  const { original, bytes } = await wallFixture();
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "west-walls.ops",
    mimeType: "application/zip",
    buffer: bytes,
  });
  await expect(
    page.getByText("Document opened locally", { exact: true }),
  ).toBeVisible();
  const button = (name) => page.getByRole("button", { name, exact: true });
  const surface = page.getByTestId("drawing-surface");
  await expect(surface).toBeVisible();
  await button("Zoom in").click();
  await expect(
    page.locator(".view-controls").getByText("100%", { exact: true }),
  ).toBeVisible();
  await button("Wall area").click();
  for (const position of [
    { x: 70, y: 65 },
    { x: 124, y: 65 },
    { x: 124, y: 101 },
  ])
    await surface.click({ position });
  await expect(page.getByLabel("Live measurement")).toContainText(
    "Plan run 7'-0\"",
  );
  await page.keyboard.press("Enter");
  const row = page.locator("tbody tr");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Set wall height");
  await button("Select").click();
  await row.click();
  await page
    .getByLabel("Label / comment", { exact: true })
    .fill("West wall takeoff");
  await page.getByLabel("Show segment lengths", { exact: true }).check();
  const props = page.getByRole("group", { name: "Wall area", exact: true });
  const edit = button("Edit wall dimensions");
  const dialog = page.getByRole("dialog", {
    name: "Edit wall dimensions",
    exact: true,
  });
  const height = dialog.getByLabel("Wall height", { exact: true });
  const unit = dialog.getByRole("combobox", {
    name: "Dimension units",
    exact: true,
  });
  const apply = dialog.getByRole("button", {
    name: "Apply wall dimensions",
    exact: true,
  });
  const add = dialog.getByRole("button", { name: "Add opening", exact: true });
  const opening = (number) =>
    dialog.getByRole("group", { name: `Opening ${number}`, exact: true });
  await expectWallControlsFit(props);
  await edit.press("Enter");
  await expect(height).toBeFocused();
  await height.fill("-1");
  await expect(dialog.getByRole("alert")).toContainText("positive wall height");
  await expect(apply).toBeDisabled();
  await height.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(edit).toBeFocused();
  await expect(row).toContainText("Set wall height");

  await edit.press("Enter");
  await height.fill("8");
  await add.press("Enter");
  const doorName = opening(1).getByLabel("Opening name");
  await expect(doorName).toBeFocused();
  await doorName.fill("Doors");
  await opening(1).getByLabel("Width", { exact: true }).fill("1.5");
  const undoKey = process.platform === "darwin" ? "Meta+z" : "Control+z";
  const redoKey = process.platform === "darwin" ? "Meta+Shift+z" : "Control+y";
  await doorName.press("End");
  await doorName.pressSequentially("!");
  await expect(doorName).toHaveValue("Doors!");
  await (nativeEdit ? nativeEdit("undo") : doorName.press(undoKey));
  await expect(doorName).toHaveValue("Doors");
  await (nativeEdit ? nativeEdit("redo") : doorName.press(redoKey));
  await expect(doorName).toHaveValue("Doors!");
  await (nativeEdit ? nativeEdit("undo") : doorName.press(undoKey));
  await expect(doorName).toHaveValue("Doors");
  await expect(row).toContainText("Set wall height");
  await opening(1).getByLabel("Height", { exact: true }).fill("2");
  await opening(1).getByLabel("Count").fill("8");
  await add.press("Enter");
  await expect(opening(2).getByLabel("Opening name")).toBeFocused();
  await opening(2).getByLabel("Opening name").fill("Windows");
  await opening(2).getByLabel("Width", { exact: true }).fill("0.5");
  await opening(2).getByLabel("Height", { exact: true }).fill("1");
  await opening(2).getByLabel("Count").fill("2");
  const doorWidth = opening(1).getByLabel("Width", { exact: true });
  for (const [units, wallHeight, width] of [
    ["in", "96", "18"],
    ["m", "2.4384", "0.4572"],
    ["mm", "2438.4", "457.2"],
    ["ft", "8", "1.5"],
  ]) {
    await unit.selectOption(units);
    await expect(height).toHaveValue(wallHeight);
    await expect(doorWidth).toHaveValue(width);
  }
  const doorHeight = opening(1).getByLabel("Height", { exact: true });
  await doorHeight.fill("9");
  await expect(dialog.getByRole("alert")).toContainText(
    'Opening "Doors" exceeds',
  );
  await expect(apply).toBeDisabled();
  await doorHeight.fill("2");
  const doorCount = opening(1).getByLabel("Count");
  await doorCount.fill("100");
  await expect(dialog.getByRole("alert")).toContainText(
    "Openings exceed gross wall area",
  );
  await expect(apply).toBeDisabled();
  await doorCount.fill("8");
  await expect(doorCount).toHaveValue("8");
  await add.focus();
  await expect(add).toBeFocused();
  await page.keyboard.press(undoKey);
  await expect(doorCount).toHaveValue("8");
  if (nativeEdit) await nativeEdit("undo");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Set wall height");
  await expect(height).toHaveValue("8");
  await expect(doorCount).toHaveValue("8");
  await expect(add).toBeFocused();
  await expect(apply).toBeEnabled();
  if (capture) {
    await apply.scrollIntoViewIfNeeded();
    await capture("dialog");
  }
  await apply.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(edit).toBeFocused();
  await expectWallArea(page, "31 ft²", false);
  await expect(props.locator("dd")).toHaveText([
    "7'-0\"",
    "8'-0\"",
    "56 ft²",
    "25 ft²",
    "31 ft²",
  ]);
  if (capture) {
    await props.scrollIntoViewIfNeeded();
    await capture("summary");
  }
  await (nativeEdit ? nativeEdit("undo") : button("Undo").click());
  await expect(row).toContainText("Set wall height");
  await (nativeEdit ? nativeEdit("redo") : button("Redo").click());
  await expectWallArea(page, "31 ft²", false);

  await row.click();
  await edit.press("Enter");
  const windowName = await opening(2)
    .getByLabel("Opening name")
    .elementHandle();
  await opening(1)
    .getByRole("button", { name: "Remove opening 1" })
    .press("Enter");
  await expect(add).toBeFocused();
  await expect(opening(1).getByLabel("Opening name")).toHaveValue("Windows");
  await expect(opening(1).getByLabel("Width", { exact: true })).toHaveValue(
    "0.5",
  );
  expect(
    await windowName.evaluate(
      (input) => input.isConnected && input.value === "Windows",
    ),
  ).toBe(true);
  await windowName.dispose();
  await dialog
    .getByRole("button", { name: "Cancel", exact: true })
    .press("Enter");
  await expect(edit).toBeFocused();
  await expectWallArea(page, "31 ft²", false);

  const closeRun = dialog.getByLabel("Close wall run");
  await edit.press("Enter");
  await closeRun.check();
  await apply.press("Enter");
  await expectWallArea(page);
  const segment = surface
    .locator('[data-measurement-caption="segment"]')
    .nth(2);
  await page.getByLabel("Caption to edit").selectOption("2");
  const rotation = page.getByLabel("Caption rotation (° clockwise)");
  await rotation.fill("28");
  await rotation.press("Enter");
  await expect
    .poll(async () =>
      Number(
        (await segment.getAttribute("transform"))?.match(
          /^rotate\(([^ ]+) /,
        )?.[1],
      ),
    )
    .toBeCloseTo(28, 6);
  const placed = await segment.getAttribute("transform");
  await edit.press("Enter");
  await closeRun.uncheck();
  await apply.press("Enter");
  await expectWallArea(page, "31 ft²", false);
  await button("Undo").click();
  await expectWallArea(page);
  await expect(segment).toHaveAttribute("transform", placed);

  await button("Set drawing scale").click();
  const scale = page.getByRole("dialog", { name: "Page scale", exact: true });
  await scale.getByLabel("Horizontal scale denominator").fill("12");
  await scale.getByLabel("Vertical scale denominator").fill("24");
  await button("Apply to this page").click();
  await expect(scale).toHaveCount(0);
  await expectWallArea(page);
  await row.click();
  await button("Recalculate selected measurement").click();
  await expect(row).toContainText("Openings exceed gross wall area");
  await expect(props.locator("dd").nth(2)).toHaveText("24 ft²");
  await expect(props.locator("dd").nth(3)).toHaveText("25 ft²");
  await button("Quantities").click();
  const summary = page.getByRole("dialog", { name: "Quantity summary" });
  await expect(summary).toContainText("1 measurement(s) excluded from totals.");
  await expect(summary).toContainText("Openings exceed gross wall area");
  await expect(summary).toContainText("No reportable quantities in this view.");
  await button("Close quantity summary").click();
  if (inspectExcluded) await inspectExcluded();
  await button("Undo").click();
  await expectWallArea(page);
  return original;
}
