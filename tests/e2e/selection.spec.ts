import { test, expect, type Page } from "@playwright/test";
import { PDFDocument, PDFName, PDFNumber, degrees } from "pdf-lib";
import fs from "node:fs/promises";
import { emptyProject, type Markup, measurement } from "../../src/model";
import { saveProject, loadProject } from "../../src/project";
async function fixture() {
  const pdf = await PDFDocument.create();
  pdf.addPage([600, 400]);
  const p = pdf.addPage([600, 400]);
  p.setMediaBox(20, 30, 600, 400);
  p.setCropBox(30, 40, 580, 380);
  p.setRotation(degrees(90));
  p.node.set(PDFName.of("UserUnit"), PDFNumber.of(2));
  const project = emptyProject("selection.pdf");
  project.scales[0] = {
    metersPerPoint: 0.03,
    metersPerPointY: 0.08,
    unit: "m",
    label: "Source axes",
  };
  project.scales[1] = {
    metersPerPoint: 4,
    unit: "ft",
    label: "Different destination",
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
    { ...mark, id: "hidden", layer: "Hidden", text: "Hidden length" },
  ];
  project.hiddenLayers = ["Hidden"];
  return { project, pdf: await pdf.save() };
}
async function draw(page: Page, a: [number, number], b: [number, number]) {
  const box = (await page.getByTestId("drawing-surface").boundingBox())!;
  const p = ([x, y]: [number, number]) => ({
    x: box.x + (x / 600) * box.width,
    y: box.y + ((400 - y) / 400) * box.height,
  });
  const from = p(a),
    to = p(b);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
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
test("multi-selection moves, aligns and edits as one undo operation while hidden sheets/layers remain unchanged", async ({
  page,
}, info) => {
  const input = await fixture();
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "selection.ops",
    mimeType: "application/zip",
    buffer: Buffer.from(await saveProject(input.project, input.pdf)),
  });
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  const rows = page.locator(".register tbody tr");
  await rows.nth(0).click();
  await rows.nth(1).click({ modifiers: ["Shift"] });
  await expect(page.locator(".selection-toolbar")).toContainText("2 selected");
  await expect(page.getByTestId("vertex-0")).toHaveCount(0);
  await draw(page, [100, 300], [130, 280]);
  const moved = await saved(page, info.outputPath("moved.ops"));
  expect(moved.project.markups[0].points[0].x).toBeCloseTo(80);
  expect(moved.project.markups[1].points[0].x).toBeCloseTo(250);
  expect(measurement(moved.project.markups[0])?.value).toBeCloseTo(3);
  expect(moved.project.markups[2]).toEqual(input.project.markups[2]);
  expect(moved.project.markups[3]).toEqual(input.project.markups[3]);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  const undone = await saved(page, info.outputPath("undone.ops"));
  expect(undone.project.markups).toEqual(input.project.markups);
  await page
    .getByRole("button", { name: "Select sheet markups", exact: true })
    .click();
  await expect(page.locator(".selection-toolbar")).toContainText("3 selected");
  await page.getByLabel("Selection status").selectOption("Accepted");
  await page.getByLabel("Align selection").selectOption("left");
  await page.screenshot({
    path: info.outputPath("multi-selection.png"),
    fullPage: true,
  });
  const aligned = await saved(page, info.outputPath("aligned.ops"));
  for (const m of aligned.project.markups.slice(0, 3)) {
    expect(Math.min(...m.points.map((p) => p.x))).toBeCloseTo(50);
    expect(m.status).toBe("Accepted");
  }
  expect(aligned.project.markups[3]).toEqual(input.project.markups[3]);
  await page
    .getByRole("button", { name: "Delete selection", exact: true })
    .click();
  await expect(rows).toHaveCount(1);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(rows).toHaveCount(4);
  await page
    .getByRole("button", { name: "Clear selection", exact: true })
    .isDisabled();
  await draw(page, [30, 330], [180, 250]);
  await expect(page.locator(".selection-toolbar")).toContainText("1 selected");
  await page.screenshot({
    path: info.outputPath("selection.png"),
    fullPage: true,
  });
});
test("system clipboard transfers independent markup copies across rotated UserUnit sheets and rejects malformed content", async ({
  page,
  context,
}, info) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const input = await fixture();
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "selection.ops",
    mimeType: "application/zip",
    buffer: Buffer.from(await saveProject(input.project, input.pdf)),
  });
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  await page
    .getByRole("button", { name: "Select sheet markups", exact: true })
    .click();
  await page.getByRole("button", { name: "Copy", exact: true }).click();
  await expect(page.getByText(/3 markup\(s\) copied/)).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(JSON.parse(copied).format).toBe("openplan-markups");
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await expect(page.getByTestId("drawing-surface")).toHaveAttribute(
    "data-source-page",
    "2",
  );
  await page.getByRole("button", { name: "Paste", exact: true }).click();
  await expect(page.locator(".register tbody tr")).toHaveCount(7);
  const pasted = await saved(page, info.outputPath("pasted.ops"));
  expect(pasted.pdf).toEqual(input.pdf);
  const copies = pasted.project.markups.slice(4);
  expect(copies.map((m) => m.page)).toEqual([1, 1, 1]);
  expect(
    copies.every((m) => !input.project.markups.some((v) => v.id === m.id)),
  ).toBe(true);
  expect(measurement(copies[0])?.value).toBeCloseTo(3);
  expect(measurement(copies[2])?.value).toBeCloseTo(2.1);
  expect(copies[0].points[1].x - copies[0].points[0].x).toBeCloseTo(0);
  expect(Math.abs(copies[0].points[1].y - copies[0].points[0].y)).toBeCloseTo(
    50,
  );
  await page.getByRole("button", { name: "Cut", exact: true }).click();
  await expect(page.locator(".register tbody tr")).toHaveCount(4);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.locator(".register tbody tr")).toHaveCount(7);
  await page.evaluate(() => navigator.clipboard.writeText("unrelated text"));
  await page.getByRole("button", { name: "Paste", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "clipboard does not contain OpenPlan markups",
  );
  await expect(page.locator(".register tbody tr")).toHaveCount(7);
});

