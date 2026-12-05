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

  await drag(page, surface.getByTestId("vertex-0"), { x: 152, y: 109 });
  await expect(page.getByRole("alert")).toContainText(
    /simple polygon|strictly inside/,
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
    { x: 112, y: 70 },
    { x: 112, y: 92 },
    { x: 80, y: 92 },
  ])
    await surface.click({ position });
  await finish.press("Enter");
  await expect(page.getByRole("alert")).toContainText("must stay separate");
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
