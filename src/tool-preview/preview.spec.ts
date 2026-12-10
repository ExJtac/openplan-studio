import { test, expect, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import fs from "node:fs/promises";
import { emptyProject, type Markup } from "../model";
import { loadProject, saveProject } from "../project";

async function fixture(name: string, scaled: boolean, withMarkup: boolean) {
  const pdf = await PDFDocument.create();
  pdf.addPage([600, 400]);
  const project = emptyProject(name);
  if (scaled)
    project.scales[0] = { metersPerPoint: 0.03, unit: "m", label: "1:85" };
  const mark: Markup = {
    id: "box",
    page: 0,
    kind: "rectangle",
    points: [
      { x: 100, y: 200 },
      { x: 180, y: 250 },
    ],
    color: "#d94841",
    width: 2,
    text: "",
    layer: "Review",
    author: "Reviewer",
    status: "Open",
    created: "",
    depthMeters: 0,
  };
  project.markups = withMarkup ? [mark] : [];
  return { project, pdf: await pdf.save() };
}
async function open(page: Page, input: Awaited<ReturnType<typeof fixture>>) {
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: input.project.name + ".ops",
    mimeType: "application/zip",
    buffer: Buffer.from(await saveProject(input.project, input.pdf)),
  });
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
}
// PDF points on the 600 x 400 sheet to screen pixels.
async function screen(page: Page, x: number, y: number) {
  const b = (await page.getByTestId("drawing-surface").boundingBox())!;
  return {
    x: b.x + (x / 600) * b.width,
    y: b.y + ((400 - y) / 400) * b.height,
  };
}
async function hover(page: Page, x: number, y: number) {
  const p = await screen(page, x, y);
  await page.mouse.move(p.x, p.y, { steps: 3 });
}
async function center(page: Page) {
  const b = (await page.getByTestId("tool-placement-preview").boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}
async function saveBoxTool(page: Page) {
  await page.locator(".register tbody tr").first().click();
  await page.getByRole("button", { name: "Tools", exact: true }).click();
  await page.getByLabel("Tool or set name", { exact: true }).fill("Box tool");
  await page
    .getByRole("button", { name: "Save selection as tool", exact: true })
    .click();
  await expect(page.getByTestId("saved-tool")).toHaveCount(1);
  // A single markup saves as an appearance preset; place its drawing instead.
  await page.getByLabel("Mode for Box tool").selectOption("drawing");
}

test("a saved tool follows the pointer and a click places what was shown", async ({
  page,
}, info) => {
  await page.goto("/");
  await open(page, await fixture("source.pdf", false, true));
  await saveBoxTool(page);
  const rows = page.locator(".register tbody tr");
  const preview = page.getByTestId("tool-placement-preview");
  await page
    .getByRole("button", { name: "Use tool Box tool", exact: true })
    .click();
  // Nothing is shown until the pointer is over the sheet.
  await expect(preview).toHaveCount(0);

  await hover(page, 300, 120);
  await expect(preview).toBeVisible();
  const first = await center(page);
  await hover(page, 420, 300);
  const second = await center(page);
  const from = await screen(page, 300, 120),
    to = await screen(page, 420, 300);
  expect(second.x - first.x).toBeCloseTo(to.x - from.x, 0);
  expect(second.y - first.y).toBeCloseTo(to.y - from.y, 0);
  // The preview is transient: hovering adds no markup.
  await expect(rows).toHaveCount(1);
  await page.screenshot({ path: info.outputPath("tool-preview.png") });

  await page.mouse.down();
  await page.mouse.up();
  await expect(rows).toHaveCount(2);
  // Repeat placement keeps the tool armed: it returns with the next move.
  await expect(preview).toHaveCount(0);
  await hover(page, 430, 310);
  await expect(preview).toBeVisible();

  const event = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await (await event).saveAs(info.outputPath("placed.ops"));
  const bytes = await fs.readFile(info.outputPath("placed.ops"));
  const { project } = await loadProject(
    bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    ) as ArrayBuffer,
  );
  expect(project.markups).toHaveLength(2);
  const [a, b] = project.markups[1].points;
  // Same size as the saved drawing, and where the preview showed it.
  expect(Math.abs(b.x - a.x)).toBeCloseTo(80, 6);
  expect(Math.abs(b.y - a.y)).toBeCloseTo(50, 6);
  const placed = await screen(page, (a.x + b.x) / 2, (a.y + b.y) / 2);
  expect(placed.x).toBeCloseTo(second.x, 0);
  expect(placed.y).toBeCloseTo(second.y, 0);

  // Leaving the sheet and cancelling both remove the preview.
  await page.mouse.move(2, 2);
  await expect(preview).toHaveCount(0);
  await hover(page, 200, 200);
  await expect(preview).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
  await expect(rows).toHaveCount(2);
  // One placement is one Undo step; the preview added none.
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(rows).toHaveCount(1);
});

test("a placement the scale rule refuses shows its reason and no preview", async ({
  page,
}) => {
  await page.goto("/");
  await open(page, await fixture("source.pdf", true, true));
  await saveBoxTool(page);
  await page
    .getByRole("button", { name: "Use page scale", exact: true })
    .click();
  await expect(
    page.getByLabel("Match drawing scale", { exact: true }),
  ).toBeChecked();
  page.on("dialog", (d) => d.accept());
  await open(page, await fixture("unscaled.pdf", false, false));
  await page.getByRole("button", { name: "Tools", exact: true }).click();
  await page
    .getByRole("button", { name: "Use tool Box tool", exact: true })
    .click();
  await hover(page, 300, 200);
  await expect(page.locator(".tool-hint")).toContainText(
    "Not placeable at the pointer: The placement point has no unambiguous scale.",
  );
  await expect(page.getByTestId("tool-placement-preview")).toHaveCount(0);
});
