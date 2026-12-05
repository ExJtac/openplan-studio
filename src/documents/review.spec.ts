import { test, expect, type Page, type TestInfo } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import fs from "node:fs/promises";
import { cropFixture } from "../../tests/fixtures/crops";
import { emptyProject } from "../model";
import { loadProject, saveProject } from "../project";
import { reviewPadding } from "./review-navigation";

async function fixture() {
  const first = await cropFixture();
  first.project.name = "Architecture.pdf";
  first.project.pageOrder = [2, 0, 3];
  first.project.rotations[2] = 90;
  first.project.crops[2] = { x: 80, y: 100, width: 360, height: 240 };
  first.project.markups.push({
    ...first.project.markups[0],
    id: "hidden-review-mark",
    page: 2,
    text: "Hidden dimension",
    layer: "Hidden",
  });
  first.project.hiddenLayers = ["Hidden"];
  const pdf = await PDFDocument.create();
  pdf.addPage([1000, 800]).drawText("STRUCTURE FIRST", { x: 200, y: 600 });
  pdf.addPage([1200, 1000]).drawText("STRUCTURE SECOND", { x: 100, y: 800 });
  const second = {
    source: await pdf.save(),
    project: emptyProject("Structure.pdf"),
  };
  second.project.scales[0] = {
    metersPerPoint: 0.03,
    unit: "m",
    label: "Structure scale",
  };
  const inputs = await Promise.all(
    [first, second].map(async (item) => ({
      name: item.project.name + ".ops",
      mimeType: "application/zip",
      buffer: Buffer.from(await saveProject(item.project, item.source)),
    })),
  );
  return { first, second, inputs };
}
async function ready(page: Page) {
  await expect(page.getByTestId("review-surface-left")).toBeVisible();
  await expect(page.getByTestId("review-surface-right")).toBeVisible();
}
async function save(page: Page, info: TestInfo, name: string) {
  const event = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  const path = info.outputPath(name);
  await (await event).saveAs(path);
  return loadProject(Uint8Array.from(await fs.readFile(path)).buffer);
}
test("review loads an unopened tab, follows transformed paper and hidden layers, and returns to either editor without changing project data", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const data = await fixture();
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles(data.inputs);
  await expect(page.getByTestId("drawing-surface")).toHaveAttribute(
    "data-source-page",
    "3",
  );
  await page.getByLabel("Zoom in", { exact: true }).click();
  await page
    .getByRole("button", { name: "Review side by side", exact: true })
    .click();
  await ready(page);
  await expect(page.getByLabel("Left document")).toContainText(
    "Architecture.pdf",
  );
  await expect(page.getByLabel("Right document")).toContainText(
    "Structure.pdf",
  );
  await expect(page.getByTestId("review-paper-left")).toHaveAttribute(
    "data-paper-width",
    "360",
  );
  await expect(page.getByTestId("review-paper-left")).toHaveAttribute(
    "data-paper-height",
    "540",
  );
  await expect(
    page.getByTestId("review-surface-left").locator(":scope > g"),
  ).toHaveCount(1);
  await expect(page.getByTestId("review-surface-left")).toContainText("1 m");
  await page
    .getByRole("region", { name: "Left drawing", exact: true })
    .getByLabel("Editable markups")
    .uncheck();
  await expect(
    page.getByTestId("review-surface-left").locator(":scope > g"),
  ).toHaveCount(0);
  await page
    .getByRole("region", { name: "Left drawing", exact: true })
    .getByLabel("Editable markups")
    .check();
  await page.getByLabel("Rotate left review view", { exact: true }).click();
  await ready(page);
  await expect(page.getByTestId("review-paper-left")).toHaveAttribute(
    "data-paper-width",
    "540",
  );
  await expect(page.getByTestId("review-paper-left")).toHaveAttribute(
    "data-paper-height",
    "360",
  );
  await page.getByLabel("Left sheet", { exact: true }).selectOption("0");
  await ready(page);
  await page.keyboard.press("Control+z");
  await page.getByLabel("Close side-by-side review").click();
  await expect(page.getByTestId("drawing-surface")).toHaveAttribute(
    "data-source-page",
    "3",
  );
  await expect(page.locator(".view-controls")).toContainText("100%");
  const first = await save(page, info, "architecture.ops");
  expect(first.project).toEqual(data.first.project);
  expect(first.pdf).toEqual(data.first.source);
  await page
    .getByRole("button", { name: "Review side by side", exact: true })
    .click();
  await ready(page);
  await page.getByLabel("Right sheet", { exact: true }).selectOption("1");
  await page
    .getByRole("region", { name: "Right drawing", exact: true })
    .getByRole("button", { name: "Edit this sheet", exact: true })
    .click();
  await expect(
    page.getByRole("tab", { name: "Structure.pdf" }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("drawing-surface")).toHaveAttribute(
    "data-source-page",
    "2",
  );
  const second = await save(page, info, "structure.ops");
  expect(second.project).toEqual(data.second.project);
  expect(second.pdf).toEqual(data.second.source);
  expect(errors).toEqual([]);
});

