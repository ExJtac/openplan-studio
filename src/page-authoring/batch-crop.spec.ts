import { test, expect, type Page, type TestInfo } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import fs from "node:fs/promises";
import { cropFixture } from "../../tests/fixtures/crops";
import { saveProject, loadProject } from "../project";
import { combinePDFs } from "../pdf-combine";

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
async function margins(page: Page, values: string[]) {
  for (const [i, side] of ["left", "top", "right", "bottom"].entries())
    await page.getByLabel(`Batch ${side} margin`).fill(values[i]);
}
test("batch crops assembled PDFs in working order, preserves quantities and originals, and supports undo, reopening and both exports", async ({
  page,
}, info) => {
  test.setTimeout(90_000);
  const { source, project } = await cropFixture();
  const extra = await PDFDocument.create();
  extra.addPage([600, 400]).drawText("SECOND SOURCE", { x: 100, y: 200 });
  const incoming = await extra.save();
  const { snapshot: base } = await combinePDFs(
    { pdf: source, project, originals: {} },
    [{ name: "second.pdf", bytes: incoming }],
    3,
  );
  base.project.pageOrder = [3, 1, 4, 0, 2];
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "assembled.ops",
    mimeType: "application/zip",
    buffer: Buffer.from(
      await saveProject(base.project, base.pdf, base.originals),
    ),
  });
  await expect(page.locator(".page-card")).toHaveCount(5);
  const open = async () => {
    await page
      .getByRole("button", { name: "Organize sheets", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Select all sheets", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Crop 5 selected sheets", exact: true })
      .click();
    await expect(page.locator('[data-preview-page="4"]')).toBeVisible();
  };
  await open();
  await margins(page, ["1", "0.5", "0.25", "0.75"]);
  const dialog = page.getByRole("dialog", {
    name: "Crop selected sheets",
    exact: true,
  });
  await expect(dialog.getByRole("row")).toHaveCount(6);
  await page.getByLabel("Batch crop units").selectOption("mm");
  expect(Number(await page.getByLabel("Batch left margin").inputValue())).toBe(
    25.4,
  );
  await page.getByLabel("Batch crop units").selectOption("in");
  await page
    .getByRole("button", { name: "Preview crop source page 1", exact: true })
    .click();
  await expect(dialog.locator('[data-preview-page="1"]')).toBeVisible();
  await page.screenshot({ path: info.outputPath("batch-crop-review.png") });
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  expect((await save(page, info, "cancel.ops")).snapshot.project.crops).toEqual(
    {},
  );
  await open();
  await margins(page, ["1", "0.5", "0.25", "0.75"]);
  await page
    .getByRole("button", { name: "Apply to 5 sheets", exact: true })
    .click();
  await expect(dialog).not.toBeVisible();
  await expect(
    page.locator("tbody tr").filter({ hasText: "Dimension 1" }),
  ).toContainText("1 m");
  await expect(page.locator("tbody tr")).toHaveCount(5);
  const cropped = await save(page, info, "batch-cropped.ops");
  const expected = {
    0: { x: 88, y: 96, width: 420, height: 300 },
    1: { x: 64, y: 108, width: 420, height: 300 },
    2: { x: 52, y: 84, width: 420, height: 300 },
    3: { x: 76, y: 72, width: 420, height: 300 },
    4: { x: 72, y: 54, width: 510, height: 310 },
  };
  expect(cropped.snapshot.project.crops).toEqual(expected);
  expect(cropped.snapshot.pdf).toEqual(base.pdf);
  expect(cropped.snapshot.originals).toEqual(base.originals);
  expect({ ...cropped.snapshot.project, crops: {} }).toEqual({
    ...base.project,
    crops: {},
  });
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  expect((await save(page, info, "undo.ops")).snapshot.project.crops).toEqual(
    {},
  );
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  expect((await save(page, info, "redo.ops")).snapshot.project.crops).toEqual(
    expected,
  );
  for (const mode of ["annotations", "flattened"]) {
    await page.getByLabel("PDF export mode").selectOption(mode);
    const event = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export PDF", exact: true }).click();
    const target = info.outputPath(`batch-${mode}.pdf`);
    await (await event).saveAs(target);
    const exported = await PDFDocument.load(await fs.readFile(target));
    for (const [i, sourcePage] of base.project.pageOrder.entries())
      expect(exported.getPage(i).getCropBox()).toEqual(
        expected[sourcePage as keyof typeof expected],
      );
  }
  await page.getByLabel("Open PDF or project").setInputFiles(cropped.target);
  await expect(
    page.getByText("Document opened locally", { exact: true }),
  ).toBeVisible();
  await open();
  await page.getByLabel("Crop operation").selectOption("source");
  await page
    .getByRole("button", { name: "Apply to 5 sheets", exact: true })
    .click();
  const restored = await save(page, info, "restored.ops");
  expect(restored.snapshot.project.crops).toEqual({});
  expect(restored.snapshot.pdf).toEqual(base.pdf);
});

