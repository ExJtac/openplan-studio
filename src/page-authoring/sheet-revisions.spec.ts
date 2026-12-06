import { revisionFrame } from "./revision-geometry";
import { prepareRenderingSource } from "../rendering-source";
import { emptyProject } from "../model";
import { test, expect, type Page, type TestInfo } from "@playwright/test";
import fs from "node:fs/promises";
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFString,
  degrees,
} from "pdf-lib";
import { cropFixture } from "../../tests/fixtures/crops";
import { saveProject, loadProject } from "../project";
async function save(page: Page, info: TestInfo, name: string) {
  const event = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  const target = info.outputPath(name);
  await (await event).saveAs(target);
  return {
    target,
    snapshot: await loadProject(
      Uint8Array.from(await fs.readFile(target)).buffer,
    ),
  };
}
async function fixture() {
  const { source, project } = await cropFixture();
  project.pageOrder = [1, 0];
  project.crops[0] = { x: 100, y: 120, width: 300, height: 200 };
  project.rotations[0] = 90;
  const old = await PDFDocument.load(source),
    root = old.context.obj({ Type: "Outlines", Count: 1 }),
    rootRef = old.context.register(root);
  const bookmark = old.context.register(
    old.context.obj({
      Title: PDFString.of("Drawing A100"),
      Dest: [old.getPage(0).ref, "XYZ", 150, 180, 2],
      Parent: rootRef,
    }),
  );
  root.set(PDFName.of("First"), bookmark);
  root.set(PDFName.of("Last"), bookmark);
  old.catalog.set(PDFName.of("Outlines"), rootRef);
  old.catalog.set(
    PDFName.of("PageLabels"),
    old.context.obj({
      Nums: [
        0,
        { P: PDFString.of("A100") },
        1,
        { P: PDFString.of("A101") },
        2,
        { P: PDFString.of("Unused") },
      ],
    }),
  );
  const revised = await PDFDocument.create(),
    a = revised.addPage([300, 200]),
    b = revised.addPage([500, 400]);
  a.setCropBox(20, 30, 250, 150);
  a.setRotation(degrees(90));
  a.node.set(PDFName.of("UserUnit"), PDFNumber.of(2));
  a.drawText("REVISION A100", { x: 50, y: 100, size: 12 });
  b.drawText("REVISION A101", { x: 100, y: 200 });
  revised.catalog.set(
    PDFName.of("PageLabels"),
    revised.context.obj({
      Nums: [0, { P: PDFString.of("A100") }, 1, { P: PDFString.of("A101") }],
    }),
  );
  return { source: await old.save(), project, revised: await revised.save() };
}
test("batch replacement pairs by labels, previews transfer, cancels, saves history, redirects bookmarks and exports, and restores previous sheets", async ({
  page,
}, info) => {
  const { source, project, revised } = await fixture();
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "current.ops",
    mimeType: "application/zip",
    buffer: Buffer.from(await saveProject(project, source)),
  });
  await expect(page.locator(".page-card")).toHaveCount(2);
  const prepare = async () => {
    await page
      .getByRole("button", { name: "Organize sheets", exact: true })
      .click();
    await page.getByLabel("Select source page 1", { exact: true }).check();
    await page.getByLabel("Select source page 2", { exact: true }).check();
    const chooser = page.waitForEvent("filechooser");
    await page
      .getByRole("button", { name: "Replace 2 selected sheets", exact: true })
      .click();
    await (
      await chooser
    ).setFiles({
      name: "revised.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from(revised),
    });
    await expect(
      page.getByRole("dialog", { name: "Replace sheets", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", {
        name: "Match unique page labels",
        exact: true,
      }),
    ).toBeEnabled();
  };
  await prepare();
  await page
    .getByLabel("Revision for source page 1", { exact: true })
    .selectOption("4");
  await expect(
    page.getByRole("button", { name: "Review replacements", exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "Match unique page labels", exact: true })
    .click();
  await expect(
    page.getByLabel("Revision for source page 1", { exact: true }),
  ).toHaveValue("4");
  await expect(
    page.getByLabel("Revision for source page 2", { exact: true }),
  ).toHaveValue("5");
  await page
    .getByRole("button", { name: "Review replacements", exact: true })
    .click();
  await expect(page.locator('[data-preview-page="6"]')).toBeVisible();
  await page.screenshot({ path: info.outputPath("revision-review.png") });
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.locator(".statusbar")).toContainText("Project up to date");
  await prepare();
  await page
    .getByRole("button", { name: "Match unique page labels", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Review replacements", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Replace 2 sheets", exact: true })
    .click();
  await expect(page.getByTestId("drawing-surface")).toHaveAttribute(
    "data-source-page",
    "6",
  );
  const saved = await save(page, info, "replaced.ops");
  expect(saved.snapshot.project.pageOrder).toEqual([5, 4]);
  expect(saved.snapshot.project.version).toBe(22);
  expect(saved.snapshot.project.sheetRevisions).toHaveLength(2);
  expect(saved.snapshot.project.markups.filter((m) => m.page < 4)).toEqual(
    project.markups,
  );
  const copied = saved.snapshot.project.markups.find(
    (m) => m.page === 4 && m.kind === "length",
  )!;
  expect(copied.points[0].x).toBeCloseTo(57.5);
  expect(copied.points[0].y).toBeCloseTo(75);
  expect(Object.values(saved.snapshot.originals)).toEqual([source, revised]);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  const undone = await save(page, info, "undone.ops");
  expect(undone.snapshot.project).toEqual(project);
  expect(undone.snapshot.pdf).toEqual(source);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await save(page, info, "redone.ops");
  await page.getByLabel("Open PDF or project").setInputFiles(saved.target);
  await expect(page.locator(".statusbar")).toContainText("Project up to date");
  await page.getByRole("button", { name: "Bookmarks", exact: true }).click();
  await page
    .getByRole("button", { name: "Bookmark: Drawing A100", exact: true })
    .click();
  await expect(page.getByTestId("drawing-surface")).toHaveAttribute(
    "data-source-page",
    "5",
  );
  await expect(
    page.getByRole("button", { name: "Bookmark: Drawing A100", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  for (const mode of ["annotations", "flattened"]) {
    await page.getByLabel("PDF export mode").selectOption(mode);
    const event = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export PDF", exact: true }).click();
    const target = info.outputPath(`replaced-${mode}.pdf`);
    await (await event).saveAs(target);
    const pdf = await PDFDocument.load(await fs.readFile(target));
    expect(pdf.getPageCount()).toBe(2);
    const dest = pdf.catalog
      .lookup(PDFName.of("Outlines"), PDFDict)
      .lookup(PDFName.of("First"), PDFDict)
      .lookup(PDFName.of("Dest"), PDFArray);
    expect(dest.asArray()).toEqual([pdf.getPage(1).ref, PDFName.of("Fit")]);
    expect(pdf.getPage(1).node.Annots()?.size() ?? 0).toBe(
      mode === "annotations" ? 2 : 0,
    );
  }
  await page.getByRole("button", { name: "Sheets", exact: true }).click();
  await page
    .getByRole("button", { name: "Organize sheets", exact: true })
    .click();
  await page.getByText("4 excluded sheets", { exact: true }).click();
  await expect(
    page.getByText("Superseded sheet · retained for review"),
  ).toHaveCount(2);
  await page
    .getByRole("button", { name: "Restore source page 1", exact: true })
    .click();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await page.getByRole("button", { name: "Bookmarks", exact: true }).click();
  await page
    .getByRole("button", { name: "Bookmark: Drawing A100", exact: true })
    .click();
  await expect(page.getByTestId("drawing-surface")).toHaveAttribute(
    "data-source-page",
    "1",
  );
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("replacement can keep unpaired current sheets, omit copied markups, and transfer prior scale definitions", async ({
  page,
}, info) => {
  const { source, project, revised } = await fixture();
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "current.ops",
    mimeType: "application/zip",
    buffer: Buffer.from(await saveProject(project, source)),
  });
  await page
    .getByRole("button", { name: "Organize sheets", exact: true })
    .click();
  await page.getByLabel("Select source page 1", { exact: true }).check();
  await page.getByLabel("Select source page 2", { exact: true }).check();
  const chooser = page.waitForEvent("filechooser");
  await page
    .getByRole("button", { name: "Replace 2 selected sheets", exact: true })
    .click();
  await (
    await chooser
  ).setFiles({
    name: "revised.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(revised),
  });
  await expect(
    page.getByRole("button", { name: "Review replacements", exact: true }),
  ).toBeEnabled();
  await page
    .getByLabel("Revision for source page 2", { exact: true })
    .selectOption("");
  await page
    .getByLabel("Revision for source page 1", { exact: true })
    .selectOption("4");
  await page
    .getByLabel("Copy editable markups to revisions", { exact: true })
    .uncheck();
  await page
    .getByLabel("Revision drawing scales", { exact: true })
    .selectOption("previous");
  await page
    .getByLabel("Revision markup placement", { exact: true })
    .selectOption("coordinates");
  await page
    .getByRole("button", { name: "Review replacements", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toContainText(
    "1 unused revised sheet",
  );
  await page
    .getByRole("button", { name: "Back to pairing", exact: true })
    .click();
  await expect(
    page.getByLabel("Copy editable markups to revisions", { exact: true }),
  ).not.toBeChecked();
  await page
    .getByRole("button", { name: "Review replacements", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Replace 1 sheet", exact: true })
    .click();
  const saved = await save(page, info, "no-copy.ops");
  expect(saved.snapshot.project.pageOrder).toEqual([1, 4]);
  expect(saved.snapshot.project.markups).toEqual(project.markups);
  expect(saved.snapshot.project.scales[4].metersPerPoint).toBe(
    project.scales[0].metersPerPoint,
  );
  expect(saved.snapshot.project.sheetRevisions[0].copiedMarkups).toBe(false);
});

test("revision paper frames agree with PDF.js for every native/project rotation, crop offsets and physical PDF units", async ({
  page,
}) => {
  const pdf = await PDFDocument.create(),
    project = emptyProject("frames.pdf");
  for (let i = 0; i < 16; i++) {
    const sheet = pdf.addPage([800, 600]);
    sheet.setMediaBox(-40, -60, 800, 600);
    sheet.setCropBox(20, 30, 700, 500);
    sheet.setRotation(degrees(Math.floor(i / 4) * 90));
    sheet.node.set(PDFName.of("UserUnit"), PDFNumber.of([1, 1.5, 2][i % 3]));
    project.rotations[i] = ((i % 4) * 90) as 0 | 90 | 180 | 270;
    if (i % 2) project.crops[i] = { x: 30, y: 40, width: 500, height: 300 };
  }
  const bytes = await pdf.save(),
    parsed = await PDFDocument.load(bytes);
  const frames = parsed
    .getPages()
    .map((sheet, index) => revisionFrame(sheet, project, index));
  const prepared = await prepareRenderingSource(bytes, project);
  await page.goto("/");
  const actual = await page.evaluate(
    async ({ bytes, rotations }) => {
      const modulePath = "/src/pdf.tsx";
      const { openPDF } = await import(/* @vite-ignore */ modulePath);
      const doc = await openPDF(new Uint8Array(bytes));
      try {
        return await Promise.all(
          Array.from({ length: doc.numPages }, async (_, index) => {
            const sheet = await doc.getPage(index + 1),
              view = sheet.getViewport({
                scale: 1,
                rotation: (sheet.rotate + (rotations[index] ?? 0)) % 360,
              });
            return {
              transform: view.transform,
              width: view.width,
              height: view.height,
            };
          }),
        );
      } finally {
        await doc.loadingTask.destroy();
      }
    },
    { bytes: [...prepared.bytes], rotations: project.rotations },
  );
  for (let i = 0; i < frames.length; i++) {
    expect(frames[i].width).toBeCloseTo(actual[i].width);
    expect(frames[i].height).toBeCloseTo(actual[i].height);
    frames[i].transform.forEach((value, index) =>
      expect(value).toBeCloseTo(actual[i].transform[index]),
    );
  }
});
