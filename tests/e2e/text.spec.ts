import { test, expect, type Page } from "@playwright/test";
import { PDFDocument, PDFName, PDFNumber, degrees } from "pdf-lib";
import { PNG } from "pngjs";
import fs from "node:fs/promises";
import { restrictedTextPDF } from "../fixtures/restricted-text";
import { loadProject } from "../../src/project";

async function open(page: Page, buffer: Uint8Array) {
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "text.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(buffer),
  });
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  await page
    .getByRole("button", { name: "Select PDF text", exact: true })
    .click();
}
async function clipboard(page: Page) {
  // Browser assertions use an in-memory writer. Native smoke exercises the OS clipboard.
  await page.evaluate(() => {
    let copied = "";
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          copied = text;
        },
        readText: async () => copied,
      },
    });
  });
}
const copied = (page: Page) =>
  page.evaluate(() => navigator.clipboard.readText());
const modifier = process.platform === "darwin" ? "Meta" : "Control";

test("PDF text pointer selection, copy and select-all stay separate from markup edits and input editing", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const pdf = await PDFDocument.create();
  const p = pdf.addPage([600, 400]);
  p.drawText("Alpha north plan", { x: 60, y: 300, size: 20 });
  p.drawText("Second line: café", { x: 60, y: 260, size: 20 });
  pdf.addPage([600, 400]).drawText("Other sheet", { x: 60, y: 300, size: 20 });
  await page.goto("/");
  await clipboard(page);
  await open(page, await pdf.save());
  const layer = page.getByTestId("pdf-text-layer");
  const alpha = layer.locator("span").filter({ hasText: "Alpha north plan" });
  await expect(alpha).toBeVisible();
  // Real pointer selection must hit transparent text, not the markup SVG.
  await alpha.dblclick({ position: { x: 15, y: 12 } });
  await expect(
    page.getByRole("button", { name: "Copy selected text", exact: true }),
  ).toBeEnabled();
  // Windows includes the following space when double-clicking a word. Preserve
  // the actual native selection, including whitespace, rather than trimming it.
  const selectedWord = await page.evaluate(() =>
    window.getSelection()?.toString(),
  );
  expect(selectedWord).toMatch(/^Alpha ?$/);
  await page
    .getByRole("button", { name: "Copy selected text", exact: true })
    .click();
  await expect.poll(() => copied(page)).toBe(selectedWord);
  await page
    .getByRole("button", { name: "Select page text", exact: true })
    .click();
  await page.keyboard.press(`${modifier}+c`);
  await expect
    .poll(() => copied(page))
    .toMatch(/Alpha north plan\s+Second line: café/);
  await page.keyboard.press(`${modifier}+x`);
  await page.keyboard.press(`${modifier}+v`);
  await page.keyboard.press(`${modifier}+d`);
  await page.keyboard.press("Delete");
  await expect(page.locator(".register tbody tr")).toHaveCount(0);
  await expect(layer.locator("span").first()).toContainText("Alpha north plan");
  // Text fields preserve browser editing shortcuts while text mode is active.
  const search = page.getByRole("textbox", {
    name: "Search PDF text",
    exact: true,
  });
  await search.fill("local query");
  await search.press(`${modifier}+a`);
  await search.press("Backspace");
  await expect(search).toHaveValue("");
  await page
    .getByRole("button", { name: "Select page text", exact: true })
    .click();
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await expect(
    page.getByText("0 characters selected", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Copy selected text", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Select page text", exact: true }),
  ).toBeEnabled();
  await page
    .getByRole("button", { name: "Select page text", exact: true })
    .click();
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await expect(layer).toContainText("Other sheet");
  await expect(layer).not.toContainText("Alpha");
  await expect(
    page.getByRole("button", { name: "Copy selected text", exact: true }),
  ).toBeDisabled();
  await layer.focus();
  await page.keyboard.press(`${modifier}+a`);
  await page.keyboard.press(`${modifier}+c`);
  await expect.poll(() => copied(page)).toBe("Other sheet");
  await page.keyboard.press("Escape");
  await expect(layer).toHaveCount(0);
  await expect(
    page.getByLabel("Markup selection", { exact: true }),
  ).toBeVisible();
  // Selection never writes document data or loses the original PDF bytes.
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  const target = info.outputPath("text.ops");
  await (await download).saveAs(target);
  const bytes = await fs.readFile(target);
  const saved = await loadProject(
    bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    ) as ArrayBuffer,
  );
  expect(saved.project.markups).toEqual([]);
  expect(saved.pdf).toEqual(await pdf.save());
  expect(errors).toEqual([]);
});

