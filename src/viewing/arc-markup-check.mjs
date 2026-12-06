import { expect } from "@playwright/test";
import { PDFDocument, PDFName, PDFNumber, degrees, rgb } from "pdf-lib";
import JSZip from "jszip";

const from = { x: 124, y: 160 };
const through = { x: 196, y: 184 };
const end = { x: 164, y: 120 };
const invalidEnd = { x: 160, y: 172 };
const invalidRefit = { x: 144, y: 140 };
const otherThrough = { x: 132, y: 136 };
const pdfPoint = ({ x, y }) => ({ x: 20 + y / 2, y: 30 + x / 2 });
const expectedMidpoint = pdfPoint({
  x: 164 + 40 * Math.SQRT1_2,
  y: 160 + 40 * Math.SQRT1_2,
});
export const expectedArcGeometry = {
  points: [pdfPoint(from), pdfPoint(end)],
  midpoint: expectedMidpoint,
  halfSweep: (3 * Math.PI) / 4,
};

export async function expectArcMarkup(page) {
  const row = page.locator("tbody tr").filter({ hasText: "Clearance arc" });
  await expect(row).toHaveCount(1);
  await expect(row.locator("td").nth(0)).toHaveText("Arc");
  await expect(row.locator("td").nth(2)).toHaveText("—");
  const surface = page.getByTestId("drawing-surface");
  await expect(
    surface.locator(":scope > g > [data-arc-markup]"),
  ).toHaveAttribute("d", /^M 124,160 A .* A .*164,120$/);
  await expect(surface.locator("[data-measurement-caption]")).toHaveCount(0);
}

