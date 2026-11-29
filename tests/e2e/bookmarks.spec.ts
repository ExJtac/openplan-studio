import { expect, test } from "@playwright/test";
import { bookmarkPDF } from "../fixtures/bookmarks";
test("bookmarks navigate stable sheets after reorder, exclusion, insertion and project reopening", async ({
  page,
}, info) => {
  const { pdf } = await bookmarkPDF();
  const buffer = Buffer.from(await pdf.save());
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "bookmarks.pdf",
    mimeType: "application/pdf",
    buffer,
  });
  await page.getByRole("button", { name: "Bookmarks", exact: true }).click();
  const bookmark = (title: string) =>
    page.getByRole("button", { name: `Bookmark: ${title}`, exact: true });
  const current = page.locator(".view-controls > div").first();
  await bookmark("Legacy destination").click();
  await expect(current).toContainText("Page 2 / 3");
  await bookmark("ASCII destination").click();
  await expect(current).toContainText("Page 1 / 3");
  await bookmark("Unicode destination").click();
  await expect(current).toContainText("Page 3 / 3");
  await expect(bookmark("External reference")).toBeDisabled();
  await expect(bookmark("Missing destination")).toBeDisabled();
  await page
    .getByRole("button", { name: "Collapse Drawing set", exact: true })
    .click();
  await expect(bookmark("Direct detail")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Expand Drawing set", exact: true })
    .click();
  await expect(bookmark("Direct detail")).toBeVisible();
  await page.getByRole("button", { name: "Sheets", exact: true }).click();
  await page
    .getByRole("button", { name: "Organize sheets", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Move source page 3 up", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Move source page 3 up", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Exclude source page 2", exact: true })
    .click();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await page.getByRole("button", { name: "Bookmarks", exact: true }).click();
  await expect(bookmark("Legacy destination")).toBeDisabled();
  await expect(bookmark("Legacy destination")).toContainText("Excluded sheet");
  await bookmark("Direct detail").click();
  await expect(current).toContainText("Page 1 / 2");
  await bookmark("ASCII destination").click();
  await expect(current).toContainText("Page 2 / 2");
  await page
    .getByLabel("Insert PDF files")
    .setInputFiles({ name: "donor.pdf", mimeType: "application/pdf", buffer });
  await page
    .getByRole("button", { name: "Insert 3 sheets", exact: true })
    .click();
  await expect(bookmark("Legacy destination")).toHaveCount(2);
  await bookmark("Legacy destination").last().click();
  await expect(current).toContainText("Page 4 / 5");
  const saving = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  const download = await saving,
    file = info.outputPath("bookmarks.ops");
  await download.saveAs(file);
  await page.getByLabel("Open PDF or project").setInputFiles(file);
  await expect(
    page.getByText("Document opened locally", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Bookmarks", exact: true }).click();
  await bookmark("Legacy destination").last().click();
  await expect(current).toContainText("Page 4 / 5");
  await expect(bookmark("Legacy destination").first()).toBeDisabled();
  await page.screenshot({ path: info.outputPath("bookmarks.png") });
  await page
    .getByRole("button", { name: "Open sample drawing", exact: true })
    .click();
  await page.getByRole("button", { name: "Bookmarks", exact: true }).click();
  await expect(
    page.getByText("This PDF has no readable bookmarks."),
  ).toBeVisible();
  await expect(bookmark("Direct detail")).toHaveCount(0);
});
