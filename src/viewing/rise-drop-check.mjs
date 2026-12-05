import { expect } from "@playwright/test";
import { PDFDocument, PDFName, PDFNumber, degrees } from "pdf-lib";
import JSZip from "jszip";

export async function expectRiseDropCaptions(page, total = 13, plan = [3, 4]) {
  const surface = page.getByTestId("drawing-surface");
  await expect(
    surface.locator('[data-measurement-caption="total"]'),
  ).toHaveText(`${total}'-0"`);
  await expect(
    surface.locator('[data-measurement-caption="segment"]'),
  ).toHaveText(plan.map((length) => `${length}'-0"`));
  await expect(page.locator("tbody tr")).toContainText(`${total}'-0"`);
}

async function expectRiseDropControlsFit(properties) {
  const overflow = await properties.evaluate((fieldset) => {
    const sidebar = fieldset.closest(".right-panel");
    const contentLeft =
      sidebar.getBoundingClientRect().left + sidebar.clientLeft;
    const contentRight = contentLeft + sidebar.clientWidth;
    return Math.max(
      sidebar.scrollWidth - sidebar.clientWidth,
      ...[fieldset, ...fieldset.querySelectorAll("button,input,select")].map(
        (control) => {
          const bounds = control.getBoundingClientRect();
          return Math.max(
            contentLeft - bounds.left,
            bounds.right - contentRight,
          );
        },
      ),
    );
  });
  expect(overflow).toBeLessThanOrEqual(1);
}

export async function verifyRiseDrop(page, editorScreenshot) {
  const pdf = await PDFDocument.create();
  const sheet = pdf.addPage([360, 320]);
  sheet.setCropBox(20, 30, 250, 220);
  sheet.setRotation(degrees(90));
  sheet.node.set(PDFName.of("UserUnit"), PDFNumber.of(2));
  const original = await pdf.save();
  const archive = new JSZip();
  archive.file("document.pdf", original);
  archive.file(
    "project.json",
    JSON.stringify({
      format: "openplan-studio",
      version: 13,
      name: "Riser conduit.pdf",
      markups: [],
      scales: {
        0: {
          metersPerPoint: (0.3048 * 4) / 9,
          metersPerPointY: (0.3048 * 2) / 9,
          unit: "ft",
          label: "Separate X/Y scales",
          lengthFormat: "feet-inches",
          fractionDenominator: 32,
        },
      },
      hiddenLayers: [],
      rotations: {},
    }),
  );
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "riser-conduit.ops",
    mimeType: "application/zip",
    buffer: await archive.generateAsync({ type: "nodebuffer" }),
  });
  const surface = page.getByTestId("drawing-surface");
  await expect(surface).toBeVisible();
  const button = (name) => page.getByRole("button", { name, exact: true });
  await button("Zoom in").click();
  await expect(
    page.locator(".view-controls").getByText("100%", { exact: true }),
  ).toBeVisible();
  await button("Polylength").click();
  // In the rendered frame, 9 paper pt = 1 ft horizontally and 4.5 pt = 1 ft vertically.
  const first = { x: 70, y: 65 };
  const bend = { x: 97, y: 65 };
  const last = { x: 97, y: 83 };
  for (const position of [first, bend, last]) await surface.click({ position });
  await expect(
    page.getByLabel("Live measurement", { exact: true }),
  ).toContainText("3 placed point(s)");
  await page.keyboard.press("Enter");
  const row = page.locator("tbody tr");
  await expect(row).toHaveCount(1);
  await button("Select").click();
  await row.click();
  await page.getByLabel("Show segment lengths", { exact: true }).check();
  await page
    .getByLabel("Label / comment", { exact: true })
    .fill("Conduit through riser");
  await expectRiseDropCaptions(page, 7);

  const props = page.getByRole("group", { name: "Rise/drop", exact: true });
  const travel = props.getByRole("spinbutton", {
    name: "Total vertical travel",
  });
  const apply = button("Apply rise/drop");
  const edit = button("Edit rise/drop");
  await edit.press("Enter");
  await expect(travel).toBeFocused();
  await expectRiseDropControlsFit(props);
  await travel.fill("-1");
  await expect(props.getByRole("alert")).toContainText("finite distance");
  await expect(apply).toBeDisabled();
  await expectRiseDropCaptions(page, 7);
  await button("Cancel").press("Enter");
  await expect(travel).toHaveCount(0);
  await expect(edit).toBeFocused();
  await expectRiseDropCaptions(page, 7);

  await edit.press("Enter");
  await travel.fill("6");
  await props.getByLabel("Rise/drop units").selectOption("in");
  await expect(travel).toHaveValue("72");
  await props.getByLabel("Rise/drop units").selectOption("m");
  await expect(travel).toHaveValue("1.8288");
  await apply.press("Enter");
  await expect(edit).toBeFocused();
  await expect(props.locator("dd")).toHaveText(["7'-0\"", "6'-0\"", "13'-0\""]);
  await expectRiseDropControlsFit(props);
  await expectRiseDropCaptions(page);
  await button("Undo").click();
  await expectRiseDropCaptions(page, 7);
  await button("Redo").click();
  await expectRiseDropCaptions(page);

  await row.click();
  await edit.press("Enter");
  if (editorScreenshot) {
    await props.scrollIntoViewIfNeeded();
    await page.screenshot({ path: editorScreenshot });
  }
  await travel.fill("2");
  await travel.press("Escape");
  await expect(travel).toHaveCount(0);
  await expect(edit).toBeFocused();
  await expectRiseDropCaptions(page);
  await button("Reset rise/drop").press("Enter");
  await expect(edit).toBeFocused();
  await expectRiseDropCaptions(page, 7);
  await button("Undo").click();
  await expectRiseDropCaptions(page);

  await button("Set drawing scale").click();
  const editor = page.getByRole("dialog", { name: "Page scale", exact: true });
  await editor.getByLabel("Horizontal scale denominator").fill("192");
  await editor.getByLabel("Vertical scale denominator").fill("384");
  await button("Apply to this page").click();
  await expect(editor).toHaveCount(0);
  await expectRiseDropCaptions(page);
  await row.click();
  await button("Recalculate selected measurement").click();
  await expectRiseDropCaptions(page, 20, [6, 8]);
  await expect(props.locator("dd")).toHaveText([
    "14'-0\"",
    "6'-0\"",
    "20'-0\"",
  ]);
  await button("Undo").click();
  await expectRiseDropCaptions(page);
  return original;
}