export async function verifyArcMarkup(page, capture) {
  const pdf = await PDFDocument.create();
  const sheet = pdf.addPage([360, 320]);
  sheet.setCropBox(20, 30, 250, 220);
  sheet.setRotation(degrees(90));
  sheet.node.set(PDFName.of("UserUnit"), PDFNumber.of(2));
  sheet.drawLine({
    start: pdfPoint({ x: 179, y: 160 }),
    end: pdfPoint({ x: 212, y: 160 }),
    thickness: 1.8,
    color: rgb(0.08, 0.24, 0.8),
  });
  pdf.addPage([360, 320]);
  const original = await pdf.save();
  const open = page.getByLabel("Open PDF or project");
  await open.setInputFiles({
    name: "Arc neighbor.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(original),
  });
  const neighbor = page.getByRole("tab", { name: "Arc neighbor.pdf" });
  await expect(neighbor).toHaveAttribute("aria-selected", "true");
  const surface = page.getByTestId("drawing-surface");
  await expect(surface).toBeVisible();
  await expect(
    page.getByText("Document opened locally", { exact: true }),
  ).toBeVisible();
  const archive = new JSZip();
  archive.file("document.pdf", original);
  archive.file(
    "project.json",
    JSON.stringify({
      format: "openplan-studio",
      version: 18,
      name: "Arc layout.pdf",
      scales: {
        0: {
          metersPerPoint: 0.1,
          metersPerPointY: 0.05,
          unit: "m",
          label: "Separate axes",
        },
      },
      hiddenLayers: [],
      rotations: {},
      markups: [
        {
          id: "anchor",
          page: 0,
          kind: "line",
          points: [pdfPoint({ x: 98, y: 160 }), pdfPoint(from)],
          color: "#184aca",
          width: 2,
          text: "Snap endpoint",
          author: "Reviewer",
          status: "Open",
          layer: "General",
          created: "",
          depthMeters: 0,
        },
      ],
    }),
  );
  await open.setInputFiles({
    name: "arc-layout.ops",
    mimeType: "application/zip",
    buffer: await archive.generateAsync({ type: "nodebuffer" }),
  });
  await expect(
    page.getByText("Document opened locally", { exact: true }),
  ).toBeVisible();
  const arcTab = page.getByRole("tab", { name: /Arc layout.pdf/ });
  await expect(arcTab).toHaveAttribute("aria-selected", "true");
  const button = (name) => page.getByRole("button", { name, exact: true });
  const rows = page.locator("tbody tr");
  const arcRow = rows.filter({ hasText: "Clearance arc" });
  const realPath = surface.locator(":scope > g > [data-arc-markup]");
  const status = page.getByLabel("Arc placement");
  const sidebar = page.locator(".right-panel:visible");
  const workspace = page.locator(".viewport:visible");
  const staged = surface.getByTestId("arc-placement-point");
  const snap = page.getByRole("checkbox", {
    name: "Snap to Markup",
    exact: true,
  });
  const guide = surface.getByTestId("markup-snap-guide");
  const props = page.getByRole("group", { name: "Arc geometry", exact: true });
  const endpoint = surface.getByTestId("vertex-1");
  const middle = surface.getByTestId("arc-midpoint-handle");
  const refit = button("Refit through point");
  const apply = button("Apply curve");
  const pinned = props.getByLabel("Arc draft");
  const click = (position) => surface.click({ position });
  const hover = (position) => surface.hover({ position });
  const select = () => arcRow.click();
  const drag = async (handle, to) => {
    await handle.scrollIntoViewIfNeeded();
    const bounds = await handle.boundingBox();
    const canvas = await surface.boundingBox();
    await page.mouse.move(
      bounds.x + bounds.width / 2,
      bounds.y + bounds.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(canvas.x + to.x, canvas.y + to.y, { steps: 3 });
    await page.mouse.up();
  };

  await button("Zoom in").click();
  await expect(
    page.locator(".view-controls").getByText("100%", { exact: true }),
  ).toBeVisible();
  await expect(snap).not.toBeChecked();
  await rows.filter({ hasText: "Snap endpoint" }).click();
  await expect(sidebar).toContainText("Markup properties");
  const sidebarScroll = await sidebar.evaluate((node) => {
    node.scrollTop = node.scrollHeight;
    return node.scrollTop;
  });
  if (await page.evaluate(() => innerWidth <= 980 && innerHeight <= 700))
    expect(sidebarScroll).toBeGreaterThan(0);
  await button("Arc").press("Enter");
  await expect(sidebar).toContainText("Tool properties");
  await expect(status).toHaveText("Choose the start point");
  const workspaceBounds = await workspace.boundingBox();
  const expectUnobstructedPlacement = async () => {
    await expect(status).toBeInViewport({ ratio: 1 });
    const [instruction, panel, clip] = await Promise.all([
      status.boundingBox(),
      sidebar.boundingBox(),
      workspace.boundingBox(),
    ]);
    expect(instruction.x).toBeGreaterThanOrEqual(clip.x + clip.width);
    expect(instruction.x + instruction.width).toBeLessThanOrEqual(
      panel.x + panel.width,
    );
    expect(instruction.y).toBeGreaterThanOrEqual(panel.y);
    expect(instruction.y + instruction.height).toBeLessThanOrEqual(
      panel.y + panel.height,
    );
    expect(clip).toEqual(workspaceBounds);
  };
  await expectUnobstructedPlacement();
  await click(from);
  await expect(status).toHaveText("Choose a point on the arc");
  await click(from);
  await expect(status.getByRole("alert")).toContainText(
    "different from the start point",
  );
  await click(through);
  await expect(status).toHaveText("Choose the end point");
  await expect(staged).toHaveCount(2);
  await hover(end);
  await expect(realPath).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(rows).toHaveCount(1);
  await expect(button("Finish markup")).toHaveCount(0);
  // Captured pan must drop the hover preview even when the page does not scroll.
  await page.mouse.down({ button: "middle" });
  await expect(realPath).toHaveCount(0);
  await page.mouse.up({ button: "middle" });
  await expect(staged).toHaveCount(2);
  await hover({ x: end.x + 2, y: end.y });
  await expect(realPath).toHaveCount(1);
  await page.keyboard.press("Control+Shift+Tab");
  await expect(neighbor).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Control+Tab");
  await expect(arcTab).toHaveAttribute("aria-selected", "true");
  await expect(staged).toHaveCount(2);
  await expect(realPath).toHaveCount(0);
  await click(invalidEnd);
  await expect(status.getByRole("alert")).toContainText("off the line");
  await expectUnobstructedPlacement();
  await expect(surface).toBeFocused();
  await expect(rows).toHaveCount(1);
  await expect(button("Undo")).toBeDisabled();
  await page.keyboard.press("Backspace");
  await expect(status).toHaveText("Choose a point on the arc");
  await expect(staged).toHaveCount(1);
  await click(through);
  await page.keyboard.press("Escape");
  await expect(status).toHaveCount(0);
  await expect(staged).toHaveCount(0);
  await expect(button("Undo")).toBeDisabled();

  await snap.check();
  await button("Arc").click();
  await hover({ x: from.x + 6, y: from.y });
  await expect(guide).toHaveAttribute("data-target-kind", "endpoint");
  await click({ x: from.x + 6, y: from.y });
  await expect(staged.first()).toHaveAttribute("cx", "124");
  await click(through);
  await click(invalidEnd);
  await expect(status.getByRole("alert")).toContainText("off the line");
  await hover(end);
  await expect(realPath).toHaveCount(1);
  await expectUnobstructedPlacement();
  if (capture) await capture("placement");
  await click(end);
  await expect(rows).toHaveCount(2);
  await expect(status).toHaveText("Choose the start point");
  await expect(status.getByRole("alert")).toHaveCount(0);
  await expect(staged).toHaveCount(0);
  await expect(realPath).toHaveCount(1);
  await snap.uncheck();
  await button("Select").click();
  const arc = rows.filter({ hasText: /Arc.*Review note/ });
  await arc.click();
  await page
    .getByLabel("Label / comment", { exact: true })
    .fill("Clearance arc");
  await expectArcMarkup(page);
  await expect(props).toContainText(
    "Refit through a point to set a new circular sweep",
  );
  await expect(button("Restore straight")).toHaveCount(0);
  await expect(
    page.getByRole("group", { name: "Polylength segments" }),
  ).toHaveCount(0);
  const overflow = await props.evaluate((node) => {
    const side = node.closest(".right-panel");
    return Math.max(
      side.scrollWidth - side.clientWidth,
      node.getBoundingClientRect().right -
        (side.getBoundingClientRect().left +
          side.clientLeft +
          side.clientWidth),
    );
  });
  expect(overflow).toBeLessThanOrEqual(1);
  if (capture) {
    await props.scrollIntoViewIfNeeded();
    await capture("geometry");
  }

  const originalPath = await realPath.getAttribute("d");
  const midpointX = Number(await middle.getAttribute("cx"));
  expect(midpointX).toBeCloseTo(164 + 40 * Math.SQRT1_2, 8);
  expect(midpointX).not.toBe(through.x);
  await drag(endpoint, { x: 174, y: 120 });
  await expect(endpoint).toHaveAttribute("cx", "174");
  await expect(realPath).not.toHaveAttribute("d", originalPath);
  await button("Undo").click();
  await select();
  await expect(endpoint).toHaveAttribute("cx", "164");
  await expect(realPath).toHaveAttribute("d", originalPath);

  await drag(middle, { x: 205, y: 188 });
  expect(Number(await middle.getAttribute("cx"))).toBeGreaterThan(
    midpointX + 8,
  );
  await expect(realPath).not.toHaveAttribute("d", originalPath);
  await button("Undo").click();
  await select();
  await expect(realPath).toHaveAttribute("d", originalPath);

  await refit.press("Enter");
  await click(invalidRefit);
  await expect(pinned).toHaveText("Choose a point off the segment line");
  await expect(apply).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(refit).toBeFocused();
  await expect(realPath).toHaveAttribute("d", originalPath);

  await refit.press("Enter");
  await click(otherThrough);
  await expect(apply).toBeEnabled();
  await expect(realPath).not.toHaveAttribute("d", originalPath);
  await apply.press("Enter");
  await expect(refit).toBeFocused();
  await expect(realPath).not.toHaveAttribute("d", originalPath);
  await button("Undo").click();
  await expect(realPath).toHaveAttribute("d", originalPath);

  await snap.check();
  await button("Arc").click();
  await hover({ x: 194, y: 187 });
  await expect(guide).toHaveAttribute("data-target-kind", "midpoint");
  await page.keyboard.press("Escape");
  await expect(guide).toHaveCount(0);
  await expectArcMarkup(page);
  await button("Quantities").click();
  await expect(
    page.getByRole("dialog", { name: "Quantity summary" }),
  ).toContainText("No calibrated quantities in this view.");
  await button("Close quantity summary").click();
  return original;
}