test("Escape cancels selection gestures, shortcuts respect text fields and a failed clipboard write never cuts markups", async ({
  page,
  context,
}, info) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const input = await fixture();
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "selection.ops",
    mimeType: "application/zip",
    buffer: Buffer.from(await saveProject(input.project, input.pdf)),
  });
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  await page.locator(".register tbody tr").nth(0).click();
  await page
    .locator(".register tbody tr")
    .nth(1)
    .click({ modifiers: ["ControlOrMeta"] });
  const box = (await page.getByTestId("drawing-surface").boundingBox())!;
  await page.mouse.move(box.x + box.width / 6, box.y + box.height / 4);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 4, box.y + box.height / 3, {
    steps: 4,
  });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  const canceled = await saved(page, info.outputPath("canceled.ops"));
  expect(canceled.project.markups).toEqual(input.project.markups);
  await page
    .getByRole("button", { name: "Select sheet markups", exact: true })
    .click();
  await page.getByLabel("Filter markups").fill("length");
  await page.keyboard.press("ControlOrMeta+a");
  await expect(page.locator(".selection-toolbar")).toContainText("3 selected");
  await page.getByLabel("Filter markups").fill("");
  await page
    .getByRole("button", { name: "Clear selection", exact: true })
    .click();
  await page.keyboard.press("ControlOrMeta+a");
  await expect(page.locator(".selection-toolbar")).toContainText("3 selected");
  await page.evaluate(() =>
    Object.defineProperty(navigator.clipboard, "writeText", {
      configurable: true,
      value: async () => {
        throw new Error("Clipboard write blocked for test");
      },
    }),
  );
  await page.keyboard.press("ControlOrMeta+x");
  await expect(page.getByRole("alert")).toContainText(
    "Clipboard write blocked",
  );
  await expect(page.locator(".register tbody tr")).toHaveCount(4);
  await page.evaluate(() =>
    Reflect.deleteProperty(navigator.clipboard, "writeText"),
  );
  await page.keyboard.press("ControlOrMeta+c");
  await expect(page.getByText(/3 markup\(s\) copied/)).toBeVisible();
  page.on("dialog", (d) => d.accept());
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "new-drawing.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(input.pdf),
  });
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  await expect(page.locator(".register tbody tr")).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+v");
  await expect(page.locator(".register tbody tr")).toHaveCount(3);
  await expect(page.locator(".register tbody tr").nth(0)).toContainText("3 m");
  await expect(page.locator(".register tbody tr").nth(2)).toContainText(
    "2.1 m",
  );
  await page.getByLabel("PDF export mode").selectOption("annotations");
  const event = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export PDF", exact: true }).click();
  await (await event).saveAs(info.outputPath("clipboard-native.pdf"));
  await page
    .getByLabel("Open PDF or project")
    .setInputFiles(info.outputPath("clipboard-native.pdf"));
  await expect(page.locator(".register tbody tr")).toHaveCount(3);
  await expect(page.locator(".register tbody tr").nth(0)).toContainText("3 m");
});
