import { expect } from "@playwright/test";
import { PDFDocument, PDFName, PDFNumber, degrees, rgb } from "pdf-lib";
import JSZip from "jszip";

const areaCorners = [
  { x: 90, y: 78 },
  { x: 126, y: 78 },
  { x: 126, y: 114 },
  { x: 90, y: 114 },
];
const foot = 0.3048;
const scale = {
  metersPerPoint: foot / 9,
  metersPerPointY: (foot * 2) / 9,
  unit: "ft",
  label: "Separate X/Y scales",
};
function measurement(kind, text, y) {
  return {
    id: kind,
    kind,
    page: 0,
    text,
    points: [
      { x: 50, y },
      { x: 50, y: y + 54 },
      { x: 95, y: y + 54 },
      { x: 95, y },
    ],
    color: "#b92d2b",
    width: 2,
    fillColor: "#ed4133",
    fillOpacity: 0.35,
    opacity: 0.65,
    author: "Reviewer",
    status: "Open",
    layer: "General",
    created: "",
    depthMeters: 2 * foot,
    calibration: { kind: "page", scale },
  };
}
async function cutoutFixture() {
  const pdf = await PDFDocument.create();
  const sheet = pdf.addPage([360, 320]);
  sheet.setCropBox(20, 30, 250, 220);
  sheet.setRotation(degrees(90));
  sheet.node.set(PDFName.of("UserUnit"), PDFNumber.of(2));
  sheet.drawLine({
    start: { x: 73, y: 60 },
    end: { x: 73, y: 195 },
    thickness: 1.6,
    color: rgb(0.08, 0.24, 0.8),
  });
  pdf.addPage([360, 320]);
  const original = await pdf.save();
  const archive = new JSZip();
  archive.file("document.pdf", original);
  archive.file(
    "project.json",
    JSON.stringify({
      format: "openplan-studio",
      version: 13,
      name: "Floor openings.pdf",
      scales: { 0: scale },
      hiddenLayers: [],
      rotations: {},
      markups: [
        {
          ...measurement("line", "Underlying line", 60),
          id: "under",
          points: [
            { x: 68, y: 79 },
            { x: 68, y: 91 },
          ],
          calibration: undefined,
          color: "#174ac9",
          width: 2,
          fillColor: undefined,
          opacity: 1,
        },
        measurement("area", "Floor opening", 66),
        measurement("volume", "Slab opening", 129),
      ],
    }),
  );
  return {
    original,
    archive: await archive.generateAsync({ type: "nodebuffer" }),
  };
}
async function openCutoutFixture(page) {
  const fixture = await cutoutFixture();
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "floor-openings.ops",
    mimeType: "application/zip",
    buffer: fixture.archive,
  });
  await expect(
    page.getByText("Document opened locally", { exact: true }),
  ).toBeVisible();
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  return fixture.original;
}
export async function expectCutoutQuantities(
  page,
  area = "50 ft²",
  volume = "156 ft³",
) {
  const rows = page.locator("tbody tr");
  await expect(rows.filter({ hasText: "Floor opening" })).toContainText(area);
  await expect(rows.filter({ hasText: "Slab opening" })).toContainText(volume);
}

