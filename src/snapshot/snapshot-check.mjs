import { expect } from "@playwright/test";
import { PDFDocument, PDFName, PDFNumber, degrees, rgb } from "pdf-lib";
import JSZip from "jszip";

export const captureCorners = [
  [40, 52],
  [184.5, 136.5],
];
export const workingCrop = {
  x: 40.125,
  y: 48.25,
  width: 205.75,
  height: 190.125,
};

// Native 90° and project 180° give the working page 270° with UserUnit 2.
export function snapshotPDFPoint(x, y) {
  return {
    x: workingCrop.x + workingCrop.width - y / 2,
    y: workingCrop.y + workingCrop.height - x / 2,
  };
}

export async function snapshotFixturePDF() {
  const doc = await PDFDocument.create();
  const sheet = doc.addPage([360, 320]);
  sheet.setCropBox(25.125, 35.25, 230.5, 205.125);
  sheet.setRotation(degrees(90));
  sheet.node.set(PDFName.of("UserUnit"), PDFNumber.of(2));
  const a = snapshotPDFPoint(38, 58),
    b = snapshotPDFPoint(190, 86);
  sheet.drawRectangle({
    x: b.x,
    y: b.y,
    width: a.x - b.x,
    height: a.y - b.y,
    color: rgb(20 / 255, 61 / 255, 204 / 255),
  });
  const nativeA = snapshotPDFPoint(63, 94),
    nativeB = snapshotPDFPoint(91, 112);
  const nativeWidth = nativeA.x - nativeB.x,
    nativeHeight = nativeA.y - nativeB.y;
  const appearance = doc.context.register(
    doc.context.flateStream(
      `q 0.13 0.72 0.24 rg 0 0 ${nativeWidth} ${nativeHeight} re f Q`,
      {
        Type: "XObject",
        Subtype: "Form",
        BBox: [0, 0, nativeWidth, nativeHeight],
        Resources: {},
      },
    ),
  );
  sheet.node.addAnnot(
    doc.context.register(
      doc.context.obj({
        Type: "Annot",
        Subtype: "Stamp",
        Name: "Approved",
        F: 4,
        Rect: [nativeB.x, nativeB.y, nativeA.x, nativeA.y],
        AP: { N: appearance },
      }),
    ),
  );
  return doc.save();
}

export async function dragSnapshotRegion(
  page,
  from = captureCorners[0],
  to = captureCorners[1],
) {
  const surface = page.getByTestId("drawing-surface");
  const selector = surface.getByLabel("Draw snapshot rectangle");
  await expect(selector).toBeVisible();
  await expect
    .poll(async () =>
      surface.evaluate((svg, from) => {
        const bounds = svg.getBoundingClientRect();
        const view = svg.viewBox.baseVal;
        return svg.contains(
          document.elementFromPoint(
            bounds.left + (from[0] * bounds.width) / view.width,
            bounds.top + (from[1] * bounds.height) / view.height,
          ),
        );
      }, from),
    )
    .toBe(true);
  const [a, b] = await surface.evaluate(
    (svg, points) => {
      const bounds = svg.getBoundingClientRect();
      const view = svg.viewBox.baseVal;
      return points.map(([x, y]) => [
        bounds.left + (x * bounds.width) / view.width,
        bounds.top + (y * bounds.height) / view.height,
      ]);
    },
    [from, to],
  );
  await page.mouse.move(...a);
  await page.mouse.down();
  await page.mouse.move(...b, { steps: 3 });
  await page.mouse.up();
}

export async function captureAndPlaceSnapshot(page, capture) {
  const bytes = await snapshotFixturePDF();
  const archive = new JSZip();
  archive.file("document.pdf", bytes);
  archive.file(
    "project.json",
    JSON.stringify({
      format: "openplan-studio",
      version: 22,
      name: "Snapshot detail.pdf",
      markups: [],
      hiddenLayers: [],
      scales: {},
      crops: { 0: workingCrop },
      rotations: { 0: 180 },
    }),
  );
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "Snapshot detail.ops",
    mimeType: "application/zip",
    buffer: await archive.generateAsync({ type: "nodebuffer" }),
  });
  await expect(
    page.getByRole("tab", { name: "Snapshot detail.pdf", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByText("Document opened locally", { exact: true }),
  ).toBeVisible();
  const button = (name) => page.getByRole("button", { name, exact: true });
  const stage = page.getByLabel("Snapshot placement");
  await button("Snapshot").press("Enter");
  await expect(
    page.getByRole("checkbox", { name: "Include visible OpenPlan markups" }),
  ).not.toBeChecked();
  await dragSnapshotRegion(page);
  await expect(stage).toHaveText("Region selected. Drag again to replace it.");
  await expect(page.getByLabel("Snapshot size")).toContainText(
    "144.50 × 84.50 pt",
  );
  await expect(page.getByLabel("Snapshot size")).toContainText("302 × 177 px");
  await expect(button("Undo")).toBeDisabled();
  if (capture) await capture();
  await button("Place snapshot").press("Enter");
  await expect(stage).toHaveText("Click to center the snapshot on the sheet");
  const surface = page.getByTestId("drawing-surface");
  await surface.click({ position: { x: 210, y: 91 } });
  await expect(surface.locator("[data-image-frame] image")).toHaveCount(1);
  await expect(
    page.locator("tbody tr").filter({ hasText: "Snapshot · Sheet 1" }),
  ).toHaveCount(1);
  await expect(button("Undo")).toBeEnabled();
  return bytes;
}
