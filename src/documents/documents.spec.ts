import { test, expect, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { loadProject } from "../project";

async function files() {
  const pdf = await PDFDocument.create();
  pdf.addPage([1200, 1000]).drawText("FIRST SHEET", { x: 100, y: 100 });
  pdf.addPage([1200, 1000]).drawText("SECOND SHEET", { x: 100, y: 100 });
  const buffer = Buffer.from(await pdf.save());
  return ["Architecture.pdf", "Structure.pdf"].map((name) => ({
    name,
    mimeType: "application/pdf",
    buffer,
  }));
}
async function count(page: Page, x = 100) {
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  await page.getByRole("button", { name: "Count", exact: true }).click();
  await page.getByTestId("drawing-surface").click({ position: { x, y: 100 } });
}
async function choose(page: Page, name: string) {
  await page.getByRole("tab", { name }).click();
  await expect(page.locator(".busy-shield")).toHaveCount(0);
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
}
async function installBridge(page: Page) {
  await page.addInitScript(() => {
    const state = {
      calls: [] as { name: string; data: number[] }[],
      outcome: "save",
      release: null as (() => void) | null,
    };
    Object.assign(window, { documentTest: state });
    window.desktop = {
      openExternal: async () => false,
      openFiles: async () => [],
      onDocumentCommand: () => () => {},
      onEditCommand: () => () => {},
      editText: async () => {},
      writeTextClipboard: async () => {},
      writeMarkupClipboard: async () => {},
      readMarkupClipboard: async () => "",
      saveFile: async ({ name, data }) => {
        const outcome = state.outcome;
        state.calls.push({ name, data: Array.from(data) });
        if (outcome === "wait")
          await new Promise<void>((resolve) => {
            state.release = resolve;
          });
        if (outcome === "fail") throw new Error("Destination is unavailable");
        if (outcome === "cancel-second" && state.calls.length === 2)
          return false;
        return outcome !== "cancel";
      },
    };
  });
}
type TestWindow = Window & {
  documentTest: {
    calls: { name: string; data: number[] }[];
    outcome: string;
    release: (() => void) | null;
  };
};

test("multiple PDFs preserve independent edits, undo, page, zoom and scroll; inactive edits protect window close", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles(await files());
  await expect(page.getByRole("tab")).toHaveCount(2);
  await count(page);
  await page.getByLabel("Next page", { exact: true }).click();
  await page.getByLabel("Zoom in", { exact: true }).click();
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  await page
    .locator(".viewport")
    .evaluate((element) => element.scrollTo(130, 220));
  await expect
    .poll(() =>
      page
        .locator(".viewport")
        .evaluate((element) => [element.scrollLeft, element.scrollTop]),
    )
    .toEqual([130, 220]);
  await choose(page, "Structure.pdf");
  await expect(page.locator("tbody tr")).toHaveCount(0);
  expect(
    await page.evaluate(() =>
      window.dispatchEvent(new Event("beforeunload", { cancelable: true })),
    ),
  ).toBe(false);
  await count(page, 130);
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.keyboard.press("Control+z");
  await expect(page.locator("tbody tr")).toHaveCount(0);
  await page.keyboard.press("Control+Shift+z");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.keyboard.press("Control+Shift+Tab");
  await expect(
    page.getByRole("tab", { name: "Architecture.pdf" }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".view-controls")).toContainText("100%");
  await expect
    .poll(() =>
      page
        .locator(".viewport")
        .evaluate((element) => [element.scrollLeft, element.scrollTop]),
    )
    .toEqual([130, 220]);
  await expect(page.getByLabel("Next page", { exact: true })).toBeDisabled();
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.keyboard.press("Control+z");
  await expect(page.locator("tbody tr")).toHaveCount(0);
  await choose(page, "Structure.pdf");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page
    .getByRole("button", { name: "Close Structure.pdf", exact: true })
    .click();
  await page.getByRole("button", { name: "Keep open", exact: true }).click();
  await expect(page.getByRole("tab")).toHaveCount(2);
  await page.keyboard.press("Control+w");
  await page
    .getByRole("button", { name: "Discard and close", exact: true })
    .click();
  await expect(page.getByRole("tab")).toHaveCount(1);
  await expect(page.locator("tbody tr")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Close Architecture.pdf", exact: true })
    .click();
  await expect(page.getByRole("tab", { name: "Drawing desk" })).toBeVisible();
  expect(
    await page.evaluate(() =>
      window.dispatchEvent(new Event("beforeunload", { cancelable: true })),
    ),
  ).toBe(true);
  expect(errors).toEqual([]);
});

test("Save All stops on cancellation, keeps archives separate, and save-and-close survives cancellation, errors and pending writes", async ({
  page,
}) => {
  await installBridge(page);
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles(await files());
  await count(page);
  await choose(page, "Structure.pdf");
  await count(page);
  await count(page, 150);
  await page.evaluate(() => {
    (window as unknown as TestWindow).documentTest.outcome = "cancel-second";
  });
  await page.getByRole("button", { name: "Save all", exact: true }).click();
  await expect(
    page.getByRole("status", { name: "Workspace status" }),
  ).toContainText("Save All stopped at Structure.pdf");
  await expect(
    page
      .getByRole("tab", { name: "Architecture.pdf" })
      .getByLabel("Unsaved changes"),
  ).toHaveCount(0);
  await expect(
    page
      .getByRole("tab", { name: "Structure.pdf" })
      .getByLabel("Unsaved changes"),
  ).toHaveCount(1);
  const calls = await page.evaluate(
    () => (window as unknown as TestWindow).documentTest.calls,
  );
  expect(calls.map((call) => call.name)).toEqual([
    "Architecture.ops",
    "Structure.ops",
  ]);
  const loaded = await Promise.all(
    calls.map((call) => loadProject(Uint8Array.from(call.data).buffer)),
  );
  expect(loaded.map((value) => value.project.markups.length)).toEqual([1, 2]);
  expect(loaded.map((value) => value.project.name)).toEqual([
    "Architecture.pdf",
    "Structure.pdf",
  ]);
  await page
    .getByRole("button", { name: "Close Structure.pdf", exact: true })
    .click();
  for (const outcome of ["cancel", "fail"]) {
    await page.evaluate((outcome) => {
      (window as unknown as TestWindow).documentTest.outcome = outcome;
    }, outcome);
    await page
      .getByRole("button", { name: "Save and close", exact: true })
      .click();
    await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
      "Your document remains open",
    );
    await expect(page.getByRole("tab")).toHaveCount(2);
    await expect(
      page.getByRole("button", { name: "Save and close", exact: true }),
    ).toBeEnabled();
  }
  await page.evaluate(() => {
    (window as unknown as TestWindow).documentTest.outcome = "wait";
  });
  await page
    .getByRole("button", { name: "Save and close", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Keep open", exact: true }),
  ).toBeDisabled();
  await expect(page.getByRole("dialog").getByRole("alert")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(
    await page.evaluate(() =>
      window.dispatchEvent(new Event("beforeunload", { cancelable: true })),
    ),
  ).toBe(false);
  await expect
    .poll(() =>
      page.evaluate(
        () => !!(window as unknown as TestWindow).documentTest.release,
      ),
    )
    .toBe(true);
  await page.evaluate(() =>
    (window as unknown as TestWindow).documentTest.release?.(),
  );
  await expect(page.getByRole("tab")).toHaveCount(1);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator("tbody tr")).toHaveCount(1);
  // Reopening one archive must not replace or modify the remaining project.
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "saved.ops",
    mimeType: "application/zip",
    buffer: Buffer.from(calls[1].data),
  });
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await choose(page, "Architecture.pdf");
  await expect(page.locator("tbody tr")).toHaveCount(1);
});

