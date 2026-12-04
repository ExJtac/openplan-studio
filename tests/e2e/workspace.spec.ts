import { test, expect, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import fs from "node:fs/promises";
async function sample(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Open sample drawing" }).click();
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
}
async function drag(
  page: Page,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
) {
  const b = (await page.getByTestId("drawing-surface").boundingBox())!;
  await page.mouse.move(b.x + x1 * b.width, b.y + y1 * b.height);
  await page.mouse.down();
  await page.mouse.move(b.x + x2 * b.width, b.y + y2 * b.height, { steps: 5 });
  await page.mouse.up();
}
test("every drawing tool remains pointer reachable at the minimum window width", async ({
  page,
}) => {
  await page.setViewportSize({ width: 980, height: 700 });
  await sample(page);
  const tools = page.locator(".drawing-toolbar .tools button");
  await expect(tools.first()).toBeVisible();
  for (const tool of await tools.all()) {
    await tool.scrollIntoViewIfNeeded();
    const centerHitsTool = await tool.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const hit = document.elementFromPoint(
        box.x + box.width / 2,
        box.y + box.height / 2,
      );
      return hit !== null && element.contains(hit);
    });
    expect(
      centerHitsTool,
      (await tool.getAttribute("aria-label")) ?? "Drawing tool",
    ).toBe(true);
    await tool.click();
    await expect(tool).toHaveAttribute("aria-pressed", "true");
  }
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await expect(page.locator("tbody tr")).toHaveCount(0);
});
test("review, measure, undo, save, reopen and export", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await sample(page);
  await page.getByRole("button", { name: "Length", exact: true }).click();
  await drag(page, 0.1, 0.2, 0.4, 0.2);
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(page.locator("tbody tr")).toContainText("16.67 ft");
  await page.getByRole("button", { name: "Rectangle", exact: true }).click();
  await drag(page, 0.2, 0.3, 0.4, 0.5);
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await page.getByRole("button", { name: "Area", exact: true }).click();
  const b = (await page.getByTestId("drawing-surface").boundingBox())!;
  for (const [x, y] of [
    [0.6, 0.5],
    [0.7, 0.5],
    [0.7, 0.6],
  ])
    await page.mouse.click(b.x + x * b.width, b.y + y * b.height);
  await page.keyboard.press("Enter");
  await expect(page.locator("tbody tr")).toHaveCount(3);
  const saveEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  const saved = await saveEvent;
  const projectPath = info.outputPath("review.ops");
  await saved.saveAs(projectPath);
  await page.getByRole("button", { name: "Open sample drawing" }).click();
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  await expect(page.locator("tbody tr")).toHaveCount(0);
  await page.getByLabel("Open PDF or project").setInputFiles(projectPath);
  await expect(page.locator("tbody tr")).toHaveCount(3);
  await page.getByRole("button", { name: "Rotate page", exact: true }).click();
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  const exportEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export PDF", exact: true }).click();
  const exported = await exportEvent;
  const pdfPath = info.outputPath("review.pdf");
  await exported.saveAs(pdfPath);
  const pdf = await PDFDocument.load(await fs.readFile(pdfPath));
  expect(pdf.getPageCount()).toBe(2);
  expect(pdf.getPage(0).getRotation().angle).toBe(90);
  await page.screenshot({
    path: info.outputPath("workspace.png"),
    fullPage: true,
  });
  expect(errors).toEqual([]);
  await expect(page.getByRole("alert")).toHaveCount(0);
});
test("calibration, text search, CSV and invalid files", async ({
  page,
}, info) => {
  await sample(page);
  await page
    .getByRole("button", { name: "Calibrate two points", exact: true })
    .click();
  await drag(page, 0.1, 0.2, 0.4, 0.2);
  await page.getByLabel("Known distance").fill("30");
  await page.getByRole("button", { name: "Apply to this page" }).click();
  await page.getByRole("button", { name: "Length", exact: true }).click();
  await drag(page, 0.1, 0.3, 0.4, 0.3);
  await expect(page.locator("tbody tr")).toContainText("30 ft");
  await page.getByLabel("Search PDF text").fill("DRAWING NOTES");
  await page
    .getByRole("button", { name: "Search document", exact: true })
    .click();
  await page.getByRole("button", { name: /Page 2.*DRAWING NOTES/ }).click();
  await expect(page.getByText("Page 2 / 2")).toBeVisible();
  const event = page.waitForEvent("download");
  await page.getByRole("button", { name: "CSV", exact: true }).click();
  const csv = await event;
  await csv.saveAs(info.outputPath("register.csv"));
  const csvText = await fs.readFile(info.outputPath("register.csv"), "utf8");
  expect(Number(csvText.match(/"Review note","([^"]+)"/)?.[1])).toBeCloseTo(30);
  page.on("dialog", (dialog) => dialog.accept());
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "broken.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("not a pdf"),
  });
  await expect(page.getByRole("alert")).toBeVisible();
  await page.getByRole("tab", { name: "North House — A-101.pdf" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(1);
});

test("drag, resize, duplicate and undo preserve measurements", async ({
  page,
}) => {
  await sample(page);
  await page.getByRole("button", { name: "Length", exact: true }).click();
  await drag(page, 0.1, 0.2, 0.4, 0.2);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await drag(page, 0.25, 0.2, 0.3, 0.25);
  await expect(page.locator("tbody tr")).toContainText("16.67 ft");
  const surface = (await page.getByTestId("drawing-surface").boundingBox())!;
  const vertex = page.getByTestId("vertex-1");
  const v = (await vertex.boundingBox())!;
  await page.mouse.move(v.x + v.width / 2, v.y + v.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    v.x + v.width / 2 + surface.width * 0.3,
    v.y + v.height / 2,
  );
  await page.mouse.up();
  await expect(page.locator("tbody tr")).toContainText("33.33 ft");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.locator("tbody tr")).toContainText("16.67 ft");
  await page.locator("tbody tr").click();
  await page
    .getByRole("button", { name: "Duplicate markup", exact: true })
    .click();
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await expect(page.locator("tbody tr").last()).toContainText("16.67 ft");
  await page.getByRole("button", { name: "Layers", exact: true }).click();
  await page.getByRole("checkbox", { name: "General" }).uncheck();
  await expect(
    page.getByTestId("drawing-surface").locator("polyline"),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(
    page.getByTestId("drawing-surface").locator("polyline"),
  ).not.toHaveCount(0);
});

test("quantity summary respects filtering and explains missing scales", async ({
  page,
}, info) => {
  await sample(page);
  await page.getByRole("button", { name: "Length", exact: true }).click();
  await drag(page, 0.1, 0.2, 0.4, 0.2);
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  await drag(page, 0.1, 0.2, 0.4, 0.2);
  await page.getByRole("button", { name: "Quantities", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Quantity summary" });
  await expect(dialog).toContainText("16.67 ft");
  await expect(dialog).toContainText("1 measurement(s) excluded");
  await dialog.screenshot({ path: info.outputPath("quantities.png") });
  const event = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export quantity CSV" }).click();
  const csv = await event;
  await csv.saveAs(info.outputPath("quantities.csv"));
  expect(
    await fs.readFile(info.outputPath("quantities.csv"), "utf8"),
  ).toContain("Missing page scale");
  await page.getByRole("button", { name: "Close quantity summary" }).click();
  await page.getByLabel("Filter markups").fill("no matching markup");
  await page.getByRole("button", { name: "Quantities", exact: true }).click();
  await expect(dialog).toContainText("No calibrated quantities in this view.");
});
