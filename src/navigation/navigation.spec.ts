import { PDFArray, PDFDict, PDFName } from "pdf-lib";
import { test, expect, type Page } from "@playwright/test";
import { navigationFixture } from "./navigation-fixture";
import { loadProject } from "../project";
import fs from "node:fs/promises";
async function open(page: Page, rotation = 0, unit = 1) {
  const fixture = await navigationFixture(rotation, unit);
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "Navigation.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(fixture.bytes),
  });
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  return fixture;
}
async function state(page: Page) {
  return page.locator(".viewport").evaluate((host) => {
    const sheet = host.querySelector<HTMLElement>(".sheet")!;
    return {
      left: host.scrollLeft,
      top: host.scrollTop,
      width: host.clientWidth,
      height: host.clientHeight,
      paperWidth: sheet.clientWidth,
      paperHeight: sheet.clientHeight,
      x: sheet.offsetLeft - host.scrollLeft,
      y: sheet.offsetTop - host.scrollTop,
    };
  });
}
async function bookmark(page: Page, name: string) {
  await page.getByRole("button", { name: "Bookmarks", exact: true }).click();
  await page
    .getByRole("button", { name: `Bookmark: ${name}`, exact: true })
    .click();
  // The previous drawing stays visible while content bounds are computed.
  await expect(page.locator(".statusbar")).not.toContainText(
    "Opening PDF destination…",
  );
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
}
const zoom = (page: Page) => page.locator(".view-controls").getByText(/^\d+%$/);
test("local links and precise bookmarks restore view history without changing source or project", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const original = await open(page);
  await expect(
    page.getByRole("link", { name: "PDF link: Detail callout" }),
  ).toBeVisible();
  const start = await state(page);
  await page.getByRole("link", { name: "PDF link: Detail callout" }).click();
  await expect(page.getByTestId("drawing-surface")).toHaveAttribute(
    "data-source-page",
    "2",
  );
  await expect(zoom(page)).toHaveText("200%");
  await expect
    .poll(async () => {
      const s = await state(page);
      return Math.abs(s.x + 400) + Math.abs(s.y + 160);
    })
    .toBeLessThan(3);
  await page.locator(".viewport").evaluate((e) => e.scrollBy(75, 90));
  const changed = await state(page);
  await page
    .getByRole("button", { name: "Previous view", exact: true })
    .click();
  await expect(page.getByTestId("drawing-surface")).toHaveAttribute(
    "data-source-page",
    "1",
  );
  await expect(zoom(page)).toHaveText("90%");
  expect((await state(page)).left).toBe(start.left);
  expect((await state(page)).top).toBe(start.top);
  await page.getByRole("button", { name: "Next view", exact: true }).click();
  await expect(zoom(page)).toHaveText("200%");
  await expect
    .poll(
      async () =>
        Math.abs((await state(page)).left - changed.left) +
        Math.abs((await state(page)).top - changed.top),
    )
    .toBeLessThan(3);
  await bookmark(page, "Keep position");
  await expect(zoom(page)).toHaveText("200%");
  expect((await state(page)).left).toBe(changed.left);
  await bookmark(page, "Detail rectangle");
  const fitted = await state(page);
  expect((600 * fitted.paperWidth) / 1600).toBeLessThanOrEqual(fitted.width);
  expect((500 * fitted.paperHeight) / 1200).toBeLessThanOrEqual(fitted.height);
  await page.setViewportSize({ width: 980, height: 700 });
  await page.screenshot({ path: info.outputPath("navigation.png") });
  await bookmark(page, "Index");
  const confirmation = page.waitForEvent("dialog");
  page.once("dialog", (d) => void d.dismiss());
  await page
    .getByRole("link", { name: "PDF link: External reference" })
    .click();
  expect((await confirmation).message()).toContain("https://example.com/");
  expect(page.url()).toMatch(/127\.0\.0\.1/);
  const saving = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  const saved = info.outputPath("navigation.ops");
  await (await saving).saveAs(saved);
  const archive = await loadProject(
    Uint8Array.from(await fs.readFile(saved)).buffer,
  );
  expect(Buffer.from(archive.pdf)).toEqual(Buffer.from(original.bytes));
  expect(archive.project.markups).toEqual([]);
  expect(archive.project.scales).toEqual({});
  expect(errors).toEqual([]);
});
test("destination placement follows crop, every native rotation and UserUnit; FitB uses content rather than paper", async ({
  page,
}) => {
  for (const rotation of [0, 90, 180, 270]) {
    await open(page, rotation, 1.5);
    await bookmark(page, "Position and zoom");
    await expect(zoom(page)).toHaveText("200%");
    const s = await state(page);
    const point =
      rotation === 0
        ? [600, 240]
        : rotation === 90
          ? [1560, 600]
          : rotation === 180
            ? [1800, 1560]
            : [240, 1800];
    // Clamp only where the real scrollable paper cannot place the target at top-left.
    const expectedX = Math.max(-(s.paperWidth + 32 - s.width), -point[0]);
    const expectedY = Math.max(-(s.paperHeight + 32 - s.height), -point[1]);
    expect(Math.abs(s.x - expectedX)).toBeLessThan(2);
    expect(Math.abs(s.y - expectedY)).toBeLessThan(2);
    await bookmark(page, "Paper fit");
    await expect
      .poll(async () => {
        const s = await state(page);
        return Math.min(
          Math.abs(s.width - 64 - s.paperWidth),
          Math.abs(s.height - 64 - s.paperHeight),
        );
      })
      .toBeLessThan(2);
    const paperFit = (await state(page)).paperWidth;
    await bookmark(page, "Content fit");
    await expect
      .poll(async () => (await state(page)).paperWidth)
      .toBeGreaterThan(paperFit * 1.5);
    await bookmark(page, "Width fit");
    await expect
      .poll(async () => {
        const s = await state(page);
        return Math.abs(s.paperWidth - (s.width - 64));
      })
      .toBeLessThan(2);
    await bookmark(page, "Height fit");
    await expect
      .poll(async () => {
        const s = await state(page);
        return Math.abs(s.paperHeight - (s.height - 64));
      })
      .toBeLessThan(2);
    await bookmark(page, "Content width");
    await expect
      .poll(async () => {
        const s = await state(page);
        return s.paperWidth / (s.width - 64);
      })
      .toBeGreaterThan(1.5);
    await bookmark(page, "Content height");
    await expect
      .poll(async () => {
        const s = await state(page);
        return s.paperHeight / (s.height - 64);
      })
      .toBeGreaterThan(1.5);
    await bookmark(page, "Outside crop");
    await expect(
      page.getByText(/target lies outside the visible page crop/),
    ).toBeVisible();
    await bookmark(page, "Malformed view");
    await expect(
      page.getByText(/only its sheet can be opened/).last(),
    ).toBeVisible();
  }
});

