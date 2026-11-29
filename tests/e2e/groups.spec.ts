import { test, expect, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import fs from "node:fs/promises";
import { emptyProject, measurement, type Markup } from "../../src/model";
import { saveProject, loadProject } from "../../src/project";
async function fixture() {
  const pdf = await PDFDocument.create();
  pdf.addPage([600, 400]);
  const project = emptyProject("groups.pdf");
  project.scales[0] = {
    metersPerPoint: 0.03,
    metersPerPointY: 0.08,
    unit: "m",
    label: "Axes",
  };
  project.markups = [0, 1, 2].map((i): Markup => ({
    id: `m${i}`,
    page: 0,
    kind: "length",
    points: [
      { x: 50 + i * 150, y: 300 - i * 80 },
      { x: 150 + i * 150, y: 300 - i * 80 },
    ],
    color: "#d94841",
    width: 2,
    text: `Length ${i + 1}`,
    author: "Reviewer",
    status: "Open",
    layer: i === 1 ? "Second" : "Review",
    created: "",
    depthMeters: 1,
  }));
  return { project, pdf: await pdf.save() };
}
async function saved(page: Page, path: string) {
  const event = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await (await event).saveAs(path);
  const bytes = await fs.readFile(path);
  return loadProject(
    bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    ) as ArrayBuffer,
  );
}
async function point(page: Page, x: number, y: number) {
  const box = (await page.getByTestId("drawing-surface").boundingBox())!;
  return {
    x: box.x + (x / 600) * box.width,
    y: box.y + ((400 - y) / 400) * box.height,
  };
}
async function drag(
  page: Page,
  from: [number, number],
  to: [number, number],
  cancel = false,
) {
  const a = await point(page, ...from),
    b = await point(page, ...to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  if (cancel) await page.keyboard.press("Escape");
  await page.mouse.up();
}
test("nested groups select and move together, undo atomically, and survive project, clipboard and native PDF roundtrips", async ({
  page,
  context,
}, info) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const input = await fixture();
  await page.goto("/");
  page.on("dialog", (d) => d.accept());
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "groups.ops",
    mimeType: "application/zip",
    buffer: Buffer.from(await saveProject(input.project, input.pdf)),
  });
  const rows = page.locator(".register tbody tr"),
    toolbar = page.locator(".selection-toolbar");
  await expect(rows).toHaveCount(3);
  await rows.nth(0).click();
  await rows.nth(1).click({ modifiers: ["Shift"] });
  await page.getByLabel("Group name", { exact: true }).fill("Inner");
  await page
    .getByRole("button", { name: "Group selection", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Clear selection", exact: true })
    .click();
  await rows.nth(1).click();
  await expect(toolbar).toContainText("2 selected");
  await expect(page.getByTestId("vertex-0")).toHaveCount(0);
  await page.getByLabel("Group name", { exact: true }).fill("Detail");
  await page.getByRole("button", { name: "Rename group", exact: true }).click();
  await rows.nth(2).click({ modifiers: ["Shift"] });
  await page.getByLabel("Group name", { exact: true }).fill("Assembly");
  await page
    .getByRole("button", { name: "Group selection", exact: true })
    .click();
  const grouped = await saved(page, info.outputPath("grouped.ops"));
  expect(
    grouped.project.markups.map((m) => m.groupPath?.map((g) => g.name)),
  ).toEqual([["Assembly", "Detail"], ["Assembly", "Detail"], ["Assembly"]]);
  expect(grouped.pdf).toEqual(input.pdf);
  await page
    .getByRole("button", { name: "Clear selection", exact: true })
    .click();
  await drag(page, [100, 300], [120, 280], true);
  expect(
    (await saved(page, info.outputPath("cancel.ops"))).project.markups,
  ).toEqual(grouped.project.markups);
  await drag(page, [100, 300], [120, 280]);
  await expect(toolbar).toContainText("3 selected");
  const moved = await saved(page, info.outputPath("moved.ops"));
  moved.project.markups.forEach((m, i) => {
    expect(m.points[0].x).toBeCloseTo(
      input.project.markups[i].points[0].x + 20,
    );
    expect(measurement(m)?.value).toBeCloseTo(3);
  });
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  expect(
    (await saved(page, info.outputPath("undo.ops"))).project.markups,
  ).toEqual(grouped.project.markups);
  await page
    .getByLabel("Open PDF or project")
    .setInputFiles(info.outputPath("grouped.ops"));
  await rows.nth(2).click();
  await expect(toolbar).toContainText("3 selected");
  await page.getByRole("button", { name: "Copy", exact: true }).click();
  await expect(page.getByText(/3 markup\(s\) copied/)).toBeVisible();
  await page.getByRole("button", { name: "Paste", exact: true }).click();
  await expect(rows).toHaveCount(6);
  const copied = await saved(page, info.outputPath("copied.ops"));
  expect(copied.project.markups[3].groupPath?.[0].id).not.toBe(
    copied.project.markups[0].groupPath?.[0].id,
  );
  await page
    .getByRole("button", { name: "Delete selection", exact: true })
    .click();
  await expect(rows).toHaveCount(3);
  await rows.nth(0).click();
  await page
    .getByRole("button", { name: "Duplicate selection", exact: true })
    .click();
  await expect(rows).toHaveCount(6);
  const duplicated = await saved(page, info.outputPath("duplicate.ops"));
  expect(duplicated.project.markups[3].groupPath?.[0].id).not.toBe(
    duplicated.project.markups[0].groupPath?.[0].id,
  );
  await page
    .getByRole("button", { name: "Delete selection", exact: true })
    .click();
  await page.getByLabel("PDF export mode").selectOption("annotations");
  const event = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export PDF", exact: true }).click();
  await (await event).saveAs(info.outputPath("groups-native.pdf"));
  await page
    .getByLabel("Open PDF or project")
    .setInputFiles(info.outputPath("groups-native.pdf"));
  await rows.nth(0).click();
  await expect(toolbar).toContainText("3 selected");
  const reopened = await saved(page, info.outputPath("reopened.ops"));
  expect(reopened.project.markups.map((m) => m.groupPath)).toEqual(
    grouped.project.markups.map((m) => m.groupPath),
  );
  await page.screenshot({
    path: info.outputPath("groups.png"),
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Ungroup selection", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Clear selection", exact: true })
    .click();
  await rows.nth(0).click();
  await expect(toolbar).toContainText("2 selected");
  await page
    .getByRole("button", { name: "Ungroup selection", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Clear selection", exact: true })
    .click();
  await rows.nth(0).click();
  await expect(toolbar).toContainText("1 selected");
});
test("enclosure requires the whole group; hidden members block group selection and explicit member editing prunes deleted membership", async ({
  page,
}, info) => {
  const input = await fixture();
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "groups.ops",
    mimeType: "application/zip",
    buffer: Buffer.from(await saveProject(input.project, input.pdf)),
  });
  const rows = page.locator(".register tbody tr"),
    toolbar = page.locator(".selection-toolbar");
  await expect(rows).toHaveCount(3);
  await rows.nth(0).click();
  await rows.nth(1).click({ modifiers: ["Shift"] });
  await page
    .getByRole("button", { name: "Group selection", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Clear selection", exact: true })
    .click();
  await drag(page, [30, 330], [170, 270]);
  await expect(toolbar).toContainText("0 selected");
  await drag(page, [30, 330], [320, 200]);
  await expect(toolbar).toContainText("2 selected");
  await page.getByRole("button", { name: "Layers", exact: true }).click();
  await page.getByRole("checkbox", { name: "Second" }).uncheck();
  await expect(toolbar).toContainText("0 selected");
  await rows.nth(0).click();
  await expect(page.getByRole("alert")).toContainText("Show all group layers");
  await page
    .getByRole("button", { name: "Select sheet markups", exact: true })
    .click();
  await expect(toolbar).toContainText("1 selected");
  await page.getByLabel("Select group members", { exact: true }).check();
  await rows.nth(0).click();
  await expect(page.getByTestId("vertex-0")).toBeVisible();
  await drag(page, [100, 300], [120, 280]);
  const edited = await saved(page, info.outputPath("member.ops"));
  expect(edited.project.markups[1]).toEqual({
    ...input.project.markups[1],
    groupPath: edited.project.markups[0].groupPath,
  });
  await page.keyboard.press("Delete");
  await expect(rows).toHaveCount(2);
  const deleted = await saved(page, info.outputPath("deleted.ops"));
  expect(deleted.project.markups.every((m) => !m.groupPath)).toBe(true);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(rows).toHaveCount(3);
  expect(
    (await saved(page, info.outputPath("restored.ops"))).project.markups,
  ).toEqual(edited.project.markups);
});