async function drag(page, handle, position) {
  await handle.scrollIntoViewIfNeeded();
  const handleBox = await handle.boundingBox();
  const surface = await page.getByTestId("drawing-surface").boundingBox();
  await page.mouse.move(
    handleBox.x + handleBox.width / 2,
    handleBox.y + handleBox.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(surface.x + position.x, surface.y + position.y);
  await page.mouse.up();
}

async function expectCutoutControlsFit(props) {
  const overflow = await props.evaluate((element) => {
    const sidebar = element.closest(".right-panel");
    const right =
      sidebar.getBoundingClientRect().left +
      sidebar.clientLeft +
      sidebar.clientWidth;
    return Math.max(
      sidebar.scrollWidth - sidebar.clientWidth,
      ...[element, ...element.querySelectorAll("button,select")].map(
        (control) => control.getBoundingClientRect().right - right,
      ),
    );
  });
  expect(overflow).toBeLessThanOrEqual(1);
}

export async function verifyCutouts(page, capture) {
  const original = await openCutoutFixture(page);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const surface = page.getByTestId("drawing-surface");
  const rows = page.locator("tbody tr");
  const area = rows.filter({ hasText: "Floor opening" });
  const volume = rows.filter({ hasText: "Slab opening" });
  const props = page.getByRole("group", { name: "Cutouts", exact: true });
  const add = button("Add polygon cutout");
  const finish = button("Finish cutout");
  const corners = props.getByLabel("Cutout corners");
  await button("Zoom in").click();
  await expect(
    page.locator(".view-controls").getByText("100%", { exact: true }),
  ).toBeVisible();
  await expectCutoutQuantities(page, "60 ft²", "120 ft³");

  await area.click();
  await add.press("Enter");
  await expect(corners).toHaveText("0 placed");
  await expect(finish).toBeDisabled();
  await expectCutoutControlsFit(props);
  if (capture) {
    await props.scrollIntoViewIfNeeded();
    await capture("edit");
  }
  await surface.click({ position: areaCorners[0] });
  await expect(corners).toHaveText("1 placed");
  await page.keyboard.press("Backspace");
  await expect(corners).toHaveText("0 placed");
  await page.keyboard.press("Escape");
  await expect(corners).toHaveCount(0);
  await expect(add).toBeFocused();
  await expect(button("Undo")).toBeDisabled();

  await add.click();
  for (const position of areaCorners) await surface.click({ position });
  await expect(corners).toHaveText("4 placed");
  await page.keyboard.press("Enter");
  await expect(props.locator("dd")).toHaveText(["60 ft²", "8 ft²", "52 ft²"]);
  await expectCutoutControlsFit(props);
  if (capture) {
    await props.scrollIntoViewIfNeeded();
    await capture("summary");
  }

  await drag(page, surface.getByTestId("vertex-0"), { x: 198, y: 138 });
  await expect(page.getByRole("alert")).toContainText(
    "outline must be a simple polygon",
  );
  await expect(area).toContainText("52 ft²");
  await button("Undo").click();
  await expect(area).toContainText("60 ft²");
  await expect(button("Undo")).toBeDisabled();
  await button("Redo").click();
  await expect(area).toContainText("52 ft²");

  await area.click();
  await props.getByLabel("Selected cutout").selectOption("0");
  await drag(page, surface.getByTestId("cutout-vertex-2"), { x: 144, y: 114 });
  await expect(props.locator("dd")).toHaveText(["60 ft²", "10 ft²", "50 ft²"]);

  await add.click();
  for (const position of [
    { x: 80, y: 70 },
    { x: 112, y: 92 },
    { x: 112, y: 70 },
    { x: 80, y: 92 },
  ])
    await surface.click({ position });
  await finish.press("Enter");
  await expect(page.getByRole("alert")).toContainText(
    "without crossed or retraced edges",
  );
  await expect(corners).toHaveText("4 placed");
  await button("Cancel cutout").press("Enter");
  await expect(add).toBeFocused();
  await expect(area).toContainText("50 ft²");

  await props.getByLabel("Selected cutout").selectOption("0");
  await button("Remove selected cutout").press("Enter");
  await expect(area).toContainText("60 ft²");
  await expect(add).toBeFocused();
  await button("Undo").click();
  await expect(area).toContainText("50 ft²");

  await surface.click({ position: { x: 118, y: 96 } });
  await expect(rows.filter({ hasText: "Underlying line" })).toHaveAttribute(
    "aria-selected",
    "true",
  );

  await volume.click();
  await add.click();
  for (const { x, y } of areaCorners)
    await surface.click({ position: { x: x + 126, y } });
  await finish.click();
  await expect(props.locator("dd")).toHaveText([
    "60 ft²",
    "8 ft²",
    "52 ft²",
    "104 ft³",
  ]);
  await page.getByLabel("Depth (ft)", { exact: true }).fill("3");
  await expect(props.locator("dd")).toHaveText([
    "60 ft²",
    "8 ft²",
    "52 ft²",
    "156 ft³",
  ]);
  await expectCutoutQuantities(page);

  await area.click();
  await add.click();
  await surface.click({ position: areaCorners[0] });
  await button("Next page").click();
  await expect(corners).toHaveCount(0);
  await expect(surface).toHaveAttribute("data-source-page", "2");
  await button("Previous page").click();
  await expect(surface).toHaveAttribute("data-source-page", "1");
  await area.click();
  await expect(add).toBeVisible();
  await expectCutoutQuantities(page);
  return original;
}

export async function expectAdvancedCutouts(page) {
  await expectCutoutQuantities(page, "36 ft²", "0 ft³");
  const surface = page.getByTestId("drawing-surface");
  await expect(
    surface.locator('[data-measurement-caption="total"]'),
  ).toHaveText(["36 ft²"]);
}

export async function verifyAdvancedCutouts(page) {
  const original = await openCutoutFixture(page);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const surface = page.getByTestId("drawing-surface");
  const rows = page.locator("tbody tr");
  const area = rows.filter({ hasText: "Floor opening" });
  const volume = rows.filter({ hasText: "Slab opening" });
  const props = page.getByRole("group", { name: "Cutouts", exact: true });
  const outline = surface.getByTestId("selected-cutout-outline");
  const cutter = props.getByRole("combobox", {
    name: "Selected cutout",
    exact: true,
  });
  const draw = async (left, top, right, bottom) => {
    await button("Add polygon cutout").press("Enter");
    for (const position of [
      { x: left, y: top },
      { x: right, y: top },
      { x: right, y: bottom },
      { x: left, y: bottom },
    ])
      await surface.click({ position });
    await expect(props.getByLabel("Cutout corners")).toHaveText("4 placed");
    await button("Finish cutout").press("Enter");
    await expect(button("Add polygon cutout")).toBeFocused();
  };
  await button("Zoom in").click();
  await expect(
    page.locator(".view-controls").getByText("100%", { exact: true }),
  ).toBeVisible();
  await expectCutoutQuantities(page, "60 ft²", "120 ft³");

  await area.click();
  await draw(54, 78, 126, 132);
  await expect(props.locator("dd")).toHaveText(["60 ft²", "18 ft²", "42 ft²"]);
  await draw(108, 96, 198, 114);
  await expect(props.locator("dd")).toHaveText(["60 ft²", "24 ft²", "36 ft²"]);
  await expect(
    cutter.getByRole("option", { name: "Cutout 1 · 18 ft² clipped footprint" }),
  ).toHaveCount(1);
  await expect(
    cutter.getByRole("option", { name: "Cutout 2 · 8 ft² clipped footprint" }),
  ).toHaveCount(1);
  await expectCutoutControlsFit(props);
  await expect(outline).toHaveAttribute(
    "points",
    "108,96 198,96 198,114 108,114",
  );
  const fill = surface.locator('path[fill-rule="evenodd"]').last();
  // Two move commands give two separated painted islands.
  await expect(fill).toHaveAttribute("d", /^M [^M]+M [^M]+$/);

  await drag(page, surface.getByTestId("cutout-vertex-0"), { x: 108, y: 90 });
  await expect(area).toContainText("35 ft²");
  await button("Undo").click();
  await expect(area).toContainText("36 ft²");
  await area.click();
  await cutter.selectOption("1");
  await expect(outline).toHaveAttribute(
    "points",
    "108,96 198,96 198,114 108,114",
  );
  await button("Remove selected cutout").press("Enter");
  await expect(area).toContainText("42 ft²");
  await button("Undo").click();
  await expect(area).toContainText("36 ft²");

  await area.click();
  await draw(60, 48, 192, 162);
  await expect(props.locator("dd")).toHaveText(["60 ft²", "60 ft²", "0 ft²"]);
  await expect(surface.locator('path[fill-rule="evenodd"]')).toHaveCount(0);
  await expect(outline).toBeVisible();
  await button("Undo").click();
  await expect(area).toContainText("36 ft²");

  await volume.click();
  await draw(188, 48, 318, 162);
  await expect(props.locator("dd")).toHaveText([
    "60 ft²",
    "60 ft²",
    "0 ft²",
    "0 ft³",
  ]);
  await page.getByLabel("Show caption", { exact: true }).uncheck();
  await page
    .getByRole("button", { name: "Clear selection", exact: true })
    .click();
  await expect(outline).toHaveCount(0);
  await expectAdvancedCutouts(page);
  return original;
}

export async function expectEllipseCutouts(page) {
  await expectCutoutQuantities(page, "≈36.86 ft²", "≈107.43 ft³");
  const surface = page.getByTestId("drawing-surface");
  await expect(
    surface.locator('[data-measurement-caption="total"]'),
  ).toHaveText(["≈36.86 ft²", "≈107.43 ft³"]);
  const descriptions = surface
    .locator("title")
    .filter({ hasText: "Ellipse cutout net curve overestimate" });
  await expect(descriptions).toHaveText([
    /at most .* ft² before numeric and display rounding/,
    /at most .* ft³ before numeric and display rounding/,
  ]);
}

export async function verifyEllipseCutouts(page, capture) {
  const original = await openCutoutFixture(page);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const surface = page.getByTestId("drawing-surface");
  const rows = page.locator("tbody tr");
  const area = rows.filter({ hasText: "Floor opening" });
  const volume = rows.filter({ hasText: "Slab opening" });
  const props = page.getByRole("group", { name: "Cutouts", exact: true });
  const cutter = props.getByLabel("Selected cutout");
  const corners = props.getByLabel("Cutout corners");
  const draft = surface.getByTestId("cutout-draft");
  const outline = surface.getByTestId("selected-cutout-outline");
  const add = button("Add ellipse cutout");
  const finish = button("Finish cutout");
  const drawEllipse = async (dx = 0) => {
    await add.press("Enter");
    await surface.click({ position: { x: 90 + dx, y: 78 } });
    await expect(finish).toBeDisabled();
    await surface.hover({ position: { x: 126 + dx, y: 114 } });
    await expect(draft).toBeVisible();
    await expect(draft).toHaveJSProperty("localName", "ellipse");
    await surface.click({ position: { x: 126 + dx, y: 114 } });
    await expect(corners).toHaveText("2 placed");
    await page.keyboard.press("Enter");
    await expect(add).toBeFocused();
    await expect(draft).toHaveCount(0);
  };
  await button("Zoom in").click();
  await expect(
    page.locator(".view-controls").getByText("100%", { exact: true }),
  ).toBeVisible();
  await area.click();
  await add.press("Enter");
  await expect(props.getByText(/Click two opposite corners/)).toBeVisible();
  await expectCutoutControlsFit(props);
  if (capture) await capture("edit");
  await surface.click({ position: { x: 90, y: 78 } });
  await surface.click({ position: { x: 90, y: 114 } });
  await finish.press("Enter");
  await expect(page.getByRole("alert")).toContainText(
    /independent radius directions/,
  );
  await expect(corners).toHaveText("2 placed");
  await page.keyboard.press("Escape");
  await expect(add).toBeFocused();
  await expect(area).toContainText("60 ft²");
  await expect(button("Undo")).toBeDisabled();

  await drawEllipse();
  await expect(props.locator("dd")).toHaveText([
    "60 ft²",
    "≈6.28 ft²",
    "≈53.72 ft²",
  ]);
  await expect(
    props.getByText("Ellipse deductions are approximate."),
  ).toBeVisible();
  await expect(
    props.getByText(/Net area curve overestimate at most .* ft²/),
  ).toBeVisible();
  await expect(
    props.getByText("Curve bounds are before numeric and display rounding."),
  ).toBeVisible();
  await expectCutoutControlsFit(props);
  await expect(props.locator(".curve-bound-value")).toHaveCSS(
    "white-space",
    "nowrap",
  );
  if (capture) {
    await props.scrollIntoViewIfNeeded();
    await capture("summary");
  }

  const handles = surface.getByTestId(/^cutout-vertex-/);
  await expect(handles).toHaveCount(3);
  await expect(outline).toHaveAttribute(
    "transform",
    "matrix(0 18 18 0 108 96)",
  );
  await drag(page, handles.nth(0), { x: 117, y: 96 });
  const translated = (await outline.getAttribute("transform"))
    .slice(7, -1)
    .split(" ")
    .map(Number);
  expect(translated.slice(0, 4)).toEqual([0, 18, 18, 0]);
  expect(Math.abs(translated[4] - 117)).toBeLessThanOrEqual(1);
  expect(Math.abs(translated[5] - 96)).toBeLessThanOrEqual(1);
  await expect(area).toContainText("≈53.72 ft²");
  await button("Undo").click();
  await area.click();
  await cutter.selectOption("0");
  await expect(outline).toHaveAttribute(
    "transform",
    "matrix(0 18 18 0 108 96)",
  );
  await drag(page, handles.nth(1), { x: 108, y: 105 });
  const reshaped = (await outline.getAttribute("transform"))
    .slice(7, -1)
    .split(" ")
    .map(Number);
  expect(Math.abs(reshaped[0])).toBeLessThanOrEqual(1);
  expect(Math.abs(reshaped[1] - 9)).toBeLessThanOrEqual(1);
  expect(reshaped.slice(2)).toEqual([18, 0, 108, 96]);
  await expect(area).toContainText(/≈5[67]\.\d+ ft²/);
  await button("Undo").click();
  await expect(area).toContainText("≈53.72 ft²");

  await area.click();
  await button("Add polygon cutout").click();
  for (const position of [
    { x: 54, y: 51 },
    { x: 108, y: 51 },
    { x: 108, y: 162 },
    { x: 54, y: 162 },
  ])
    await surface.click({ position });
  await finish.press("Enter");
  await expect(props.locator("dd")).toHaveText([
    "60 ft²",
    "≈23.14 ft²",
    "≈36.86 ft²",
  ]);
  await expect(
    cutter.getByRole("option", {
      name: "Ellipse cutout 1 · ≈6.28 ft² clipped footprint",
    }),
  ).toHaveCount(1);
  await expect(
    cutter.getByRole("option", { name: "Cutout 2 · 20 ft² clipped footprint" }),
  ).toHaveCount(1);
  await cutter.selectOption("0");
  await button("Remove selected cutout").press("Enter");
  await expect(add).toBeFocused();
  await expect(area).toContainText("40 ft²");
  await expect(
    props.getByText("Ellipse deductions are approximate."),
  ).toHaveCount(0);
  await button("Undo").click();
  await expect(area).toContainText("≈36.86 ft²");

  await volume.click();
  await drawEllipse(126);
  await expect(props.locator("dd")).toHaveText([
    "60 ft²",
    "≈6.28 ft²",
    "≈53.72 ft²",
    "≈107.43 ft³",
  ]);
  await expect(
    props.getByText(/Net volume curve overestimate at most .* ft³/),
  ).toBeVisible();
  await expectCutoutControlsFit(props);
  await button("Clear selection").click();
  await expect(outline).toHaveCount(0);
  await expectEllipseCutouts(page);

  await button("Quantities").click();
  const summary = page.getByRole("dialog", { name: "Quantity summary" });
  await expect(
    summary.getByRole("row").filter({ hasText: "≈36.86 ft²" }),
  ).toContainText("Curve overestimate at most");
  await expect(
    summary.getByRole("row").filter({ hasText: "≈107.43 ft³" }),
  ).toContainText("Curve overestimate at most");
  await button("Close quantity summary").click();
  return original;
}
