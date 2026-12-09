import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import { PDFDocument } from "pdf-lib";
import { emptyProject, measurement, type Markup } from "../model";
import { loadProject, saveProject } from "../project";

async function fixture() {
  const pdf = await PDFDocument.create();
  pdf.addPage([600, 400]);
  const project = emptyProject("transform.pdf");
  project.scales[0] = {
    metersPerPoint: 0.03,
    metersPerPointY: 0.08,
    unit: "m",
    label: "Source axes",
  };
  const mark: Markup = {
    id: "a",
    page: 0,
    kind: "length",
    points: [
      { x: 50, y: 300 },
      { x: 150, y: 300 },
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
        { x: 220, y: 150 },
        { x: 300, y: 230 },
      ],
    },
    {
      ...mark,
      id: "c",
      text: "Third length",
      points: [
        { x: 430, y: 80 },
        { x: 500, y: 80 },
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

function expectPoints(markup: Markup, points: [number, number][]) {
  expect(markup.points).toHaveLength(points.length);
  points.forEach(([x, y], index) => {
    expect(markup.points[index].x).toBeCloseTo(x, 6);
    expect(markup.points[index].y).toBeCloseTo(y, 6);
  });
}

test("resizes and rotates the selection together as single Undo steps", async ({
  page,
}, info) => {
  const input = await fixture();
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "transform.ops",
    mimeType: "application/zip",
    buffer: Buffer.from(await saveProject(input.project, input.pdf)),
  });
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  const open = page.getByRole("button", {
    name: "Resize / rotate",
    exact: true,
  });
  await expect(open).toBeDisabled();
  await page
    .getByRole("button", { name: "Select sheet markups", exact: true })
    .click();
  await expect(page.locator(".selection-toolbar")).toContainText("3 selected");
  await open.click();
  const dialog = page.getByRole("dialog", { name: "Resize and rotate" });
  await expect(dialog).toContainText("all 3 selected markups together");
  const apply = dialog.getByRole("button", {
    name: "Apply size and rotation",
    exact: true,
  });
  await expect(apply).toBeDisabled();

  // A rectangle stores a box square to the sheet, so a free angle is refused.
  await dialog.getByLabel("Rotation (° clockwise)").fill("30");
  await expect(dialog.getByRole("alert")).toContainText(
    "Rectangle markup stays square to the sheet",
  );
  await expect(apply).toBeDisabled();
  await dialog.getByLabel("Rotation (° clockwise)").fill("0");
  await dialog.getByLabel("Size (%)").fill("50");
  await dialog.getByLabel("Fixed point").selectOption("bottom-left");
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("transform-dialog.png") });
  await apply.click();
  await expect(dialog).toHaveCount(0);
  await expect(open).toBeFocused();

  // The shown bottom-left corner of the selection is PDF (50, 80).
  const halved = await saved(page, info.outputPath("halved.ops"));
  const [a, b, c] = halved.project.markups;
  expectPoints(a, [
    [50, 190],
    [100, 190],
  ]);
  expectPoints(b, [
    [135, 115],
    [175, 155],
  ]);
  expectPoints(c, [
    [240, 80],
    [275, 80],
  ]);
  expect(a.width).toBe(2);
  expect(measurement(a, halved.project.scales[0])!.value).toBeCloseTo(1.5, 9);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  expect(
    (await saved(page, info.outputPath("undone.ops"))).project.markups,
  ).toEqual(input.project.markups);

  // Quarter turns apply at once and leave the dialog open for another.
  await page
    .getByRole("button", { name: "Select sheet markups", exact: true })
    .click();
  await open.click();
  await dialog
    .getByRole("button", { name: "Rotate 90° right", exact: true })
    .click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  const turned = await saved(page, info.outputPath("turned.ops"));
  // The selection turns about its center, PDF (275, 190).
  expectPoints(turned.project.markups[0], [
    [385, 415],
    [385, 315],
  ]);
  expectPoints(turned.project.markups[1], [
    [235, 245],
    [315, 165],
  ]);
  await page.getByRole("button", { name: "Undo", exact: true }).click();

  // One measured line turns freely and takes the scale of its new direction.
  await page.locator(".register tbody tr").nth(0).click();
  await expect(page.locator(".selection-toolbar")).toContainText("1 selected");
  await open.click();
  await expect(dialog).toContainText("Changes the selected markup.");
  await dialog.getByLabel("Rotation (° clockwise)").fill("90");
  await apply.click();
  await expect(dialog).toHaveCount(0);
  const line = (await saved(page, info.outputPath("line.ops"))).project;
  expectPoints(line.markups[0], [
    [100, 350],
    [100, 250],
  ]);
  expect(measurement(line.markups[0], line.scales[0])!.value).toBeCloseTo(8, 9);
  expect(line.markups.slice(1)).toEqual(input.project.markups.slice(1));
  await page.screenshot({ path: info.outputPath("transform-applied.png") });
});