test("linked views preserve physical zoom and paper centers, linked page steps retain offsets, and resize/layout/swap remain usable", async ({
  page,
}, info) => {
  const data = await fixture();
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles(data.inputs);
  await page
    .getByRole("button", { name: "Review side by side", exact: true })
    .click();
  await ready(page);
  await page.getByLabel("Left zoom percent").fill("300");
  await ready(page);
  await page.getByLabel("Link pan and zoom").check();
  await ready(page);
  await expect(page.getByLabel("Right zoom percent")).toHaveValue("300");
  const center = (side: string) =>
    page.getByLabel(`${side} drawing viewport`).evaluate((element) => {
      const paper = element.querySelector<HTMLElement>(".review-paper")!;
      return {
        x:
          (element.scrollLeft + element.clientWidth / 2 - paper.offsetLeft) /
          paper.offsetWidth,
        y:
          (element.scrollTop + element.clientHeight / 2 - paper.offsetTop) /
          paper.offsetHeight,
      };
    });
  await page
    .getByLabel("Left drawing viewport")
    .evaluate((element) =>
      element.scrollTo(element.scrollLeft + 80, element.scrollTop + 60),
    );
  await expect
    .poll(async () => {
      const a = await center("Left"),
        b = await center("Right");
      return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
    })
    .toBeLessThan(0.005);
  await page.getByLabel("Link pan and zoom").uncheck();
  const before = await center("Right");
  await page
    .getByLabel("Left drawing viewport")
    .evaluate((element) =>
      element.scrollTo(element.scrollLeft + 50, element.scrollTop + 40),
    );
  await expect.poll(() => center("Right")).toEqual(before);
  await page.getByLabel("Right sheet", { exact: true }).selectOption("1");
  await ready(page);
  await page.getByLabel("Link page steps").check();
  await page.getByLabel("Left next sheet").click();
  await expect(page.getByLabel("Right sheet", { exact: true })).toHaveValue(
    "1",
  );
  await expect(
    page.getByRole("status", { name: "Review navigation status" }),
  ).toContainText("no sheet at the paired position");
  await page.getByLabel("Left previous sheet").click();
  await expect(
    page.getByRole("status", { name: "Review navigation status" }),
  ).not.toContainText("no sheet");
  await page.getByLabel("Link page steps").uncheck();
  await page.getByLabel("Right sheet", { exact: true }).selectOption("0");
  await page.getByLabel("Link page steps").check();
  await page.getByLabel("Left next sheet").click();
  await expect(page.getByLabel("Right sheet", { exact: true })).toHaveValue(
    "1",
  );
  await page
    .getByRole("button", { name: "Swap drawings", exact: true })
    .click();
  await ready(page);
  await expect(page.getByLabel("Left sheet", { exact: true })).toHaveValue("1");
  await page.getByLabel("Review arrangement").selectOption("rows");
  await page.getByRole("button", { name: "Fit both", exact: true }).click();
  await ready(page);
  const divider = page.getByRole("separator", { name: "Resize drawing panes" });
  await divider.focus();
  await page.keyboard.press("ArrowDown");
  await expect(divider).toHaveAttribute("aria-valuenow", "55");
  await page.setViewportSize({ width: 980, height: 700 });
  await ready(page);
  await page.screenshot({ path: info.outputPath("stacked-review.png") });
  await page.getByLabel("Review arrangement").selectOption("columns");
  await divider.dblclick();
  await expect(divider).toHaveAttribute("aria-valuenow", "50");
  await page.getByRole("button", { name: "Fit both", exact: true }).click();
  await ready(page);
  await page.screenshot({ path: info.outputPath("side-by-side-review.png") });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("same-document pages, failed opening, rapid view changes and closing during a pending load preserve the editing session", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    const original = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = function () {
      if (this.name !== "slow.pdf") return original.call(this);
      return new Promise<ArrayBuffer>((resolve, reject) => {
        Reflect.set(window, "releaseReviewFile", () =>
          original.call(this).then(resolve, reject),
        );
      });
    };
  });
  await page.goto("/");
  await page
    .getByRole("button", { name: "Open sample drawing", exact: true })
    .click();
  await page.getByRole("button", { name: "Count", exact: true }).click();
  await page
    .getByTestId("drawing-surface")
    .click({ position: { x: 100, y: 100 } });
  await page
    .getByRole("button", { name: "Review side by side", exact: true })
    .click();
  await ready(page);
  await expect(page.getByLabel("Left sheet", { exact: true })).toHaveValue("0");
  await expect(page.getByLabel("Right sheet", { exact: true })).toHaveValue(
    "1",
  );
  const zoomInput = page.getByLabel("Left zoom percent");
  await zoomInput.fill("");
  await expect(zoomInput).toHaveValue("");
  await page.setViewportSize({ width: 980, height: 700 });
  await expect(zoomInput).toHaveValue("");
  await zoomInput.pressSequentially("150");
  await expect(zoomInput).toHaveValue("150");
  await zoomInput.fill("500");
  await expect(zoomInput).toHaveValue("500");
  await zoomInput.press("Enter");
  await expect(zoomInput).toHaveValue("400");
  await page.setViewportSize({ width: 1440, height: 1050 });
  for (const value of ["200", "50", "300", "100"])
    await page.getByLabel("Left zoom percent").fill(value);
  await expect(page.getByLabel("Left zoom percent")).toHaveValue("100");
  for (let step = 0; step < 3; step++)
    await page.getByLabel("Left zoom in", { exact: true }).click();
  await expect(page.getByLabel("Left zoom percent")).toHaveValue("130");
  await page.getByLabel("Link pan and zoom", { exact: true }).check();
  await expect(page.getByLabel("Right zoom percent")).toHaveValue("130");
  await page.getByLabel("Rotate right review view", { exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.locator("tbody tr")).toHaveCount(0);
  await page.getByLabel("Open PDF or project").setInputFiles([
    {
      name: "good.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from((await fixture()).second.source),
    },
    {
      name: "bad.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("not a PDF"),
    },
    {
      name: "slow.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from((await fixture()).second.source),
    },
  ]);
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  await page
    .getByRole("button", { name: "Review side by side", exact: true })
    .click();
  await ready(page);
  await page.getByLabel("Right document").selectOption({ label: "3. bad.pdf" });
  await expect(
    page
      .getByRole("region", { name: "Right drawing", exact: true })
      .getByRole("alert"),
  ).toBeVisible();
  await page
    .getByLabel("Right document")
    .selectOption({ label: "2. good.pdf" });
  await ready(page);
  await page
    .getByLabel("Right document")
    .selectOption({ label: "4. slow.pdf" });
  await page.waitForFunction(
    () => typeof Reflect.get(window, "releaseReviewFile") === "function",
  );
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  expect(
    await page.evaluate(() =>
      window.dispatchEvent(new Event("beforeunload", { cancelable: true })),
    ),
  ).toBe(false);
  await page.evaluate(() => Reflect.get(window, "releaseReviewFile")());
  await page.getByRole("tab", { name: "slow.pdf" }).click();
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("fitted review surfaces stay ready through fractional splits, rotation, and reopen", async ({
  page,
}) => {
  const inputs = await Promise.all(
    (
      [
        ["Architecture.pdf", [612, 792]],
        ["Structure.pdf", [792, 612]],
      ] as const
    ).map(async ([name, size]) => {
      const pdf = await PDFDocument.create();
      pdf.addPage([...size]);
      pdf.addPage([...size]);
      return {
        name,
        mimeType: "application/pdf",
        buffer: Buffer.from(await pdf.save()),
      };
    }),
  );
  await page.goto("/");
  // Exercise native-sized scrollbars, including on overlay-scrollbar hosts.
  await page.addStyleTag({
    content:
      ".review-viewport::-webkit-scrollbar { width: 15px; height: 15px; }",
  });
  await page.getByLabel("Open PDF or project").setInputFiles(inputs);
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  const openReview = page.getByRole("button", {
    name: "Review side by side",
    exact: true,
  });
  const rightPaper = page.getByTestId("review-paper-right");
  const expectStableFit = async (fittedPanes = ["Left", "Right"]) => {
    await ready(page);
    const observation = await page.evaluate(async (fittedPanes) => {
      const review = document.querySelector(".side-review")!;
      const surfaces = [
        ...review.querySelectorAll("[data-testid^='review-surface-']"),
      ];
      let surfacesReplaced = false;
      const observer = new MutationObserver(() => {
        surfacesReplaced ||= surfaces.some(
          (surface) => !review.contains(surface),
        );
      });
      observer.observe(review, { childList: true, subtree: true });
      try {
        // A visibility assertion alone can sample one frame of a render loop.
        for (let frame = 0; frame < 12; frame++)
          await new Promise((resolve) => requestAnimationFrame(resolve));
        return {
          surfaces: surfaces.length,
          surfacesReplaced,
          fitted: fittedPanes.every((side) => {
            const viewport = review.querySelector(
              `.review-viewport[aria-label="${side} drawing viewport"]`,
            )!;
            return (
              viewport.scrollWidth <= viewport.clientWidth &&
              viewport.scrollHeight <= viewport.clientHeight
            );
          }),
        };
      } finally {
        observer.disconnect();
      }
    }, fittedPanes);
    expect(observation).toEqual({
      surfaces: 2,
      surfacesReplaced: false,
      fitted: true,
    });
  };

  await openReview.click();
  await expectStableFit();
  const originalZoom = Number(await rightPaper.getAttribute("data-zoom"));
  await page.setViewportSize({ width: 980, height: 672 });
  await expect
    .poll(async () => Number(await rightPaper.getAttribute("data-zoom")))
    .toBeLessThan(originalZoom);
  await expectStableFit();

  const divider = page.getByRole("separator", { name: "Resize drawing panes" });
  const expectStackedExtremes = async () => {
    await page.getByLabel("Review arrangement").selectOption("rows");
    for (const [key, percentage, fittedPane] of [
      ["Home", "25", "Right"],
      ["End", "75", "Left"],
    ]) {
      await divider.press(key);
      await expect(divider).toHaveAttribute("aria-valuenow", percentage);
      const viewport = page.getByLabel(`${fittedPane} drawing viewport`, {
        exact: true,
      });
      // At each extreme the larger test sheet fits vertically. Wait for its
      // new paper geometry before verifying that both rendered SVGs stay put.
      await expect
        .poll(() =>
          viewport.evaluate((element, padding) => {
            const paper = element.querySelector(".review-paper")!;
            return Math.abs(
              element.getBoundingClientRect().height -
                paper.getBoundingClientRect().height -
                2 * padding,
            );
          }, reviewPadding),
        )
        .toBeLessThanOrEqual(1 / 64);
      // A very small pane may legitimately scroll at the minimum zoom.
      await expectStableFit([fittedPane]);
    }
  };
  await expectStackedExtremes();
  await page.getByLabel("Rotate left review view").click();
  await page.getByLabel("Rotate right review view").click();
  await expect(page.getByTestId("review-paper-left")).toHaveAttribute(
    "data-paper-height",
    "612",
  );
  await expect(rightPaper).toHaveAttribute("data-paper-height", "792");
  await expectStackedExtremes();

  await page
    .getByRole("button", { name: "Close side-by-side review", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Side-by-side drawing review" }),
  ).toBeHidden();
  await openReview.click();
  await expectStableFit();
  await expectStackedExtremes();
});