test("link hit regions, keyboard history, rapid destinations and document tabs keep navigation independent", async ({
  page,
}) => {
  const fixture = await open(page);
  await page.getByLabel("Follow PDF links").uncheck();
  await expect(
    page.getByRole("link", { name: "PDF link: Detail callout" }),
  ).toHaveCount(0);
  await page.getByLabel("Follow PDF links").check();
  await page.getByRole("link", { name: "PDF link: Detail callout" }).focus();
  await page.keyboard.press("Enter");
  await expect(zoom(page)).toHaveText("200%");
  await expect(
    page.getByRole("button", { name: "Previous view", exact: true }),
  ).toBeEnabled();
  await page.keyboard.press("Alt+ArrowLeft");
  await expect(page.getByTestId("drawing-surface")).toHaveAttribute(
    "data-source-page",
    "1",
  );
  await expect(
    page.getByRole("button", { name: "Next view", exact: true }),
  ).toBeEnabled();
  await page.keyboard.press("Alt+ArrowRight");
  await expect(page.getByTestId("drawing-surface")).toHaveAttribute(
    "data-source-page",
    "2",
  );
  await page.getByRole("button", { name: "Bookmarks", exact: true }).click();
  await page.evaluate(() => {
    const buttons = Array.from(
      document.querySelectorAll<HTMLButtonElement>("button"),
    );
    buttons
      .find((b) => b.getAttribute("aria-label") === "Bookmark: Content fit")!
      .click();
    buttons
      .find((b) => b.getAttribute("aria-label") === "Bookmark: Index")!
      .click();
  });
  await expect(page.getByTestId("drawing-surface")).toHaveAttribute(
    "data-source-page",
    "1",
  );
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "Other.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(fixture.bytes),
  });
  await expect(
    page.getByRole("button", { name: "Previous view", exact: true }),
  ).toBeDisabled();
  await page.getByRole("tab", { name: "Navigation.pdf", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Previous view", exact: true }),
  ).toBeEnabled();
  await page
    .getByRole("button", { name: "Previous view", exact: true })
    .click();
  await expect(page.getByTestId("drawing-surface")).toHaveAttribute(
    "data-source-page",
    "2",
  );
});
test("canceled real content-bound recording can be retried without stale partial bounds", async ({
  page,
}) => {
  const fixture = await navigationFixture();
  await page.goto("/");
  const result = await page.evaluate(async (bytes) => {
    const { openPDF } = await import("/src/pdf.tsx" as string);
    const { contentBounds } = await import(
      "/src/navigation/content-bounds.ts" as string
    );
    const doc = await openPDF(Uint8Array.from(bytes));
    try {
      const sheet = await doc.getPage(2),
        original = sheet.render.bind(sheet),
        controller = new AbortController();
      let started = false,
        canceled = false;
      sheet.render = (options: unknown) => {
        started = true;
        const render = original(options);
        queueMicrotask(() => controller.abort());
        return render;
      };
      try {
        await contentBounds(sheet, controller.signal);
      } catch {
        canceled = controller.signal.aborted;
      }
      sheet.render = original;
      const bounds = await contentBounds(sheet, new AbortController().signal);
      return { started, canceled, bounds };
    } finally {
      await doc.loadingTask.destroy();
    }
  }, Array.from(fixture.bytes));
  expect(result.started).toBe(true);
  expect(result.canceled).toBe(true);
  expect(result.bounds).not.toBeNull();
  for (const [i, value] of [298, 298, 602, 552].entries())
    expect(Math.abs(result.bounds[i] - value)).toBeLessThan(5);
});

test("quadrilateral links activate only their hotspot and crop-hidden links cannot receive focus", async ({
  page,
}) => {
  const { pdf, index } = await navigationFixture();
  index.node
    .lookup(PDFName.of("Annots"), PDFArray)
    .lookup(0, PDFDict)
    .set(
      PDFName.of("QuadPoints"),
      pdf.context.obj([40, 350, 120, 350, 120, 390, 40, 390]),
    );
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "Quads.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await pdf.save()),
  });
  const surface = page.getByTestId("drawing-surface");
  await expect(surface).toBeVisible();
  await surface.click({ position: { x: 190 * 0.9, y: 130 * 0.9 } });
  await expect(surface).toHaveAttribute("data-source-page", "1");
  await surface.click({ position: { x: 60 * 0.9, y: 130 * 0.9 } });
  await expect(surface).toHaveAttribute("data-source-page", "2");
  await expect(
    page.getByRole("link", { name: "PDF link: Detail callout" }),
  ).toHaveCount(0);
  index.setCropBox(0, 0, 700, 200);
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "Cropped links.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await pdf.save()),
  });
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  await expect(page.getByRole("link")).toHaveCount(0);
});
