import { test, expect, type Page, type TestInfo } from "@playwright/test";
import fs from "node:fs/promises";
import { PDFDocument, PDFDict, PDFName } from "pdf-lib";
import { loadProject, saveProject } from "../project";
import { cropFixture } from "../../tests/fixtures/crops";
async function save(page: Page, info: TestInfo, name: string) {
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  const target = info.outputPath(name);
  await (await downloading).saveAs(target);
  const data = await fs.readFile(target);
  return { target, snapshot: await loadProject(Uint8Array.from(data).buffer) };
}
test("new blank drawings validate paper settings, preserve units, and save/export/reopen", async ({
  page,
}, info) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Blank sheets", exact: true }).click();
  const dialog = page.getByRole("dialog", {
    name: "Blank sheets",
    exact: true,
  });
  await page
    .getByLabel("Document name", { exact: true })
    .fill("Concept review");
  await page.getByLabel("Paper size", { exact: true }).selectOption("a3");
  await page.getByRole("button", { name: "Swap orientation" }).click();
  await expect(page.getByLabel("Paper width", { exact: true })).toHaveValue(
    "420",
  );
  await page.getByLabel("Paper units", { exact: true }).selectOption("in");
  expect(
    Number(await page.getByLabel("Paper width", { exact: true }).inputValue()),
  ).toBeCloseTo(420 / 25.4, 8);
  await page.getByLabel("Paper units", { exact: true }).selectOption("mm");
  await expect(page.getByLabel("Paper height", { exact: true })).toHaveValue(
    "297",
  );
  await page.getByLabel("Number of sheets").fill("1001");
  await expect(dialog.getByRole("alert")).toContainText("1000");
  await expect(
    page.getByRole("button", { name: "Create document", exact: true }),
  ).toBeDisabled();
  await page.getByLabel("Number of sheets").fill("2");
  await page.getByLabel("Paper width", { exact: true }).fill("0");
  await expect(
    page.getByRole("button", { name: "Create document", exact: true }),
  ).toBeDisabled();
  await page.getByLabel("Paper width", { exact: true }).fill("420");
  await page.screenshot({ path: info.outputPath("blank-paper-dialog.png") });
  await page
    .getByRole("button", { name: "Create document", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".page-card")).toHaveCount(2);
  await expect(page.locator(".statusbar")).toContainText("Unsaved changes");
  const original = await save(page, info, "new-blank.ops");
  expect(original.snapshot.project.name).toBe("Concept review.pdf");
  const blank = await PDFDocument.load(original.snapshot.pdf);
  expect(blank.getPageCount()).toBe(2);
  for (const p of blank.getPages()) {
    expect(p.getWidth()).toBeCloseTo((420 * 72) / 25.4, 6);
    expect(p.getHeight()).toBeCloseTo((297 * 72) / 25.4, 6);
    expect(p.node.Contents()).toBeUndefined();
  }
  await page.getByRole("button", { name: "Count", exact: true }).click();
  await page
    .getByTestId("drawing-surface")
    .click({ position: { x: 100, y: 100 } });
  await expect(page.locator("tbody tr")).toHaveCount(1);
  const marked = await save(page, info, "marked-blank.ops");
  expect(marked.snapshot.pdf).toEqual(original.snapshot.pdf);
  await page
    .getByRole("button", { name: "Open sample drawing", exact: true })
    .click();
  await expect(page.locator("tbody tr")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Open", exact: true }),
  ).toBeEnabled();
  await page.getByLabel("Open PDF or project").setInputFiles(marked.target);
  await expect(page.locator(".page-card")).toHaveCount(2);
  await expect(page.locator("tbody tr")).toHaveCount(1);
  for (const mode of ["annotations", "flattened"]) {
    await page.getByLabel("PDF export mode").selectOption(mode);
    const exporting = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export PDF", exact: true }).click();
    const output = info.outputPath(`blank-${mode}.pdf`);
    await (await exporting).saveAs(output);
    const exported = await PDFDocument.load(await fs.readFile(output));
    expect(exported.getPageCount()).toBe(2);
    expect(exported.getPage(0).node.Annots()?.size() ?? 0).toBe(
      mode === "annotations" ? 1 : 0,
    );
    expect(exported.getPage(0).getWidth()).toBeCloseTo((420 * 72) / 25.4, 6);
    expect(exported.getPage(1).getHeight()).toBeCloseTo((297 * 72) / 25.4, 6);
    if (mode === "flattened")
      expect(
        exported
          .getPage(0)
          .node.Resources()
          ?.lookup(PDFName.of("XObject"), PDFDict)
          .keys().length,
      ).toBeGreaterThan(0);
  }
  await page.screenshot({ path: info.outputPath("blank-workspace.png") });
  await expect(page.getByRole("alert")).toHaveCount(0);
});
test("blank insertion matches transformed paper and preserves source sheets, scales, undo and original bytes", async ({
  page,
}, info) => {
  const { source, project } = await cropFixture();
  project.pageOrder = [1, 0];
  project.crops[1] = { x: 80, y: 100, width: 400, height: 240 };
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "base.ops",
    mimeType: "application/zip",
    buffer: Buffer.from(await saveProject(project, source)),
  });
  await expect(page.getByTestId("drawing-surface")).toHaveAttribute(
    "data-source-page",
    "2",
  );
  await page.getByRole("button", { name: "Blank sheets", exact: true }).click();
  await expect(page.getByLabel("Paper size", { exact: true })).toHaveValue(
    "current",
  );
  expect(
    Number(await page.getByLabel("Paper width", { exact: true }).inputValue()),
  ).toBeCloseTo((240 * 1.5) / 72, 7);
  expect(
    Number(await page.getByLabel("Paper height", { exact: true }).inputValue()),
  ).toBeCloseTo((400 * 1.5) / 72, 7);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".statusbar")).toContainText("Project up to date");
  await page.getByRole("button", { name: "Blank sheets", exact: true }).click();
  await page.getByLabel("Number of sheets").fill("2");
  await page
    .getByRole("button", { name: "Prepare blank sheets", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Review PDF insertion" }),
  ).toContainText("after sheet 1");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.locator(".page-card")).toHaveCount(2);
  await expect(page.locator(".statusbar")).toContainText("Project up to date");
  await page.getByRole("button", { name: "Blank sheets", exact: true }).click();
  await page.getByLabel("Number of sheets").fill("2");
  await page
    .getByRole("button", { name: "Prepare blank sheets", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Insert 2 sheets", exact: true })
    .click();
  await expect(page.locator(".page-card")).toHaveCount(4);
  await expect(
    page.locator("tbody tr").filter({ hasText: "Dimension 2" }),
  ).toContainText("1 m");
  const combined = await save(page, info, "blank-inserted.ops");
  expect(combined.snapshot.project.pageOrder).toEqual([1, 4, 5, 0]);
  expect(combined.snapshot.project.markups).toEqual(project.markups);
  expect(combined.snapshot.project.scales).toEqual(project.scales);
  expect(combined.snapshot.project.crops).toEqual(project.crops);
  expect(combined.snapshot.project.rotations).toEqual(project.rotations);
  const sources = combined.snapshot.project.sourceDocuments!;
  expect(sources).toHaveLength(2);
  expect(combined.snapshot.originals[sources[0].id]).toEqual(source);
  const pdf = await PDFDocument.load(combined.snapshot.pdf);
  expect(pdf.getPageCount()).toBe(6);
  expect(pdf.getPage(4).getSize()).toEqual({ width: 360, height: 600 });
  expect(pdf.getPage(5).getSize()).toEqual({ width: 360, height: 600 });
  expect(pdf.getPage(4).node.Annots()?.size() ?? 0).toBe(0);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.locator(".page-card")).toHaveCount(2);
  const undone = await save(page, info, "blank-undone.ops");
  expect(undone.snapshot.pdf).toEqual(source);
  expect(undone.snapshot.project).toEqual(project);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(page.locator(".page-card")).toHaveCount(4);
  const redone = await save(page, info, "blank-redone.ops");
  expect(redone.snapshot.project).toEqual(combined.snapshot.project);
  await page.getByLabel("Open PDF or project").setInputFiles(combined.target);
  await expect(page.locator(".page-card")).toHaveCount(4);
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await expect(page.getByTestId("drawing-surface")).toHaveAttribute(
    "data-source-page",
    "5",
  );
  await expect(page.getByRole("alert")).toHaveCount(0);
});
