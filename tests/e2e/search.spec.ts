import { test, expect } from "@playwright/test";
import {
  PDFDocument,
  StandardFonts,
  degrees,
  PDFName,
  PDFNumber,
  PDFDict,
} from "pdf-lib";
import { PNG } from "pngjs";
import fs from "node:fs/promises";
import { loadProject } from "../../src/project";

test("search navigates individual cross-fragment matches and highlights rotated text without changing project data", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const pdf = await PDFDocument.create(),
    font = await pdf.embedFont(StandardFonts.Helvetica),
    bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  for (let i = 0; i < 4; i++) {
    const p = pdf.addPage([500, 400]);
    p.setCropBox(20, 30, 440, 330);
    p.setRotation(degrees(i * 90));
    p.node.set(PDFName.of("UserUnit"), PDFNumber.of(1.5));
    p.drawText("Draw", { x: 80, y: 240, size: 20, font });
    p.drawText("ing notes", {
      x: 80 + font.widthOfTextAtSize("Draw", 20),
      y: 240,
      size: 20,
      font: bold,
    });
    p.drawText("Drawing notes", {
      x: 100,
      y: 130,
      size: 20,
      font,
      rotate: degrees(17),
    });
  }
  const bytes = await pdf.save();
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "search.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(bytes),
  });
  const panel = page.getByLabel("PDF search", { exact: true });
  await page.getByLabel("Search PDF text").fill("drawing notes");
  await page
    .getByRole("button", { name: "Search document", exact: true })
    .click();
  await expect(panel.getByRole("status")).toHaveText("8 matches · 1 of 8");
  for (let i = 0; i < 8; i++) {
    await expect(
      page.getByText(`Page ${Math.floor(i / 2) + 1} / 4`, { exact: true }),
    ).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(() =>
          [...(CSS.highlights.get("openplan-search-active") ?? [])]
            .map((r) => r.toString())
            .join(""),
        ),
      )
      .toBe("Drawing notes");
    const image = PNG.sync.read(await page.getByTestId("sheet").screenshot());
    let orange = 0;
    for (let p = 0; p < image.data.length; p += 4)
      if (
        image.data[p] > 220 &&
        image.data[p + 1] > 120 &&
        image.data[p + 1] < 210 &&
        image.data[p + 2] < 180
      )
        orange++;
    expect(orange).toBeGreaterThan(100);
    await page.getByRole("button", { name: "Next match", exact: true }).click();
  }
  await expect(panel.getByRole("status")).toHaveText("8 matches · 1 of 8");
  await page
    .getByRole("button", { name: "Previous match", exact: true })
    .click();
  await expect(panel.getByRole("status")).toHaveText("8 matches · 8 of 8");
  await page.getByLabel("Search PDF text").press("Shift+Enter");
  await expect(panel.getByRole("status")).toHaveText("8 matches · 7 of 8");
  await page
    .getByRole("button", { name: "Select PDF text", exact: true })
    .click();
  await expect
    .poll(() =>
      page.evaluate(
        () => CSS.highlights.get("openplan-search-active")?.size ?? 0,
      ),
    )
    .toBeGreaterThan(0);
  await expect(
    page.getByText("0 characters selected", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Select page text", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Highlight text", exact: true }),
  ).toBeEnabled();
  await page
    .getByRole("button", { name: "Clear text selection", exact: true })
    .click();
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await page.getByRole("button", { name: "Count", exact: true }).click();
  await page
    .getByTestId("drawing-surface")
    .click({ position: { x: 40, y: 50 } });
  await expect(page.locator(".register tbody tr")).toHaveCount(1);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.locator(".register tbody tr")).toHaveCount(0);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  const path = info.outputPath("search.ops");
  await (await download).saveAs(path);
  const b = await fs.readFile(path),
    saved = await loadProject(
      b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer,
    );
  expect(saved.pdf).toEqual(bytes);
  expect(saved.project.markups).toEqual([]);
  await page.getByLabel("PDF export mode").selectOption("flattened");
  const exportEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export PDF", exact: true }).click();
  const exportedPath = info.outputPath("searched.pdf");
  await (await exportEvent).saveAs(exportedPath);
  const exported = await PDFDocument.load(await fs.readFile(exportedPath));
  for (const sheet of exported.getPages()) {
    expect(sheet.node.Annots()?.size() ?? 0).toBe(0);
    expect(
      sheet.node
        .Resources()
        ?.lookupMaybe(PDFName.of("XObject"), PDFDict)
        ?.keys().length ?? 0,
    ).toBe(0);
  }
  await page.screenshot({ path: info.outputPath("search-workspace.png") });
  await page.getByRole("button", { name: "Clear search", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => CSS.highlights.has("openplan-search")))
    .toBe(false);
  await expect(page.getByTestId("pdf-text-layer")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("search options, restricted previews and document replacement discard stale matches", async ({
  page,
}) => {
  const pdf = await PDFDocument.create();
  pdf
    .addPage([500, 400])
    .drawText("PLAN plan planning PLAN", { x: 40, y: 250, size: 18 });
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "options.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await pdf.save()),
  });
  const status = page
    .getByLabel("PDF search", { exact: true })
    .getByRole("status");
  await page.getByRole("button", { name: "Tools", exact: true }).click();
  await page.keyboard.press(
    process.platform === "darwin" ? "Meta+f" : "Control+f",
  );
  await expect(page.getByLabel("Search PDF text")).toBeFocused();
  await page.getByLabel("Search PDF text").fill("PLAN");
  await page
    .getByRole("button", { name: "Search document", exact: true })
    .click();
  await expect(status).toHaveText("4 matches · 1 of 4");
  await page.getByLabel("Whole words", { exact: true }).check();
  await expect
    .poll(() => page.evaluate(() => CSS.highlights.has("openplan-search")))
    .toBe(false);
  await page.getByLabel("Search PDF text").press("Enter");
  await expect(status).toHaveText("3 matches · 1 of 3");
  await page.getByLabel("Match case", { exact: true }).check();
  await page
    .getByRole("button", { name: "Search document", exact: true })
    .click();
  await expect(status).toHaveText("2 matches · 1 of 2");
  const { annotationOnlyPDF } = await import("../fixtures/text-permissions");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "restricted.pdf",
    mimeType: "application/pdf",
    buffer: annotationOnlyPDF,
  });
  await expect(status).toHaveText("");
  await expect
    .poll(() => page.evaluate(() => CSS.highlights.has("openplan-search")))
    .toBe(false);
  await page.getByLabel("Search PDF text").fill("Restricted");
  await page
    .getByRole("button", { name: "Search document", exact: true })
    .click();
  await expect(status).toHaveText("1 match · 1 of 1");
  await expect(page.locator(".search-result")).toContainText(
    "Text preview restricted by this PDF",
  );
  await expect
    .poll(() =>
      page.evaluate(
        () => CSS.highlights.get("openplan-search-active")?.size ?? 0,
      ),
    )
    .toBeGreaterThan(0);
  await page
    .getByRole("button", { name: "Select PDF text", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Select page text", exact: true })
    .click();
  await page.evaluate(() => {
    window.desktop = {
      openExternal: async () => false,
      openFiles: async () => [],
      onDocumentCommand: () => () => {},
      onEditCommand: () => () => {},
      editText: async () => {},
      writeTextClipboard: async () => {},
      writeMarkupClipboard: async () => {},
      readMarkupClipboard: async () => "",
      saveFile: () =>
        new Promise<boolean>((resolve) =>
          Reflect.set(window, "finishSearchTestSave", () => resolve(true)),
        ),
    };
  });
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await page.waitForFunction(
    () => typeof Reflect.get(window, "finishSearchTestSave") === "function",
  );
  const denied = await page.evaluate(() => {
    const root = document.querySelector(
      '[data-testid="pdf-text-layer"]',
    ) as HTMLElement;
    root.focus();
    const range = document.createRange();
    range.selectNodeContents(root);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    const event = new ClipboardEvent("copy", {
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(event);
    const input = document.getElementById(
      "pdf-search-query",
    ) as HTMLInputElement;
    input.focus();
    input.select();
    const inputCopy = new ClipboardEvent("copy", {
      bubbles: true,
      cancelable: true,
    });
    input.dispatchEvent(inputCopy);
    return { pdf: event.defaultPrevented, input: inputCopy.defaultPrevented };
  });
  await page.evaluate(() => Reflect.get(window, "finishSearchTestSave")());
  await expect(page.locator(".busy-shield")).toBeHidden();
  expect(denied).toEqual({ pdf: true, input: false });
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await page.getByLabel("Search PDF text").fill("no matching phrase");
  await page.getByLabel("Search PDF text").press("Enter");
  await expect(status).toHaveText("0 matches");
  await expect(page.getByTestId("pdf-text-layer")).toHaveCount(0);
});

test("search follows included sheet order and refreshes cropped extraction and highlights after crop and view changes", async ({
  page,
}) => {
  const { saveProject } = await import("../../src/project"),
    { emptyProject } = await import("../../src/model");
  const pdf = await PDFDocument.create();
  for (let i = 0; i < 3; i++) {
    const p = pdf.addPage([500, 400]);
    for (let n = 0; n <= i; n++)
      p.drawText("TARGET", {
        x: i === 2 ? 150 : 40,
        y: 100 + n * 70,
        size: 22,
      });
  }
  const project = {
    ...emptyProject("ordered.pdf"),
    pageOrder: [2, 0],
    crops: { "2": { x: 200, y: 0, width: 300, height: 400 } },
  };
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "ordered.ops",
    mimeType: "application/zip",
    buffer: Buffer.from(await saveProject(project, await pdf.save())),
  });
  const status = page
    .getByLabel("PDF search", { exact: true })
    .getByRole("status");
  await page.getByLabel("Search PDF text").fill("TAR");
  await page
    .getByRole("button", { name: "Search document", exact: true })
    .click();
  // PDF.js omits the fully clipped TAR prefix, while intersecting GET glyphs remain.
  await expect(status).toHaveText("1 match · 1 of 1");
  await expect(page.getByTestId("drawing-surface")).toHaveAttribute(
    "data-source-page",
    "1",
  );
  await page.getByLabel("Search PDF text").fill("GET");
  await page
    .getByRole("button", { name: "Search document", exact: true })
    .click();
  await expect(status).toHaveText("4 matches · 1 of 4");
  await expect(page.getByTestId("drawing-surface")).toHaveAttribute(
    "data-source-page",
    "3",
  );
  await page
    .getByRole("button", { name: "Previous match", exact: true })
    .click();
  await expect(page.getByTestId("drawing-surface")).toHaveAttribute(
    "data-source-page",
    "1",
  );
  await page.getByRole("button", { name: "Next match", exact: true }).click();
  await page
    .getByRole("button", { name: "Crop current sheet", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Use full sheet", exact: true })
    .click();
  await page.getByRole("button", { name: "Apply crop", exact: true }).click();
  await expect(status).toHaveText("");
  await page.getByLabel("Search PDF text").fill("TAR");
  await page
    .getByRole("button", { name: "Search document", exact: true })
    .click();
  await expect(status).toHaveText("4 matches · 1 of 4");
  await expect(page.locator(".search-layout-status")).toHaveCount(0);
  for (const action of ["Zoom in", "Rotate page", "Zoom out"]) {
    await page.getByRole("button", { name: action, exact: true }).click();
    await expect
      .poll(() =>
        page.evaluate(() =>
          [...(CSS.highlights.get("openplan-search-active") ?? [])]
            .map((r) => r.toString())
            .join(""),
        ),
      )
      .toBe("TAR");
  }
  await page.getByRole("button", { name: "Bookmarks", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => CSS.highlights.has("openplan-search")))
    .toBe(false);
});

test("search pages long result lists without hiding controls or dropping navigable matches", async ({
  page,
}) => {
  const pdf = await PDFDocument.create(),
    sheet = pdf.addPage([1000, 1200]);
  for (let i = 0; i < 65; i++)
    sheet.drawText("ITEM", {
      x: 50 + (i % 5) * 170,
      y: 1100 - Math.floor(i / 5) * 70,
      size: 18,
    });
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "many-matches.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await pdf.save()),
  });
  await page.getByLabel("Search PDF text").fill("ITEM");
  await page
    .getByRole("button", { name: "Search document", exact: true })
    .click();
  const panel = page.getByLabel("PDF search", { exact: true });
  await expect(panel.getByRole("status")).toHaveText("65 matches · 1 of 65");
  await expect(page.locator(".search-result")).toHaveCount(50);
  await page
    .getByRole("button", { name: "Show more matches", exact: true })
    .click();
  await expect(page.locator(".search-result")).toHaveCount(65);
  await page
    .getByRole("button", { name: "Previous match", exact: true })
    .click();
  await expect(panel.getByRole("status")).toHaveText("65 matches · 65 of 65");
  await expect(
    page.locator('.search-result[aria-current="true"]'),
  ).toContainText("Match 65");
  const parent = (await panel.boundingBox())!,
    input = (await page.getByLabel("Search PDF text").boundingBox())!;
  expect(input.y).toBeGreaterThanOrEqual(parent.y);
  expect(input.y + input.height).toBeLessThanOrEqual(parent.y + parent.height);
  await page.getByRole("button", { name: "Clear search", exact: true }).click();
  await page
    .getByRole("button", { name: "Search document", exact: true })
    .click();
  await expect(page.locator(".search-result")).toHaveCount(50);
  await page
    .getByRole("button", { name: "Previous match", exact: true })
    .click();
  await expect(page.locator(".search-result")).toHaveCount(65);
  await expect(panel.getByRole("status")).toHaveText("65 matches · 65 of 65");
});
