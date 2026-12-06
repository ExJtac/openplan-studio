import { expect } from "@playwright/test";
import { PDFDocument, PDFName, PDFNumber, degrees, rgb } from "pdf-lib";
import JSZip from "jszip";

export async function expectCurvedPolylength(page) {
  const surface = page.getByTestId("drawing-surface");
  await expect(
    surface.locator('[data-measurement-caption="total"]'),
  ).toHaveText("≈7.23 m");
  await expect(
    surface.locator('[data-measurement-caption="segment"]'),
  ).toHaveText(["≈3.63 m", "1.6 m"]);
  await expect(page.locator("tbody tr")).toContainText("≈7.23 m");
}

async function expectControlsFit(properties) {
  const overflow = await properties.evaluate((fieldset) => {
    const sidebar = fieldset.closest(".right-panel");
    const right =
      sidebar.getBoundingClientRect().left +
      sidebar.clientLeft +
      sidebar.clientWidth;
    return Math.max(
      sidebar.scrollWidth - sidebar.clientWidth,
      ...[fieldset, ...fieldset.querySelectorAll("button,select")].map(
        (el) => el.getBoundingClientRect().right - right,
      ),
    );
  });
  expect(overflow).toBeLessThanOrEqual(1);
}

export async function verifyCurvedPolylength(page, capture) {
  const pdf = await PDFDocument.create();
  const sheet = pdf.addPage([360, 320]);
  sheet.setCropBox(20, 30, 250, 220);
  sheet.setRotation(degrees(90));
  sheet.node.set(PDFName.of("UserUnit"), PDFNumber.of(2));
  sheet.drawLine({
    start: { x: 54, y: 70 },
    end: { x: 54, y: 103 },
    thickness: 1.2,
    color: rgb(0.08, 0.24, 0.8),
  });
  pdf.addPage([360, 320]);
  const original = await pdf.save();
  const scale = {
    metersPerPoint: 0.1,
    metersPerPointY: 0.05,
    unit: "m",
    label: "Separate axes",
  };
  const archive = new JSZip();
  archive.file("document.pdf", original);
  archive.file(
    "project.json",
    JSON.stringify({
      format: "openplan-studio",
      version: 17,
      name: "Curved pipe.pdf",
      scales: { 0: scale },
      hiddenLayers: [],
      rotations: {},
      markups: [
        {
          id: "pipe",
          page: 0,
          kind: "polyline",
          points: [
            { x: 70, y: 65 },
            { x: 70, y: 95 },
            { x: 86, y: 95 },
          ],
          riseDropMeters: 2,
          color: "#b92d2b",
          width: 2,
          showCaption: false,
          showSegments: true,
          text: "Curved pipe run",
          author: "Reviewer",
          status: "Open",
          layer: "General",
          created: "",
          depthMeters: 0,
          calibration: { kind: "page", scale },
        },
      ],
    }),
  );
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "curved-pipe.ops",
    mimeType: "application/zip",
    buffer: await archive.generateAsync({ type: "nodebuffer" }),
  });
  await expect(
    page.getByText("Document opened locally", { exact: true }),
  ).toBeVisible();
  const surface = page.getByTestId("drawing-surface");
  const row = page.locator("tbody tr");
  const button = (name) => page.getByRole("button", { name, exact: true });
  const props = page.getByRole("group", {
    name: "Polylength segments",
    exact: true,
  });
  const segment = props.getByRole("combobox", { name: "Segment", exact: true });
  const begin = button("Curve through point");
  const refit = button("Refit through point");
  const apply = button("Apply curve");
  const draft = props.getByLabel("Arc draft");
  const actualCurve = surface.locator(":scope > g > [data-curved-polylength]");
  const marker = surface.getByTestId("arc-through-point");
  const handle = surface.getByTestId("arc-midpoint-handle");
  const through = { x: 100, y: 70 };
  const moveMidpoint = async (position, cancel = false) => {
    const box = await handle.boundingBox();
    const sheet = await surface.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(sheet.x + position.x, sheet.y + position.y, {
      steps: 3,
    });
    if (cancel) await page.keyboard.press("Escape");
    await page.mouse.up();
  };
  const chooseSegment = async () => {
    await row.click();
    await segment.selectOption("0");
  };
  await button("Zoom in").click();
  await expect(
    page.locator(".view-controls").getByText("100%", { exact: true }),
  ).toBeVisible();
  await expect(row).toContainText("5.1 m");
  await chooseSegment();
  await expect(surface.locator("[data-measurement-caption]")).toHaveCount(0);
  await expect(
    props.getByRole("option", { name: "Segment 1 · Straight" }),
  ).toHaveCount(1);
  await expect(
    surface.getByTestId("selected-polylength-segment"),
  ).toHaveAttribute("d", "M 70,100 L 130,100");
  await expectControlsFit(props);

  await begin.press("Enter");
  await surface.hover({ position: through });
  await expect(actualCurve).toHaveCount(1);
  await expect(props.locator("dd")).toHaveText(["≈3.63 m", "≈7.23 m"]);
  // Pan capture clears transient hover even if the viewport cannot scroll.
  await page.mouse.down({ button: "middle" });
  await expect(actualCurve).toHaveCount(0);
  await page.mouse.up({ button: "middle" });
  await expect(draft).toHaveText("Choose a through point");
  await page.keyboard.press("Enter");
  await expect(apply).toBeDisabled();
  await expect(row).toContainText("5.1 m");
  await surface.click({ position: { x: 100, y: 100 } });
  await expect(draft).toHaveText("Choose a point off the segment line");
  await expect(apply).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(begin).toBeFocused();
  await expect(button("Undo")).toBeDisabled();

  // The preview is visible while the pointer is over the canvas, but Space
  // aimed at a focused Properties button belongs to the button.
  await begin.press("Space");
  await surface.click({ position: through });
  await expect(draft).toHaveText("Through point placed");
  await expect(marker).toHaveAttribute("cy", "70");
  const pinnedPath = await actualCurve.getAttribute("d");
  await surface.hover({ position: { x: 110, y: 120 } });
  await expect(actualCurve).toHaveAttribute("d", pinnedPath);
  await expect(marker).toHaveAttribute("cy", "70");
  await page.mouse.down({ button: "middle" });
  await expect(actualCurve).toHaveAttribute("d", pinnedPath);
  await expect(draft).toHaveText("Through point placed");
  await page.mouse.up({ button: "middle" });
  const zoomIn = button("Zoom in");
  await zoomIn.click();
  await expect(zoomIn).toBeFocused();
  await expect(draft).toHaveText("Through point placed");
  await expect(actualCurve).toHaveAttribute("d", pinnedPath);
  await surface.click({ position: { x: 110, y: 77 } });
  await expect(surface).toBeFocused();
  await page.keyboard.down("Space");
  await page.mouse.down();
  try {
    await expect(page.locator(".viewport")).toHaveClass(/\bpanning\b/);
  } finally {
    await page.mouse.up();
    await page.keyboard.up("Space");
  }
  await expect(actualCurve).toHaveAttribute("d", pinnedPath);
  await expect(draft).toHaveText("Through point placed");
  await expect(row).toContainText("5.1 m");
  await expect(button("Undo")).toBeDisabled();

  await button("Zoom out").click();
  await apply.focus();
  await expect(apply).toBeFocused();
  await surface.click({ position: through });
  await expect(surface).toBeFocused();
  await page.keyboard.press("Space");
  await expect(draft).toHaveText("Through point placed");
  await expect(apply).toBeEnabled();
  await expect(actualCurve).toHaveAttribute("d", pinnedPath);
  await expect(row).toContainText("5.1 m");
  await expect(button("Undo")).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(begin).toBeFocused();

  await begin.press("Enter");
  await surface.click({ position: through });
  await expectControlsFit(props);
  if (capture) {
    await props.scrollIntoViewIfNeeded();
    await capture("draft");
  }
  await page.mouse.move(
    (await surface.boundingBox()).x + 105,
    (await surface.boundingBox()).y + 72,
  );
  await apply.press("Space");
  await expect(refit).toBeFocused();
  await expect(row).toContainText("≈7.23 m");
  await expect(surface.locator("[data-measurement-caption]")).toHaveCount(0);
  await expect(handle).toBeVisible();

  await moveMidpoint({ x: 100, y: 100 });
  await expect(page.getByRole("alert")).toContainText(
    "midpoint off their line",
  );
  await expect(actualCurve).toHaveAttribute("d", pinnedPath);
  await button("Undo").click();
  await expect(row).toContainText("5.1 m");
  await expect(actualCurve).toHaveCount(0);
  await expect(button("Undo")).toBeDisabled();
  await button("Redo").click();
  await expect(actualCurve).toHaveAttribute("d", pinnedPath);

  await chooseSegment();
  await moveMidpoint({ x: 100, y: 58 }, true);
  await expect(actualCurve).toHaveAttribute("d", pinnedPath);
  await expect(row).toContainText("≈7.23 m");
  await chooseSegment();
  await moveMidpoint({ x: 100, y: 58 });
  await expect(actualCurve).not.toHaveAttribute("d", pinnedPath);
  await expect(row).not.toContainText("≈7.23 m");
  await button("Undo").click();
  await expect(actualCurve).toHaveAttribute("d", pinnedPath);

  await chooseSegment();
  await refit.press("Enter");
  await surface.click({ position: { x: 95, y: 125 } });
  await expect(apply).toBeEnabled();
  await expect(actualCurve).not.toHaveAttribute("d", pinnedPath);
  await button("Cancel curve").press("Enter");
  await expect(refit).toBeFocused();
  await expect(actualCurve).toHaveAttribute("d", pinnedPath);

  await refit.press("Enter");
  await surface.click({ position: { x: 95, y: 125 } });
  await zoomIn.focus();
  await page.keyboard.press("Escape");
  await expect(draft).toHaveCount(0);
  await expect(zoomIn).toBeFocused();
  await expect(actualCurve).toHaveAttribute("d", pinnedPath);

  await button("Restore straight").press("Enter");
  await expect(begin).toBeFocused();
  await expect(row).toContainText("5.1 m");
  await button("Undo").click();
  await expect(actualCurve).toHaveAttribute("d", pinnedPath);

  await chooseSegment();
  await refit.press("Enter");
  await surface.click({ position: { x: 95, y: 125 } });
  await button("Next page").click();
  await expect(draft).toHaveCount(0);
  await expect(surface).toHaveAttribute("data-source-page", "2");
  await button("Previous page").click();
  await expect(surface).toHaveAttribute("data-source-page", "1");
  await chooseSegment();
  await expect(actualCurve).toHaveAttribute("d", pinnedPath);
  await page.getByLabel("Show caption", { exact: true }).check();
  await expect(props.getByText(/Total curve length tolerance/)).toBeVisible();
  await expectControlsFit(props);
  if (capture) {
    await props.scrollIntoViewIfNeeded();
    await capture("properties");
  }
  await button("Clear selection").click();
  await expectCurvedPolylength(page);
  return original;
}