test("batch review blocks partial invalid crops, keeps exact margins through unit switches, and selects sheets by working position", async ({
  page,
}, info) => {
  const { source, project } = await cropFixture();
  project.pageOrder = [3, 1, 0, 2];
  project.crops[3] = { x: 100, y: 120, width: 300, height: 200 };
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "selected.ops",
    mimeType: "application/zip",
    buffer: Buffer.from(await saveProject(project, source)),
  });
  await page
    .getByRole("button", { name: "Organize sheets", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Select odd sheets", exact: true })
    .click();
  await expect(
    page.getByLabel("Select source page 4", { exact: true }),
  ).toBeChecked();
  await expect(
    page.getByLabel("Select source page 1", { exact: true }),
  ).toBeChecked();
  await page
    .getByRole("button", { name: "Clear sheet selection", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Crop 0 selected sheets", exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "Select even sheets", exact: true })
    .click();
  await expect(
    page.getByLabel("Select source page 2", { exact: true }),
  ).toBeChecked();
  await expect(
    page.getByLabel("Select source page 3", { exact: true }),
  ).toBeChecked();
  await page
    .getByRole("button", { name: "Crop 2 selected sheets", exact: true })
    .click();
  const apply = page.getByRole("button", {
    name: "Apply to 2 sheets",
    exact: true,
  });
  await margins(page, ["7.5", "0", "0", "0"]);
  await expect(page.getByRole("alert")).toContainText("1 selected sheet would");
  await expect(apply).toBeDisabled();
  await page.getByLabel("Batch left margin").fill("");
  await expect(apply).toBeDisabled();
  await expect(page.getByLabel("Batch crop units")).toBeDisabled();
  await margins(page, ["0.123456789", "0.2", "0.3", "0.4"]);
  for (let i = 0; i < 3; i++) {
    await page.getByLabel("Batch crop units").selectOption("mm");
    await page.getByLabel("Batch crop units").selectOption("in");
  }
  await apply.click();
  const precise = await save(page, info, "precise.ops");
  expect(precise.snapshot.project.crops[1].y).toBeCloseTo(
    60 + 0.123456789 * 48,
    10,
  );
  expect(precise.snapshot.project.crops[3]).toEqual(project.crops[3]);
  expect(precise.snapshot.project.crops[0]).toBeUndefined();
  await page
    .getByRole("button", { name: "Organize sheets", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Select even sheets", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Crop 2 selected sheets", exact: true })
    .click();
  await page.getByLabel("Equal margins", { exact: true }).check();
  for (const side of ["left", "top", "right", "bottom"])
    expect(
      Number(await page.getByLabel(`Batch ${side} margin`).inputValue()),
    ).toBeCloseTo(0.4, 6);
  await page.getByLabel("Batch left margin").fill("0.25");
  expect(await page.getByLabel("Batch bottom margin").inputValue()).toBe(
    "0.25",
  );
  await page
    .getByRole("button", {
      name: "Use preview sheet’s current margins",
      exact: true,
    })
    .click();
  expect(
    await page.getByLabel("Equal margins", { exact: true }).isChecked(),
  ).toBe(false);
  expect(
    Number(await page.getByLabel("Batch left margin").inputValue()),
  ).toBeCloseTo(0.123456789, 6);
  await page.getByLabel("Crop operation").selectOption("media");
  await apply.click();
  const full = await save(page, info, "full.ops");
  for (const index of [1, 2])
    expect(full.snapshot.project.crops[index]).toEqual({
      x: 40,
      y: 60,
      width: 480,
      height: 360,
    });
  expect(full.snapshot.project.crops[3]).toEqual(project.crops[3]);
  expect(full.snapshot.project.markups).toEqual(project.markups);
});
