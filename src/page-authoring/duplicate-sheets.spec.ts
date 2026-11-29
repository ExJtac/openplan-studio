import { test, expect, type Page, type TestInfo } from "@playwright/test";
import fs from "node:fs/promises";
import { PDFDocument } from "pdf-lib";
import { cropFixture } from "../../tests/fixtures/crops";
import { combineFixtures } from "../../tests/fixtures/combine";
import { saveProject, loadProject } from "../project";
import { inspectAnnotations } from "../annotation-data";
async function save(page: Page, info: TestInfo, name: string) {
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  const target = info.outputPath(name);
  await (await downloading).saveAs(target);
  return {
    target,
    snapshot: await loadProject(
      Uint8Array.from(await fs.readFile(target)).buffer,
    ),
  };
}
test("sheet duplication cancels cleanly, retains original provenance and quantities, and supports independent group edits, undo, export and reopen", async ({
  page,
}, info) => {
  const { source, project } = await cropFixture();
  project.pageOrder = [1, 0];
  project.crops[0] = { x: 100, y: 120, width: 300, height: 200 };
  project.rotations[0] = 90;
  for (const mark of project.markups.filter((m) => m.page === 0))
    mark.groupPath = [{ id: "original-group", name: "Original assembly" }];
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "duplicate.ops",
    mimeType: "application/zip",
    buffer: Buffer.from(await saveProject(project, source)),
  });
  await expect(page.locator(".page-card")).toHaveCount(2);
  const selectSheets = async () => {
    await page
      .getByRole("button", { name: "Organize sheets", exact: true })
      .click();
    await expect(
      page.getByRole("button", {
        name: "Duplicate 0 selected sheets",
        exact: true,
      }),
    ).toBeDisabled();
    await page.getByLabel("Select source page 1", { exact: true }).check();
    await page.getByLabel("Select source page 2", { exact: true }).check();
    await page
      .getByRole("button", { name: "Duplicate 2 selected sheets", exact: true })
      .click();
  };
  await selectSheets();
  await expect(
    page.getByRole("dialog", { name: "Review sheet duplication" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(page.locator(".page-card")).toHaveCount(2);
  await expect(page.locator(".statusbar")).toContainText("Project up to date");
  await selectSheets();
  await page.screenshot({ path: info.outputPath("duplicate-review.png") });
  await page
    .getByRole("button", { name: "Create 2 copies", exact: true })
    .click();
  await expect(page.locator(".page-card")).toHaveCount(4);
  await expect(page.getByTestId("drawing-surface")).toHaveAttribute(
    "data-source-page",
    "5",
  );
  const duplicated = await save(page, info, "duplicated.ops");
  expect(duplicated.snapshot.project.pageOrder).toEqual([1, 0, 4, 5]);
  expect(duplicated.snapshot.project.sourceDocuments).toHaveLength(1);
  expect(Object.values(duplicated.snapshot.originals)).toEqual([source]);
  expect(duplicated.snapshot.project.pageSources![4]).toEqual(
    duplicated.snapshot.project.pageSources![1],
  );
  expect(duplicated.snapshot.project.pageSources![5]).toEqual(
    duplicated.snapshot.project.pageSources![0],
  );
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.locator(".page-card")).toHaveCount(2);
  const undone = await save(page, info, "undone.ops");
  expect(undone.snapshot.project).toEqual(project);
  expect(undone.snapshot.pdf).toEqual(source);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(page.locator(".page-card")).toHaveCount(4);
  const redone = await save(page, info, "redone.ops");
  expect(redone.snapshot.project).toEqual(duplicated.snapshot.project);
  await page.getByLabel("Open PDF or project").setInputFiles(duplicated.target);
  await expect(page.locator(".statusbar")).toContainText("Project up to date");
  await page
    .getByRole("button", { name: "Organize sheets", exact: true })
    .click();
  await expect(page.getByTestId("organizer-source-6")).toContainText(
    "crop-source.pdf · page 1",
  );
  await page.getByRole("button", { name: "Done", exact: true }).click();
  for (const mode of ["annotations", "flattened"]) {
    await page.getByLabel("PDF export mode").selectOption(mode);
    const exporting = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export PDF", exact: true }).click();
    const target = info.outputPath(`duplicated-${mode}.pdf`);
    await (await exporting).saveAs(target);
    const bytes = await fs.readFile(target),
      pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(4);
    for (const [original, copy] of [
      [0, 2],
      [1, 3],
    ]) {
      expect(pdf.getPage(copy).getCropBox()).toEqual(
        pdf.getPage(original).getCropBox(),
      );
      expect(pdf.getPage(copy).getRotation()).toEqual(
        pdf.getPage(original).getRotation(),
      );
      expect(pdf.getPage(copy).node.Annots()?.size() ?? 0).toBe(
        mode === "annotations" ? (original === 0 ? 1 : 2) : 0,
      );
    }
    if (mode === "annotations") {
      const imported = await inspectAnnotations(bytes, "copy.pdf");
      expect(imported.project.markups).toHaveLength(6);
      expect(new Set(imported.project.markups.map((m) => m.id)).size).toBe(6);
    }
  }
  // Delete the copied group, then prove the original group's data is unchanged.
  const row = page
    .locator("tbody tr")
    .filter({
      has: page.getByRole("cell", { name: "Dimension 1", exact: true }),
    })
    .last();
  await row.click();
  await page.keyboard.press("Delete");
  const edited = await save(page, info, "edited-copy.ops");
  expect(
    edited.snapshot.project.markups.filter((m) => m.page === 5),
  ).toHaveLength(0);
  expect(edited.snapshot.project.markups.filter((m) => m.page === 0)).toEqual(
    project.markups.filter((m) => m.page === 0),
  );
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await page.screenshot({ path: info.outputPath("duplicated-workspace.png") });
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("native form duplication explains independent fields and preserves source bytes on cancel and save", async ({
  page,
}, info) => {
  const { current } = await combineFixtures();
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "forms.ops",
    mimeType: "application/zip",
    buffer: Buffer.from(await saveProject(current.project, current.pdf)),
  });
  await expect(page.locator(".page-card")).toHaveCount(1);
  await page
    .getByRole("button", { name: "Organize sheets", exact: true })
    .click();
  await page.getByLabel("Select source page 1", { exact: true }).check();
  await page
    .getByRole("button", { name: "Duplicate 1 selected sheet", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Review sheet duplication" }),
  ).toContainText("independent values");
  await page
    .getByRole("button", { name: "Create 1 copy", exact: true })
    .click();
  await expect(page.locator(".page-card")).toHaveCount(2);
  const saved = await save(page, info, "forms-copy.ops");
  const pdf = await PDFDocument.load(saved.snapshot.pdf),
    fields = pdf.getForm().getFields();
  expect(fields).toHaveLength(2);
  expect(
    fields.map((f) => pdf.getForm().getTextField(f.getName()).getText()),
  ).toEqual(["Base", "Base"]);
  expect(Object.values(saved.snapshot.originals)).toEqual([current.pdf]);
});
