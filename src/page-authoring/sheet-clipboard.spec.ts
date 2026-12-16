import { test, expect } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import fs from "node:fs/promises";
import { loadProject, saveProject } from "../project";
import { emptyProject, scaleRatios } from "../model";

test("create a scaled project, copy multiple thumbnails from another tab, paste and undo", async ({
  page,
}, info) => {
  await page.goto("/");
  const source = await PDFDocument.create();
  for (let i = 1; i <= 4; i++)
    source.addPage([400 + i * 10, 300]).drawText("Source " + i);
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "Source.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await source.save()),
  });
  const surface = page.getByTestId("drawing-surface");
  await expect(surface).toBeVisible();
  await page.getByRole("menuitem", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "New Project…" }).click();
  await page.getByLabel("Document name").fill("Takeoff");
  await expect(page.getByLabel("Drawing scale", { exact: true })).toHaveCount(
    0,
  );
  await page.getByLabel("Number of sheets").fill("2");
  await page.getByRole("button", { name: "Create document" }).click();
  await expect(page.getByRole("tab", { name: /Takeoff/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  const cards = page.locator(".page-card");
  await expect(cards).toHaveCount(2);
  await page.getByTitle("Set page scale", { exact: true }).click();
  await page.getByText("Scale presets", { exact: true }).click();
  await page
    .getByLabel("Scale preset", { exact: true })
    .selectOption("arch-48");
  await page.getByText(/Apply to other sheets/).click();
  await page
    .getByRole("button", { name: "Select all included sheets" })
    .click();
  await page.getByRole("button", { name: "Apply to 2 sheets" }).click();
  await page.getByRole("tab", { name: /Source.pdf/ }).click();
  await cards.nth(1).click();
  await cards.nth(3).click({ modifiers: ["ControlOrMeta"] });
  await expect(
    page.getByRole("button", { name: "Copy pages", exact: true }),
  ).toHaveText("Copy (2)");
  await page.keyboard.press("Control+c");
  await expect(
    page.getByRole("button", { name: "Paste pages", exact: true }),
  ).toBeEnabled();
  await page.getByRole("tab", { name: /Takeoff/ }).click();
  await cards.first().click();
  await page.keyboard.press("Control+v");
  const modal = page.getByRole("dialog", { name: "Paste pages" });
  await expect(modal).toContainText("Source.pdf");
  await expect(page.getByLabel("Pasted page scales")).toHaveValue("keep");
  await page.getByLabel("Pasted page scales").selectOption("missing");
  await page.getByRole("button", { name: "Paste 2 pages" }).click();
  await expect(modal).toHaveCount(0);
  await expect(cards).toHaveCount(4);
  await expect(cards.locator(".sheet-scale")).toHaveText(Array(4).fill("1:48"));
  await expect(surface).toHaveAttribute("data-source-page", "3");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(cards).toHaveCount(2);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(cards).toHaveCount(4);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  const file = info.outputPath("takeoff.ops");
  await (await download).saveAs(file);
  const saved = await loadProject(
    Uint8Array.from(await fs.readFile(file)).buffer,
  );
  expect(saved.project.pageOrder).toEqual([0, 2, 3, 1]);
  for (const i of [0, 1, 2, 3])
    expect(scaleRatios(saved.project.scales[i], 1, 0).horizontal).toBeCloseTo(
      48,
    );
  const sheets = await PDFDocument.load(saved.pdf);
  expect(sheets.getPages().map((p) => p.getWidth())).toEqual([
    612, 612, 420, 440,
  ]);
  await page.getByRole("tab", { name: /Source.pdf/ }).click();
  await expect(cards).toHaveCount(4);
  await cards.first().click();
  await cards.nth(2).click({ modifiers: ["Shift"] });
  await expect(
    page.getByRole("button", { name: "Copy pages", exact: true }),
  ).toHaveText("Copy (3)");
  await page.getByRole("button", { name: "Copy pages", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Paste pages", exact: true }),
  ).toHaveText("Paste (3)");
  await page.getByRole("button", { name: "Close Source.pdf" }).click();
  await expect(page.getByRole("tab")).toHaveCount(1);
  await cards.first().click();
  await page.getByRole("button", { name: "Paste pages", exact: true }).click();
  await page.getByLabel("Insert pages", { exact: true }).selectOption("before");
  await page.getByLabel("Pasted page scales").selectOption("all");
  await page.getByRole("button", { name: "Paste 3 pages" }).click();
  await expect(cards).toHaveCount(7);
  await expect(cards.first()).toHaveAttribute("aria-current", "page");
});

test("Edit menu copy and paste, thumbnail right-click selection and blank desk paste work across projects", async ({
  page,
}) => {
  const files = await Promise.all(
    ["Source", "Target"].map(async (name, i) => {
      const pdf = await PDFDocument.create();
      for (let n = 0; n < 3; n++) pdf.addPage([400 + i * 100 + n * 10, 300]);
      return {
        name: name + ".ops",
        mimeType: "application/zip",
        buffer: Buffer.from(
          await saveProject(emptyProject(name + ".pdf"), await pdf.save()),
        ),
      };
    }),
  );
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles(files);
  const cards = page.locator(".page-card");
  const edit = async (label: string) => {
    await page.getByRole("menuitem", { name: "Edit", exact: true }).click();
    await page
      .getByRole("menu", { name: "Edit" })
      .getByText(label, { exact: true })
      .click();
  };
  await cards.nth(1).click();
  await cards.nth(2).click({ modifiers: ["Shift"] });
  await edit("Copy");
  await expect(
    page.getByRole("button", { name: "Paste pages", exact: true }),
  ).toHaveText("Paste (2)");
  await page.getByRole("tab", { name: /Target/ }).click();
  await page.getByRole("button", { name: "Hand", exact: true }).click();
  await edit("Paste");
  await page.getByRole("button", { name: "Paste 2 pages" }).click();
  await expect(cards).toHaveCount(5);
  const surface = page.getByTestId("drawing-surface");
  await expect(surface).toHaveAttribute("viewBox", "0 0 410 300");
  await cards.nth(3).click({ button: "right" });
  const context = page.getByRole("menu", { name: "Page actions" });
  await context
    .getByRole("menuitem", { name: "Copy page", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Paste pages", exact: true }),
  ).toHaveText("Paste (1)");
  await cards.last().click({ button: "right" });
  await context.getByRole("menuitem", { name: "Paste pages…" }).click();
  await expect(page.getByLabel("Insert pages")).toHaveValue("after");
  await expect(page.getByLabel("Insert pages")).toContainText("After sheet 5");
  await page.getByRole("button", { name: "Paste 1 page" }).click();
  await expect(cards).toHaveCount(6);
  await expect(cards.last()).toHaveAttribute("aria-current", "page");
  await expect(surface).toHaveAttribute("viewBox", "0 0 510 300");
  await page.getByRole("button", { name: "New document tab" }).click();
  await page.keyboard.press("Control+v");
  await expect(cards).toHaveCount(1);
  await expect(surface).toHaveAttribute("viewBox", "0 0 510 300");
});

test("paper size is independent of two-click drawing calibration", async ({
  page,
}) => {
  await page.goto("/");
  await page.keyboard.press("Control+n");
  await page.getByLabel("Paper size", { exact: true }).selectOption("tabloid");
  await page.getByRole("button", { name: "Create document" }).click();
  const surface = page.getByTestId("drawing-surface");
  await expect(surface).toHaveAttribute("viewBox", "0 0 792 1224");
  await page.getByRole("button", { name: "Length", exact: true }).click();
  const prompt = page.getByRole("button", { name: "Set scale to measure" });
  const unscaled = (await surface.boundingBox())!;
  await page.mouse.move(unscaled.x + 120, unscaled.y + 120);
  await page.mouse.down();
  await page.mouse.move(unscaled.x + 180, unscaled.y + 120);
  await expect(prompt).toBeDisabled();
  expect(await surface.boundingBox()).toEqual(unscaled);
  await page.mouse.up();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await prompt.click();
  await page.getByRole("button", { name: "Calibrate from two points" }).click();
  const calibration = await surface.boundingBox();
  await surface.click({ position: { x: 120, y: 120 } });
  await expect(page.getByText("Click the other endpoint")).toBeVisible();
  expect(await surface.boundingBox()).toEqual(calibration);
  await surface.click({ position: { x: 300, y: 120 } });
  await page.getByLabel("Known distance", { exact: true }).fill("10′ 6″");
  await page.getByRole("button", { name: "Apply to this page" }).click();
  await page.getByRole("button", { name: "Length", exact: true }).click();
  const box = (await surface.boundingBox())!;
  await page.mouse.move(box.x + 120, box.y + 130);
  await page.mouse.down();
  await page.mouse.move(box.x + 300, box.y + 130, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator("tbody tr")).toContainText("10.5 ft");
  await expect(surface).toHaveAttribute("viewBox", "0 0 792 1224");
});
