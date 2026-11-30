import { test, expect, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import fs from "node:fs/promises";
import { emptyProject, measurement, type Markup } from "../../src/model";
import { groupMarkups } from "../../src/markup-groups";
import { loadProject, saveProject } from "../../src/project";
import { parseToolLibrary, toolLibraryKey } from "../../src/tool-library";
async function fixture(group = true, target = false) {
  const pdf = await PDFDocument.create();
  pdf.addPage([600, 400]);
  let project = emptyProject(target ? "target.pdf" : "source.pdf");
  project.scales[0] = {
    metersPerPoint: target ? 0.06 : 0.03,
    metersPerPointY: target ? 0.16 : 0.08,
    unit: "m",
    label: target ? "Destination axes" : "Source axes",
  };
  const mark: Markup = {
    id: "a",
    page: 0,
    kind: "length",
    points: [
      { x: 50, y: 300 },
      { x: 150, y: 300 },
    ],
    color: "#d94841",
    width: 3,
    opacity: 0.6,
    dash: [3, 2],
    text: "Original label",
    subject: "Electrical",
    layer: "Review",
    author: "Original author",
    status: "Accepted",
    created: "",
    depthMeters: 1,
  };
  project.markups = target
    ? []
    : group
      ? [
          mark,
          {
            ...mark,
            id: "b",
            kind: "rectangle",
            points: [
              { x: 200, y: 180 },
              { x: 280, y: 230 },
            ],
          },
        ]
      : [mark];
  if (group && !target) project = groupMarkups(project, ["a", "b"], "Assembly");
  return { project, pdf: await pdf.save() };
}
async function open(page: Page, input: Awaited<ReturnType<typeof fixture>>) {
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: input.project.name + ".ops",
    mimeType: "application/zip",
    buffer: Buffer.from(await saveProject(input.project, input.pdf)),
  });
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
}
async function saved(page: Page, path: string) {
  const event = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await (await event).saveAs(path);
  const b = await fs.readFile(path);
  return loadProject(
    b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer,
  );
}
async function clickPoint(page: Page, x: number, y: number) {
  const b = (await page.getByTestId("drawing-surface").boundingBox())!;
  await page.mouse.click(
    b.x + (x / 600) * b.width,
    b.y + ((400 - y) / 400) * b.height,
  );
}
async function drag(page: Page) {
  const b = (await page.getByTestId("drawing-surface").boundingBox())!;
  await page.mouse.move(
    b.x + (100 / 600) * b.width,
    b.y + (150 / 400) * b.height,
  );
  await page.mouse.down();
  await page.mouse.move(
    b.x + (300 / 600) * b.width,
    b.y + (150 / 400) * b.height,
    { steps: 5 },
  );
  await page.mouse.up();
}
test("saved grouped drawings persist in named sets, scale on placement, repeat independently and export/import without replacing existing tools", async ({
  page,
}, info) => {
  page.on("dialog", (d) => d.accept());
  await page.goto("/");
  const source = await fixture();
  await open(page, source);
  const rows = page.locator(".register tbody tr");
  await rows.first().click();
  await page.getByRole("button", { name: "Tools", exact: true }).click();
  await page
    .getByLabel("Tool or set name", { exact: true })
    .fill("Assembly tool");
  await page
    .getByRole("button", { name: "Save selection as tool", exact: true })
    .click();
  await expect(page.getByTestId("saved-tool")).toHaveCount(1);
  await expect(page.getByLabel("Mode for Assembly tool")).toHaveValue(
    "drawing",
  );
  await page
    .getByRole("button", { name: "Use page scale", exact: true })
    .click();
  await expect(
    page.getByLabel("Match drawing scale", { exact: true }),
  ).toBeChecked();
  const exported = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Export library", exact: true })
    .click();
  await (await exported).saveAs(info.outputPath("tools.optools.json"));
  const library = parseToolLibrary(
    await fs.readFile(info.outputPath("tools.optools.json"), "utf8"),
  );
  expect(library.sets[0].tools[0].markups[0].groupPath).toBeDefined();
  await open(page, await fixture(true, true));
  await page.getByRole("button", { name: "Tools", exact: true }).click();
  await page
    .getByRole("button", { name: "Use tool Assembly tool", exact: true })
    .click();
  await clickPoint(page, 250, 250);
  await expect(rows).toHaveCount(2);
  await clickPoint(page, 400, 100);
  await expect(rows).toHaveCount(4);
  const placed = await saved(page, info.outputPath("placed.ops"));
  expect(
    placed.project.markups[0].points[1].x -
      placed.project.markups[0].points[0].x,
  ).toBeCloseTo(50);
  expect(measurement(placed.project.markups[0])?.value).toBeCloseTo(3);
  expect(placed.project.markups[0].groupPath?.[0].id).not.toBe(
    placed.project.markups[2].groupPath?.[0].id,
  );
  await page.keyboard.press("Escape");
  await clickPoint(page, 100, 100);
  await expect(rows).toHaveCount(4);
  await page.getByLabel("Tool or set name", { exact: true }).fill("Details");
  await page.getByRole("button", { name: "New set", exact: true }).click();
  await expect(page.getByTestId("saved-tool")).toHaveCount(0);
  await page
    .getByLabel("Tool set", { exact: true })
    .selectOption({ label: "My tools" });
  await page
    .getByLabel("Copy Assembly tool to set")
    .selectOption({ label: "Details" });
  await page
    .getByLabel("Tool set", { exact: true })
    .selectOption({ label: "Details" });
  await expect(page.getByTestId("saved-tool")).toHaveCount(1);
  await page
    .getByRole("button", { name: "Duplicate tool Assembly tool", exact: true })
    .click();
  await expect(page.getByTestId("saved-tool")).toHaveCount(2);
  await page
    .getByRole("button", { name: "Move Assembly tool copy up", exact: true })
    .click();
  await expect(page.getByTestId("saved-tool").first()).toContainText(
    "Assembly tool copy",
  );
  await page
    .getByLabel("Import tool library")
    .setInputFiles(info.outputPath("tools.optools.json"));
  await expect(page.getByText(/Imported 1 tool set/)).toBeVisible();
  expect(
    await page
      .getByLabel("Tool set", { exact: true })
      .locator("option")
      .count(),
  ).toBe(3);
  await page.reload();
  await page.getByRole("button", { name: "Tools", exact: true }).click();
  expect(
    await page
      .getByLabel("Tool set", { exact: true })
      .locator("option")
      .count(),
  ).toBe(3);
  await expect(page.getByTestId("recent-tool")).toHaveCount(0);
  await open(page, await fixture(true, true));
  await page.getByRole("button", { name: "Tools", exact: true }).click();
  await page.getByLabel("Repeat placement", { exact: true }).uncheck();
  await page
    .getByRole("button", { name: "Use tool Assembly tool", exact: true })
    .click();
  await clickPoint(page, 250, 250);
  await clickPoint(page, 400, 100);
  await expect(rows).toHaveCount(2);
  await page.screenshot({
    path: info.outputPath("tool-library.png"),
    fullPage: true,
  });
});
test("appearance presets use fresh geometry, text, author/status and destination calibration; numeric shortcuts respect text inputs and recent tools can be saved", async ({
  page,
}, info) => {
  page.on("dialog", (d) => d.accept());
  await page.goto("/");
  await open(page, await fixture(false));
  await page.locator(".register tbody tr").first().click();
  await page.getByRole("button", { name: "Tools", exact: true }).click();
  await page
    .getByLabel("Tool or set name", { exact: true })
    .fill("Review length");
  await page
    .getByRole("button", { name: "Save selection as tool", exact: true })
    .click();
  await expect(page.getByLabel("Mode for Review length")).toHaveValue(
    "properties",
  );
  await open(page, await fixture(false, true));
  await page.getByRole("button", { name: "Tools", exact: true }).click();
  await page.getByLabel("Tool or set name", { exact: true }).fill("");
  await page.keyboard.press("1");
  await expect(
    page.getByLabel("Tool or set name", { exact: true }),
  ).toHaveValue("1");
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await page.keyboard.press("1");
  await drag(page);
  await expect(page.locator(".register tbody tr")).toHaveCount(1);
  const result = await saved(page, info.outputPath("appearance.ops")),
    m = result.project.markups[0];
  expect(measurement(m)?.value).toBeCloseTo(12);
  expect(m.text).toBe("");
  expect(m.author).toBe("Reviewer");
  expect(m.status).toBe("Open");
  expect(m.width).toBe(3);
  expect(m.dash).toEqual([3, 2]);
  expect(m.opacity).toBe(0.6);
  expect(m.calibration?.kind).toBe("page");
  await expect(page.getByTestId("recent-tool")).toHaveCount(1);
  await page
    .getByRole("button", { name: "Save recent Electrical", exact: true })
    .click();
  await expect(page.getByTestId("saved-tool")).toHaveCount(2);
  await page
    .getByRole("button", { name: "Duplicate markup", exact: true })
    .click();
  await expect(page.getByTestId("recent-tool")).toHaveCount(2);
  await page
    .getByRole("button", { name: "Clear recent tools", exact: true })
    .click();
  await expect(page.getByTestId("recent-tool")).toHaveCount(0);
});
test("corrupt storage is recoverable, failed writes retain library state, and invalid imports do not alter saved tools", async ({
  page,
}, info) => {
  await page.goto("/");
  await page.evaluate(
    (key) => localStorage.setItem(key, "broken library"),
    toolLibraryKey,
  );
  await page.reload();
  await page.getByRole("button", { name: "Tools", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("not been overwritten");
  const event = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Download stored library", exact: true })
    .click();
  await (await event).saveAs(info.outputPath("recover.json"));
  expect(await fs.readFile(info.outputPath("recover.json"), "utf8")).toBe(
    "broken library",
  );
  page.on("dialog", (d) => d.accept());
  await page.evaluate(() => {
    window.desktop = {
      openExternal: async () => false,
      saveFile: async () => false,
      openFiles: async () => [],
      onDocumentCommand: () => () => {},
      onEditCommand: () => () => {},
      editText: async () => {},
      writeTextClipboard: async () => {},
      writeMarkupClipboard: async () => {},
      readMarkupClipboard: async () => "",
    };
  });
  await page
    .getByRole("button", { name: "Back up and reset library", exact: true })
    .click();
  await page.locator(".busy-shield").waitFor({ state: "hidden" });
  expect(
    await page.evaluate((key) => localStorage.getItem(key), toolLibraryKey),
  ).toBe("broken library");
  await expect(page.getByRole("alert")).toContainText("not been overwritten");
  await page.evaluate(() => {
    delete window.desktop;
  });
  const backup = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Back up and reset library", exact: true })
    .click();
  await (await backup).saveAs(info.outputPath("backup.optools.json"));
  expect(
    await fs.readFile(info.outputPath("backup.optools.json"), "utf8"),
  ).toBe("broken library");
  await expect(
    page.getByRole("button", { name: "New set", exact: true }),
  ).toBeDisabled();
  const before = await page.evaluate(
    (key) => localStorage.getItem(key),
    toolLibraryKey,
  );
  await page.evaluate(() => {
    (window as any).__setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function () {
      throw new Error("Storage full for test");
    };
  });
  await page.getByLabel("Tool or set name", { exact: true }).fill("Unsaved");
  await page.getByRole("button", { name: "New set", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Storage full");
  expect(
    await page
      .getByLabel("Tool set", { exact: true })
      .locator("option")
      .count(),
  ).toBe(1);
  await page.evaluate(() => {
    Storage.prototype.setItem = (window as any).__setItem;
  });
  await page.getByLabel("Import tool library").setInputFiles({
    name: "invalid.optools.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"format":"openplan-tools","version":999,"sets":[]}'),
  });
  await expect(page.getByRole("alert")).toContainText(
    "not a supported OpenPlan tool library",
  );
  expect(
    await page.evaluate((key) => localStorage.getItem(key), toolLibraryKey),
  ).toBe(before);
});

test("Escape stops repeat placement during a pending save without canceling or changing the saved document", async ({
  page,
}) => {
  await page.goto("/");
  const source = await fixture();
  await open(page, source);
  await page.locator(".register tbody tr").first().click();
  await page.getByRole("button", { name: "Tools", exact: true }).click();
  await page
    .getByLabel("Tool or set name", { exact: true })
    .fill("Pending save tool");
  await page
    .getByRole("button", { name: "Save selection as tool", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Use tool Pending save tool", exact: true })
    .click();
  await page.evaluate(() => {
    window.desktop = {
      openExternal: async () => false,
      openFiles: async () => [],
      onDocumentCommand: () => () => {},
      onEditCommand: () => () => {},
      editText: async () => {},
      writeTextClipboard: async () => {},
      writeMarkupClipboard: async () => {},
      readMarkupClipboard: async () => "",
      saveFile: ({ data }) =>
        new Promise<boolean>((resolve) => {
          Reflect.set(window, "savedTestProject", Array.from(data));
          Reflect.set(window, "finishTestSave", () => resolve(true));
        }),
    };
  });
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await expect(page.locator(".busy-shield")).toBeVisible();
  await page.waitForFunction(
    () => typeof Reflect.get(window, "finishTestSave") === "function",
  );
  await page.keyboard.press("Escape");
  await expect(page.locator(".busy-shield")).toBeVisible();
  const archive = await page.evaluate(() => {
    Reflect.get(window, "finishTestSave")();
    return Reflect.get(window, "savedTestProject") as number[];
  });
  await expect(
    page.getByText("Editable project saved", { exact: true }),
  ).toBeVisible();
  const saved = await loadProject(new Uint8Array(archive).buffer);
  expect(saved.project.markups).toEqual(source.project.markups);
  await clickPoint(page, 100, 100);
  await expect(page.locator(".register tbody tr")).toHaveCount(2);
});
