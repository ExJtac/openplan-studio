import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import { PDFDocument } from "pdf-lib";
import { emptyProject, measurement, type Markup } from "../model";
import { loadProject, saveProject } from "../project";

async function fixture() {
  const pdf = await PDFDocument.create();
  pdf.addPage([600, 400]);
  const project = emptyProject("handles.pdf");
  project.scales[0] = { metersPerPoint: 0.03, unit: "m", label: "Plan" };
  const mark: Markup = {
    id: "a",
    page: 0,
    kind: "length",
    points: [
      { x: 100, y: 250 },
      { x: 200, y: 250 },
    ],
    color: "#d94841",
    width: 2,
    text: "First length",
    author: "Reviewer",
    status: "Open",
    layer: "Review",
    created: "",
    depthMeters: 1,
  };
  project.markups = [
    mark,
    {
      ...mark,
      id: "b",
      kind: "rectangle",
      text: "Box",
      points: [
        { x: 260, y: 150 },
        { x: 340, y: 230 },
      ],
    },
  ];
  return { project, pdf: await pdf.save() };
}

async function saved(page: Page, path: string) {
  const event = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await (await event).saveAs(path);
  const b = await fs.readFile(path);
  return loadProject(
    b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer,
  );
}

// The pointer lands on whole screen pixels, so allow half a PDF point.
function expectPoints(markup: Markup, points: [number, number][]) {
  expect(markup.points).toHaveLength(points.length);
  points.forEach(([x, y], index) => {
    expect(Math.abs(markup.points[index].x - x)).toBeLessThan(0.5);
    expect(Math.abs(markup.points[index].y - y)).toBeLessThan(0.5);
  });
}

// Where a PDF point of the 600 × 400 sheet is on screen.
async function onScreen(page: Page, x: number, y: number) {
  const box = (await page.getByTestId("drawing-surface").boundingBox())!;
  return {
    x: box.x + (x / 600) * box.width,
    y: box.y + ((400 - y) / 400) * box.height,
  };
}

