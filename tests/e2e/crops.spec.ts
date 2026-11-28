import { test, expect } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import fs from "node:fs/promises";
import { cropFixture } from "../fixtures/crops";
import { saveProject, loadProject } from "../../src/project";
import { redBounds } from "../fixtures/image";
test("visual and numeric crops preserve scale, source identity and exported appearance across every rotation", async ({
  page,
}, info) => {
  test.setTimeout(90_000);
  const { source, project } = await cropFixture();
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "crops.ops",
    mimeType: "application/zip",
    buffer: Buffer.from(await saveProject(project, source)),
  });
  const modal = page.getByRole("dialog", { name: "Crop sheet", exact: true });
  const crops = [
    { x: 88, y: 96, width: 360, height: 300 },
    { x: 64, y: 108, width: 420, height: 240 },
    { x: 112, y: 84, width: 360, height: 300 },
    { x: 76, y: 132, width: 420, height: 240 },
  ];
  const before: number[][] = [];
  for (let i = 0; i < 4; i++) {
    await page
      .getByRole("button", { name: "Crop current sheet", exact: true })
      .click();
    await expect(page.getByTestId("crop-surface")).toBeVisible();
    if (i === 0) {
      const box = (await page.getByTestId("crop-surface").boundingBox())!;
      await page.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.8);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.1);
      await page.mouse.up();
      expect(
        Number(await page.getByLabel("Crop left margin").inputValue()),
      ).toBeCloseTo(2, 2);
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await page
        .getByRole("button", { name: "Save project", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Crop current sheet", exact: true })
        .click();
      await expect(page.getByTestId("crop-surface")).toBeVisible();
      expect(
        Number(await page.getByLabel("Crop left margin").inputValue()),
      ).toBeCloseTo((20 * 1.5) / 72, 5);
    }
    await page
      .getByRole("button", { name: "Use full sheet", exact: true })
      .click();
    await page.getByLabel("Crop paper units").selectOption("mm");
    await page.getByLabel("Crop left margin").fill("99999");
    await expect(
      page.getByRole("button", { name: "Apply crop", exact: true }),
    ).toBeDisabled();
    await expect(modal.getByRole("alert")).toContainText("visible sheet area");
    for (const [side, value] of Object.entries({
      left: "25.4",
      top: "12.7",
      right: "38.1",
      bottom: "19.05",
    }))
      await page.getByLabel(`Crop ${side} margin`).fill(value);
    if (i === 0)
      await page.screenshot({ path: info.outputPath("crop-editor.png") });
    await page.getByRole("button", { name: "Apply crop", exact: true }).click();
    await expect(modal).not.toBeVisible();
    await expect(page.getByTestId("drawing-surface")).toBeVisible();
    await expect(
      page.locator("tbody tr").filter({ hasText: `Dimension ${i + 1}` }),
    ).toContainText("1 m");
    await expect(page.locator("tbody tr")).toHaveCount(5);
    const box = (await page.getByTestId("sheet").boundingBox())!;
    expect(box.width).toBeCloseTo((i % 2 ? 240 : 360) * 1.5 * 0.9, 0);
    expect(box.height).toBeCloseTo((i % 2 ? 420 : 300) * 1.5 * 0.9, 0);
    before.push(redBounds(await page.getByTestId("sheet").screenshot()));
    if (i < 3)
      await page
        .getByRole("button", { name: "Next page", exact: true })
        .click();
  }
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await page.locator(".busy-shield").waitFor({ state: "hidden" });
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  expect((await page.getByTestId("sheet").boundingBox())!.width).toBeCloseTo(
    320 * 1.5 * 0.9,
    0,
  );
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await page.locator(".busy-shield").waitFor({ state: "hidden" });
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  const saving = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  const archive = info.outputPath("cropped.ops");
  await (await saving).saveAs(archive);
  const loaded = await loadProject(
    new Uint8Array(await fs.readFile(archive)).buffer,
  );
  expect(loaded.pdf).toEqual(source);
  expect(loaded.project.markups).toEqual(project.markups);
  expect(loaded.project.scales).toEqual(project.scales);
  for (let i = 0; i < 4; i++)
    for (const [key, value] of Object.entries(crops[i]))
      expect(
        loaded.project.crops[i][key as keyof (typeof crops)[0]],
      ).toBeCloseTo(value, 6);
  const files: string[] = [];
  for (const mode of ["flattened", "annotations"]) {
    await page.getByLabel("PDF export mode").selectOption(mode);
    const exporting = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export PDF", exact: true }).click();
    const file = info.outputPath(`cropped-${mode}.pdf`);
    await (await exporting).saveAs(file);
    files.push(file);
    const pdf = await PDFDocument.load(await fs.readFile(file));
    for (let i = 0; i < 4; i++)
      for (const [key, value] of Object.entries(crops[i]))
        expect(
          pdf.getPage(i).getCropBox()[key as keyof (typeof crops)[0]],
        ).toBeCloseTo(value, 6);
  }
  for (const file of files) {
    await page.getByLabel("Open PDF or project").setInputFiles(file);
    await expect(
      page.getByText("Document opened locally", { exact: true }),
    ).toBeVisible();
    for (let i = 0; i < 4; i++) {
      await expect(page.getByTestId("drawing-surface")).toBeVisible();
      const after = redBounds(await page.getByTestId("sheet").screenshot());
      for (let n = 0; n < 4; n++)
        expect(Math.abs(before[i][n] - after[n])).toBeLessThanOrEqual(2);
      if (i < 3)
        await page
          .getByRole("button", { name: "Next page", exact: true })
          .click();
    }
  }
  await page.getByLabel("Open PDF or project").setInputFiles(archive);
  await expect(
    page.getByText("Document opened locally", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Crop current sheet", exact: true })
    .click();
  await expect(page.getByTestId("crop-surface")).toBeVisible();
  await page
    .getByRole("button", { name: "Restore source crop", exact: true })
    .click();
  await page.getByRole("button", { name: "Apply crop", exact: true }).click();
  await expect(modal).not.toBeVisible();
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  expect((await page.getByTestId("sheet").boundingBox())!.width).toBeCloseTo(
    440 * 1.5 * 0.9,
    0,
  );
  await expect(page.locator("tbody tr")).toHaveCount(5);
});