test("text selection overlays match rendered glyphs with crop offsets, UserUnit, all rotations and zoom", async ({
  page,
}, info) => {
  const pdf = await PDFDocument.create();
  for (const rotation of [0, 90, 180, 270]) {
    const p = pdf.addPage([400, 300]);
    p.setCropBox(20, 30, 240, 180);
    p.setRotation(degrees(rotation));
    p.node.set(PDFName.of("UserUnit"), PDFNumber.of(2));
    p.drawText("ALIGN", { x: 60, y: 140, size: 16 });
  }
  await page.goto("/");
  await clipboard(page);
  await open(page, await pdf.save());
  for (let i = 0; i < 4; i++) {
    const span = page
      .getByTestId("pdf-text-layer")
      .locator("span")
      .filter({ hasText: "ALIGN" });
    await expect(span).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Select page text", exact: true }),
    ).toBeEnabled();
    const sheet = page.getByTestId("sheet");
    const box = (await sheet.boundingBox())!,
      text = (await span.boundingBox())!;
    const png = PNG.sync.read(await sheet.screenshot());
    let left = png.width,
      top = png.height,
      right = -1,
      bottom = -1;
    // Scan only paper: the clip rounds outward from a fractional sheet
    // position, and a sheet taller than the viewport is captured with the dark
    // workspace chrome that covers its scrolled-out part.
    const view = (await sheet.locator("..").boundingBox())!;
    const fromX = Math.max(1, Math.ceil(view.x - box.x)),
      fromY = Math.max(1, Math.ceil(view.y - box.y)),
      toX = Math.min(png.width - 1, Math.floor(view.x + view.width - box.x)),
      toY = Math.min(png.height - 1, Math.floor(view.y + view.height - box.y));
    for (let y = fromY; y < toY; y++)
      for (let x = fromX; x < toX; x++) {
        const n = (y * png.width + x) * 4;
        if (
          png.data[n] < 100 &&
          png.data[n + 1] < 100 &&
          png.data[n + 2] < 100
        ) {
          left = Math.min(left, x);
          top = Math.min(top, y);
          right = Math.max(right, x);
          bottom = Math.max(bottom, y);
        }
      }
    expect(right).toBeGreaterThan(left);
    // Text hit region contains the actual rasterized glyphs with <=2 CSS px rounding.
    expect(text.x - box.x).toBeLessThanOrEqual(left + 2);
    expect(text.y - box.y).toBeLessThanOrEqual(top + 2);
    expect(text.x + text.width - box.x).toBeGreaterThanOrEqual(right - 2);
    expect(text.y + text.height - box.y).toBeGreaterThanOrEqual(bottom - 2);
    expect(Math.max(text.width, text.height)).toBeLessThan(
      Math.max(right - left, bottom - top) * 1.2,
    );
    await span.dblclick();
    await page
      .getByRole("button", { name: "Copy selected text", exact: true })
      .click();
    await expect.poll(() => copied(page)).toBe("ALIGN");
    await page
      .getByRole("button", { name: "Clear text selection", exact: true })
      .click();
    if (i < 3) {
      await page
        .getByRole("button", { name: "Next page", exact: true })
        .click();
      await page.getByRole("button", { name: "Zoom in", exact: true }).click();
    }
  }
  await page.screenshot({ path: info.outputPath("text-rotation.png") });
});

test("blank and copy-restricted PDFs report text availability without preventing viewing", async ({
  page,
}) => {
  await page.goto("/");
  const blank = await PDFDocument.create();
  blank.addPage([400, 300]);
  await open(page, await blank.save());
  await expect(page.getByText(/No selectable embedded text/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Select page text", exact: true }),
  ).toBeDisabled();
  await open(page, restrictedTextPDF);
  await expect(
    page.getByText("This PDF restricts text copying and annotations.", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  await expect(page.getByTestId("pdf-text-layer").locator("span")).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("button", { name: "Select page text", exact: true }),
  ).toBeDisabled();
});

test("cropped text can be restored and selection is discarded through rapid zoom, rotation and mode changes", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const pdf = await PDFDocument.create();
  const p = pdf.addPage([400, 300]);
  p.setCropBox(20, 30, 240, 180);
  p.drawText("CROP-EDGE", { x: 230, y: 140, size: 16 });
  await page.goto("/");
  await clipboard(page);
  await open(page, await pdf.save());
  const layer = page.getByTestId("pdf-text-layer");
  await page
    .getByRole("button", { name: "Select page text", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Copy selected text", exact: true })
    .click();
  await expect.poll(() => copied(page)).toBe("CRO");
  // PDF.js extracts glyphs intersecting this crop, while original content remains.
  await expect(page.getByText(/cropping does not remove text/)).toBeVisible();
  for (let i = 0; i < 5; i++) {
    await page.getByRole("button", { name: "Zoom in", exact: true }).click();
    await page
      .getByRole("button", { name: "Rotate page", exact: true })
      .click();
  }
  await expect(layer).toHaveCount(1);
  await expect(layer.locator("span")).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: "Select page text", exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByText("0 characters selected", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await expect(layer).toHaveCount(0);
  await page
    .getByRole("button", { name: "Select PDF text", exact: true })
    .click();
  await expect(layer.locator("span")).toHaveCount(1);
  await page
    .getByRole("button", { name: "Select page text", exact: true })
    .click();
  await page.screenshot({ path: info.outputPath("selected-cropped-text.png") });
  // Mixed UI/PDF ranges aren't owned by the page and must not be copied.
  await page.evaluate(() => {
    const root = document.querySelector('[data-testid="pdf-text-layer"]')!;
    const range = document.createRange();
    range.setStart(document.querySelector("h1") ?? document.body, 0);
    range.setEnd(root, root.childNodes.length);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
  });
  await expect(
    page.getByRole("button", { name: "Copy selected text", exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "Crop current sheet", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Use full sheet", exact: true })
    .click();
  await page.getByRole("button", { name: "Apply crop", exact: true }).click();
  await expect(layer).toContainText("CROP-EDGE");
  await page
    .getByRole("button", { name: "Select page text", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Copy selected text", exact: true })
    .click();
  await expect.poll(() => copied(page)).toBe("CROP-EDGE");
  expect(errors).toEqual([]);
});
