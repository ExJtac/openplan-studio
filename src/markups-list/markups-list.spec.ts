import { test, expect } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import fs from "node:fs/promises";
import { emptyProject, type Markup } from "../model";
import { loadProject, saveProject } from "../project";

const mark = (id: string, extra: Partial<Markup>): Markup => ({
  id,
  page: 0,
  kind: "length",
  points: [
    { x: 100, y: 100 },
    { x: 200, y: 100 },
  ],
  color: "#d94841",
  width: 2,
  text: "",
  author: "Reviewer",
  status: "Open",
  layer: "General",
  created: "2026-12-01",
  depthMeters: 1,
  ...extra,
});

test("the Markups list sorts, chooses columns and sets status for the selection as view state", async ({
  page,
}, info) => {
  const pdf = await PDFDocument.create();
  pdf.addPage([600, 400]);
  pdf.addPage([600, 400]);
  const project = emptyProject("list.pdf");
  project.scales[0] = { metersPerPoint: 0.01, unit: "m", label: "Initial" };
  project.scales[1] = { metersPerPoint: 0.01, unit: "m", label: "Initial" };
  project.markups = [
    mark("a", { text: "Door", author: "Kim", created: "2026-12-03" }),
    mark("b", {
      text: "Wall",
      author: "Ada",
      created: "2026-12-01",
      points: [
        { x: 100, y: 200 },
        { x: 400, y: 200 },
      ],
    }),
    mark("c", { text: "Beam", author: "Kim", page: 1, created: "2026-12-02" }),
  ];
  await page.goto("/");
  await page.evaluate(() =>
    localStorage.removeItem("openplan.markups-list.v1"),
  );
  await page.reload();
  const openProject = async () => {
    await page.getByLabel("Open PDF or project").setInputFiles({
      name: "list.ops",
      mimeType: "application/zip",
      buffer: Buffer.from(await saveProject(project, await pdf.save())),
    });
    await expect(page.getByTestId("drawing-surface")).toBeVisible();
  };
  await openProject();
  const list = page.locator(".register"),
    rows = list.locator("tbody tr"),
    header = (name: string) => list.getByRole("columnheader", { name }),
    comments = () => list.locator('tbody td[data-column="comment"]'),
    undo = page.getByRole("button", { name: "Undo", exact: true });
  await expect(rows).toHaveCount(3);
  // Document order by default; the date column starts hidden.
  await expect(comments()).toHaveText(["Door", "Wall", "Beam"]);
  await expect(list.getByRole("columnheader")).toHaveCount(7);
  await expect(header("DATE")).toHaveCount(0);

  // Headers are buttons, so sorting works from the keyboard and is announced.
  await header("AUTHOR").getByRole("button").focus();
  await page.keyboard.press("Enter");
  await expect(header("AUTHOR")).toHaveAttribute("aria-sort", "ascending");
  await expect(comments()).toHaveText(["Wall", "Door", "Beam"]);
  await page.keyboard.press("Enter");
  await expect(header("AUTHOR")).toHaveAttribute("aria-sort", "descending");
  // Equal authors keep their document order in both directions.
  await expect(comments()).toHaveText(["Door", "Beam", "Wall"]);
  await header("MEASUREMENT").getByRole("button").click();
  await expect(header("AUTHOR")).toHaveAttribute("aria-sort", "none");
  await expect(comments()).toHaveText(["Door", "Beam", "Wall"]);
  await header("MEASUREMENT").getByRole("button").click();
  await expect(comments()).toHaveText(["Wall", "Door", "Beam"]);
  // Sorting is not an edit.
  await expect(undo).toBeDisabled();

  await list.getByText("Columns", { exact: true }).click();
  await list.getByLabel("Show Date column").check();
  await list.getByLabel("Show Layer column").uncheck();
  await expect(header("DATE")).toHaveCount(1);
  await expect(header("LAYER")).toHaveCount(0);
  await expect(list.locator('tbody td[data-column="date"]')).toHaveText([
    "2026-12-01",
    "2026-12-03",
    "2026-12-02",
  ]);
  // Hiding the sorted column returns the list to document order.
  await list.getByLabel("Show Measurement column").uncheck();
  await expect(comments()).toHaveText(["Door", "Wall", "Beam"]);
  await list.getByLabel("Show Measurement column").check();
  await header("DATE").getByRole("button").click();
  await expect(comments()).toHaveText(["Wall", "Beam", "Door"]);
  await expect(undo).toBeDisabled();
  await list.getByText("Columns", { exact: true }).click();

  // One status change covers the whole selection and is one undo step.
  const status = list.getByLabel("Set status of selected markups");
  await expect(status).toBeDisabled();
  await rows.filter({ hasText: "Wall" }).click();
  await rows.filter({ hasText: "Door" }).click({ modifiers: ["Shift"] });
  await expect(list.locator('tbody tr[aria-selected="true"]')).toHaveCount(2);
  await status.selectOption("Accepted");
  await expect(rows.filter({ hasText: "Wall" })).toContainText("Accepted");
  await expect(rows.filter({ hasText: "Door" })).toContainText("Accepted");
  await expect(rows.filter({ hasText: "Beam" })).toContainText("Open");
  await expect(status).toHaveValue("");
  // The edit did not disturb the chosen order.
  await expect(comments()).toHaveText(["Wall", "Beam", "Door"]);
  const event = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  const file = info.outputPath("list.ops");
  await (await event).saveAs(file);
  const saved = await loadProject(
    Uint8Array.from(await fs.readFile(file)).buffer,
  );
  // The project keeps its own markup order and gains only the status edits.
  expect(saved.project.markups.map((m) => [m.id, m.status])).toEqual([
    ["a", "Accepted"],
    ["b", "Accepted"],
    ["c", "Open"],
  ]);
  await undo.click();
  await expect(list.locator(".status-accepted")).toHaveCount(0);
  await expect(undo).toBeDisabled();
  await expect(header("DATE")).toHaveAttribute("aria-sort", "ascending");

  // Columns and sort outlive the page and apply to the next document.
  await page.reload();
  await openProject();
  await expect(header("DATE")).toHaveAttribute("aria-sort", "ascending");
  await expect(header("LAYER")).toHaveCount(0);
  await expect(comments()).toHaveText(["Wall", "Beam", "Door"]);

  // The CSV register follows the list: shown columns, sort order and filter.
  const register = async () => {
    const pending = page.waitForEvent("download");
    await list.getByRole("button", { name: "CSV", exact: true }).click();
    const target = info.outputPath("register.csv");
    await (await pending).saveAs(target);
    return (await fs.readFile(target, "utf8"))
      .split("\r\n")
      .map((line) => line.slice(1, -1).split('","'));
  };
  let csv = await register();
  // Fields keep their fixed order; only the hidden Layer column is left out.
  expect(csv[0]).toEqual([
    "Page",
    "Type",
    "Label / comment",
    "Value",
    "Unit",
    "Author",
    "Status",
    "Created",
    "Subject",
    "Calibration",
    "Quantity status",
    "Curve bound below estimate before rounding (in Unit)",
    "Curve bound above estimate before rounding (in Unit)",
  ]);
  const comment = csv[0].indexOf("Label / comment"),
    value = csv[0].indexOf("Value");
  expect(csv.slice(1).map((row) => row[comment])).toEqual([
    "Wall",
    "Beam",
    "Door",
  ]);
  // Quantities stay numeric and unrounded whatever the list displays.
  expect(Number(csv[1][value])).toBeCloseTo(3, 9);
  expect(csv[1][value + 1]).toBe("m");
  await expect(page.locator(".statusbar")).toContainText(
    "Markups CSV exported: 3 markups, in list order, 1 hidden column left out.",
  );

  await list.getByLabel("Filter markups").fill("kim");
  await expect(comments()).toHaveText(["Beam", "Door"]);
  await list.getByText("Columns", { exact: true }).click();
  await list.getByLabel("Show Measurement column").uncheck();
  await list.getByLabel("Show Type / subject column").uncheck();
  await list.getByText("Columns", { exact: true }).click();
  csv = await register();
  expect(csv).toEqual([
    ["Page", "Label / comment", "Author", "Status", "Created"],
    ["2", "Beam", "Kim", "Open", "2026-12-02"],
    ["1", "Door", "Kim", "Open", "2026-12-03"],
  ]);
  await expect(page.locator(".statusbar")).toContainText(
    "Markups CSV exported: 2 of 3 markups (filtered), in list order, 3 hidden columns left out.",
  );
  await expect(undo).toBeDisabled();
});