test("tool library updates are shared between tabs and a failed PDF leaves other documents intact", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles(await files());
  await count(page);
  await page.locator("tbody tr").click();
  await page.getByRole("button", { name: "Tools", exact: true }).click();
  await page
    .getByLabel("Tool or set name", { exact: true })
    .fill("Architecture count");
  await page
    .getByRole("button", { name: "Save selection as tool", exact: true })
    .click();
  await expect(page.getByTestId("saved-tool")).toHaveCount(1);
  await choose(page, "Structure.pdf");
  await count(page);
  await page.locator("tbody tr").click();
  await page.getByRole("button", { name: "Tools", exact: true }).click();
  await expect(page.getByTestId("saved-tool")).toHaveCount(1);
  await page
    .getByLabel("Tool or set name", { exact: true })
    .fill("Structure count");
  await page
    .getByRole("button", { name: "Save selection as tool", exact: true })
    .click();
  await choose(page, "Architecture.pdf");
  await expect(page.getByTestId("saved-tool")).toHaveCount(2);
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "broken.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("not a PDF"),
  });
  await expect(page.locator(".busy-shield")).toHaveCount(0);
  await expect(page.getByRole("tab")).toHaveCount(3);
  await choose(page, "Architecture.pdf");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(page.getByTestId("saved-tool")).toHaveCount(2);
});

test("same-name documents stay independent and closing an inactive tab preserves the active drawing", async ({
  page,
}, info) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Open sample drawing", exact: true })
    .click();
  await count(page);
  await page
    .getByRole("button", { name: "Open sample drawing", exact: true })
    .click();
  await count(page);
  await count(page, 150);
  await expect(page.getByRole("tab")).toHaveCount(2);
  await page.getByRole("tab").first().click();
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.locator("tbody tr")).toHaveCount(0);
  await page.getByRole("tab").last().click();
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await page.setViewportSize({ width: 980, height: 700 });
  await page.screenshot({ path: info.outputPath("document-tabs.png") });
  await page
    .locator(".document-tab")
    .first()
    .getByRole("button", { name: /Close/ })
    .click();
  await expect(page.getByRole("tab")).toHaveCount(1);
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await page
    .getByRole("button", { name: "Close North House — A-101.pdf", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Keep open", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(
    page.getByRole("button", { name: "Save and close", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("button", { name: "Keep open", exact: true }),
  ).toBeFocused();
  await page.screenshot({ path: info.outputPath("close-document.png") });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator("tbody tr")).toHaveCount(2);
});
