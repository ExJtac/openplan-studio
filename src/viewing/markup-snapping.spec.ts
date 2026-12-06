import { expect, test } from "@playwright/test";
import fs from "node:fs/promises";
import JSZip from "jszip";
import { loadProject } from "../project";
import {
  expectedSnapMarkups,
  snapMarkupsAfterReopen,
  verifyMarkupSnapping,
} from "./markup-snapping-check.mjs";

test("snaps visible markup features in CSS space and saves only the authored PDF coordinates", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 980, height: 700 });
  await page.goto("/");
  const original = await verifyMarkupSnapping(page, () =>
    page.screenshot({ path: info.outputPath("snap-guide-980x700.png") }),
  );
  const projectPath = info.outputPath("snap-verified.ops");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await (await download).saveAs(projectPath);
  const data = await fs.readFile(projectPath);
  const snapshot = await loadProject(Uint8Array.from(data).buffer);
  const archive = await JSZip.loadAsync(data);
  const raw = JSON.parse(await archive.file("project.json")!.async("string"));
  expect(raw).not.toHaveProperty("snapToMarkup");
  expect(raw).not.toHaveProperty("snapGuide");
  expect(snapshot.pdf).toEqual(original);
  expect(snapshot.project.version).toBe(20);
  expect(snapMarkupsAfterReopen(snapshot.project.markups)).toEqual(
    expectedSnapMarkups,
  );
  await page.getByLabel("Open PDF or project").setInputFiles(projectPath);
  await expect(
    page.getByText("Document opened locally", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("checkbox", { name: "Snap to Markup", exact: true }),
  ).not.toBeChecked();
  await expect(page.getByTestId("markup-snap-guide")).toHaveCount(0);
  await expect(page.locator("tbody tr")).toHaveCount(
    snapshot.project.markups.length,
  );
  await expect(
    page.getByRole("tab", { selected: true }).getByLabel("Unsaved changes"),
  ).toHaveCount(0);
});
