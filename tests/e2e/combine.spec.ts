import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import { PDFDocument } from "pdf-lib";
import { combineFixtures } from "../fixtures/combine";
import { saveProject, loadProject } from "../../src/project";
test("PDF insertion supports review cancellation, undo/redo, original downloads and combined project reopening", async ({
  page,
}, info) => {
  const { current, donor } = await combineFixtures();
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "base.ops",
    mimeType: "application/zip",
    buffer: Buffer.from(await saveProject(current.project, current.pdf)),
  });
  await expect(page.locator(".page-card")).toHaveCount(1);
  await expect(page.locator("tbody tr")).toHaveCount(1);
  const file = {
    name: "donor.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(donor),
  };
  await page.getByLabel("Insert PDF files").setInputFiles(file);
  const review = page.getByRole("dialog", { name: "Review PDF insertion" });
  await expect(review).toContainText("2 sheets");
  await expect(review).toContainText("Form fields");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(review).toHaveCount(0);
  await expect(page.locator(".page-card")).toHaveCount(1);
  await page.getByLabel("Insert PDF files").setInputFiles(file);
  await page
    .getByRole("button", { name: "Insert 2 sheets", exact: true })
    .click();
  await expect(page.locator(".page-card")).toHaveCount(3);
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await expect(
    page.locator("tbody tr").filter({ hasText: "Donor dimension" }),
  ).toContainText("1 m");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.locator(".page-card")).toHaveCount(1);
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(page.locator(".page-card")).toHaveCount(3);
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await page.getByRole("button", { name: "Source files", exact: true }).click();
  const originals = page.getByRole("dialog", { name: "Original source files" });
  await expect(originals.locator(".source-file-row")).toHaveCount(2);
  const downloading = page.waitForEvent("download");
  await originals
    .locator(".source-file-row")
    .filter({ hasText: "donor.pdf" })
    .getByRole("button", { name: "Download original" })
    .click();
  const originalPath = info.outputPath("original-donor.pdf");
  await (await downloading).saveAs(originalPath);
  expect([...(await fs.readFile(originalPath))]).toEqual([...donor]);
  await page.getByRole("button", { name: "Close source files" }).click();
  const saving = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  const archivePath = info.outputPath("combined.ops");
  await (await saving).saveAs(archivePath);
  const archive = await fs.readFile(archivePath);
  const loaded = await loadProject(
    archive.buffer.slice(
      archive.byteOffset,
      archive.byteOffset + archive.byteLength,
    ) as ArrayBuffer,
  );
  expect(loaded.project.sourceDocuments).toHaveLength(2);
  expect(loaded.project.pageOrder).toEqual([0, 1, 2]);
  await page.getByRole("button", { name: "Open sample drawing" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Open", exact: true }),
  ).toBeEnabled();
  await page.getByLabel("Open PDF or project").setInputFiles(archivePath);
  await expect(page.locator(".page-card")).toHaveCount(3);
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await page.getByLabel("PDF export mode").selectOption("annotations");
  const exporting = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export PDF", exact: true }).click();
  const pdfPath = info.outputPath("combined.pdf");
  await (await exporting).saveAs(pdfPath);
  const pdf = await PDFDocument.load(await fs.readFile(pdfPath));
  expect(pdf.getPageCount()).toBe(3);
  const fields = pdf.getForm().getFields();
  expect(fields).toHaveLength(2);
  expect(
    pdf
      .getForm()
      .getTextField(fields.find((f) => f.getName() !== "Room")!.getName())
      .getText(),
  ).toBe("Donor");
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  await page.screenshot({ path: info.outputPath("combined-workspace.png") });
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.getByLabel("Insert PDF files").setInputFiles({
    name: "invalid.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("not a PDF"),
  });
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.locator(".page-card")).toHaveCount(3);
  await expect(page.locator("tbody tr")).toHaveCount(2);
});