async function middle(page: Page, testId: string) {
  const box = (await page.getByTestId(testId).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

// A point `degrees` clockwise on screen from `from`, about `center`.
function turned(
  center: { x: number; y: number },
  from: { x: number; y: number },
  degrees: number,
) {
  const angle = (degrees * Math.PI) / 180;
  const x = from.x - center.x;
  const y = from.y - center.y;
  return {
    x: center.x + x * Math.cos(angle) - y * Math.sin(angle),
    y: center.y + x * Math.sin(angle) + y * Math.cos(angle),
  };
}

test("drags the selection frame to resize and rotate as single Undo steps", async ({
  page,
}, info) => {
  const input = await fixture();
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "handles.ops",
    mimeType: "application/zip",
    buffer: Buffer.from(await saveProject(input.project, input.pdf)),
  });
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  const frame = page.getByTestId("transform-frame");
  const readout = page.getByTestId("transform-readout");
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  await expect(frame).toHaveCount(0);
  await page.locator(".register tbody tr").nth(0).click();
  await expect(page.locator(".selection-toolbar")).toContainText("1 selected");
  await expect(frame).toBeVisible();
  await expect(
    page.getByLabel("Resize selection from the bottom right"),
  ).toBeVisible();
  await expect(page.getByLabel("Rotate selection")).toBeVisible();
  await page.screenshot({ path: info.outputPath("frame.png") });

  // The bottom-right corner resizes about the top-left of the shown bounds,
  // PDF (100, 250).
  const fixed = await onScreen(page, 100, 250);
  const grab = await middle(page, "transform-bottom-right");
  await page.mouse.move(grab.x, grab.y);
  await page.mouse.down();
  await page.mouse.move(
    fixed.x + (grab.x - fixed.x) * 1.5,
    fixed.y + (grab.y - fixed.y) * 1.5,
    { steps: 4 },
  );
  await expect(frame).toHaveCount(0);
  await expect(page.getByTestId("transform-preview")).toBeVisible();
  expect(parseFloat((await readout.textContent())!)).toBeCloseTo(150, 0);
  await expect(readout).toContainText("%");
  await page.screenshot({ path: info.outputPath("resizing.png") });

  // Escape abandons the drag and leaves nothing to undo.
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("transform-preview")).toHaveCount(0);
  await page.mouse.up();
  await expect(undo).toBeDisabled();

  await page.locator(".register tbody tr").nth(0).click();
  await expect(frame).toBeVisible();
  await page.mouse.move(grab.x, grab.y);
  await page.mouse.down();
  await page.mouse.move(
    fixed.x + (grab.x - fixed.x) * 2,
    fixed.y + (grab.y - fixed.y) * 2,
    { steps: 4 },
  );
  await page.mouse.up();
  await expect(frame).toBeVisible();
  const doubled = (await saved(page, info.outputPath("doubled.ops"))).project;
  expectPoints(doubled.markups[0], [
    [100, 250],
    [300, 250],
  ]);
  expect(doubled.markups[0].width).toBe(2);
  expect(measurement(doubled.markups[0], doubled.scales[0])!.value).toBeCloseTo(
    6,
    1,
  );
  expect(doubled.markups[1]).toEqual(input.project.markups[1]);
  await undo.click();
  await expect(undo).toBeDisabled();
  expect(
    (await saved(page, info.outputPath("undone.ops"))).project.markups,
  ).toEqual(input.project.markups);

  // The rotation handle turns the line about its middle, PDF (150, 250).
  // Shift holds the turn to 15° steps.
  await page.locator(".register tbody tr").nth(0).click();
  await expect(frame).toBeVisible();
  const center = await onScreen(page, 150, 250);
  const handle = await middle(page, "transform-rotate");
  await page.mouse.move(handle.x, handle.y);
  await page.mouse.down();
  const free = turned(center, handle, 37);
  await page.mouse.move(free.x, free.y, { steps: 4 });
  expect(parseFloat((await readout.textContent())!)).toBeCloseTo(37, 0);
  await expect(readout).toContainText("°");
  await page.keyboard.down("Shift");
  const stepped = turned(center, handle, 50);
  await page.mouse.move(stepped.x, stepped.y, { steps: 4 });
  await expect(readout).toHaveText("45°");
  await page.screenshot({ path: info.outputPath("rotating.png") });
  await page.mouse.up();
  await page.keyboard.up("Shift");
  const line = (await saved(page, info.outputPath("turned.ops"))).project;
  const half = 50 * Math.SQRT1_2;
  expect(line.markups[0].points[0].x).toBeCloseTo(150 - half, 6);
  expect(line.markups[0].points[0].y).toBeCloseTo(250 + half, 6);
  expect(line.markups[0].points[1].x).toBeCloseTo(150 + half, 6);
  expect(line.markups[0].points[1].y).toBeCloseTo(250 - half, 6);
  expect(measurement(line.markups[0], line.scales[0])!.value).toBeCloseTo(3, 9);
  await undo.click();
  await expect(undo).toBeDisabled();
});

test("a selection with a box turns in quarter steps from the frame", async ({
  page,
}, info) => {
  const input = await fixture();
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "handles.ops",
    mimeType: "application/zip",
    buffer: Buffer.from(await saveProject(input.project, input.pdf)),
  });
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  await page
    .getByRole("button", { name: "Select sheet markups", exact: true })
    .click();
  await expect(page.locator(".selection-toolbar")).toContainText("2 selected");
  const readout = page.getByTestId("transform-readout");
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  // The selection's shown bounds run from PDF (100, 250) to (340, 150).
  const center = await onScreen(page, 220, 200);
  const handle = await middle(page, "transform-rotate");

  // A short turn falls back to no turn, which is not an edit.
  await page.mouse.move(handle.x, handle.y);
  await page.mouse.down();
  const short = turned(center, handle, 40);
  await page.mouse.move(short.x, short.y, { steps: 4 });
  await expect(readout).toHaveText("0°");
  await page.mouse.up();
  await expect(undo).toBeDisabled();

  await page.mouse.move(handle.x, handle.y);
  await page.mouse.down();
  const far = turned(center, handle, 55);
  await page.mouse.move(far.x, far.y, { steps: 4 });
  await expect(readout).toHaveText("90°");
  await page.mouse.up();
  const after = (await saved(page, info.outputPath("quarter.ops"))).project;
  // A quarter turn clockwise on screen about PDF (220, 200).
  expect(after.markups[0].points).toEqual([
    { x: 270, y: 320 },
    { x: 270, y: 220 },
  ]);
  expect(after.markups[1].points).toEqual([
    { x: 170, y: 160 },
    { x: 250, y: 80 },
  ]);
  await undo.click();
  await expect(undo).toBeDisabled();
  expect(
    (await saved(page, info.outputPath("undone.ops"))).project.markups,
  ).toEqual(input.project.markups);
});
