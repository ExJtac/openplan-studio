import { test, expect, type Page, type TestInfo } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import fs from "node:fs/promises";
import { navigationFixture } from "./navigation-fixture";
import { readBookmarks } from "../bookmarks";
import { readPageLinks } from "./targets";
import { loadProject } from "../project";
const dialog = (page: Page) =>
  page.getByRole("dialog", { name: "Edit PDF navigation" });
async function open(page: Page, rotation = 0, unit = 1) {
  const source = (await navigationFixture(rotation, unit)).bytes;
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "Editing.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(source),
  });
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  return source;
}
async function bookmarks(page: Page) {
  await page.getByRole("button", { name: "Bookmarks", exact: true }).click();
  await page
    .getByRole("button", { name: "Edit bookmarks", exact: true })
    .click();
  await expect(dialog(page)).toBeVisible();
}
async function apply(
  page: Page,
  kind: "bookmark" | "link" | "named destination",
) {
  await dialog(page)
    .getByRole("button", { name: `Apply ${kind}`, exact: true })
    .click();
  await expect(dialog(page)).toBeHidden();
  await expect(page.locator(".statusbar")).toContainText("Unsaved changes");
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
}
async function save(page: Page, info: TestInfo, name: string) {
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  const path = info.outputPath(name);
  await (await downloading).saveAs(path);
  return {
    path,
    snapshot: await loadProject(
      Uint8Array.from(await fs.readFile(path)).buffer,
    ),
  };
}

test("bookmark creation, hierarchy editing, retargeting, delete/undo, project reopening and both PDF exports preserve originals", async ({
  page,
}, info) => {
  const original = await open(page);
  await bookmarks(page);
  await dialog(page)
    .getByLabel("Bookmark title", { exact: true })
    .fill("Detail Ω");
  await dialog(page).getByLabel("Bold", { exact: true }).check();
  await dialog(page).getByLabel("Italic", { exact: true }).check();
  await dialog(page).getByLabel("Custom bookmark color").check();
  await dialog(page)
    .getByLabel("Bookmark color", { exact: true })
    .fill("#1e6699");
  await dialog(page).getByLabel("Destination action").selectOption("page");
  await dialog(page)
    .getByRole("combobox", { name: "Destination view", exact: true })
    .selectOption("FitR");
  for (const [edge, value] of Object.entries({
    left: 300,
    bottom: 300,
    right: 600,
    top: 550,
  }))
    await dialog(page)
      .getByLabel(`Destination ${edge}`, { exact: true })
      .fill(String(value));
  await apply(page, "bookmark");
  await expect(
    page.getByRole("button", { name: "Bookmark: Detail Ω", exact: true }),
  ).toBeVisible();
  const styledBookmark = page
    .getByRole("button", { name: "Bookmark: Detail Ω", exact: true })
    .locator("span");
  await expect(styledBookmark).toHaveCSS("font-weight", "700");
  await expect(styledBookmark).toHaveCSS("font-style", "italic");
  await expect(styledBookmark).toHaveCSS("color", "rgb(30, 102, 153)");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(
    page.getByRole("button", {
      name: "Bookmark: Position and zoom",
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Bookmark: Detail Ω", exact: true }),
  ).toBeVisible();
  await bookmarks(page);
  await dialog(page)
    .getByRole("button", { name: "New bookmark", exact: true })
    .click();
  await dialog(page).getByLabel("Bookmark title").fill("Drawing set");
  await dialog(page).getByLabel("Destination action").selectOption("group");
  await dialog(page).getByLabel("Sibling position").fill("1");
  await apply(page, "bookmark");
  await bookmarks(page);
  await dialog(page)
    .getByRole("button", { name: "Detail Ω", exact: true })
    .click();
  await dialog(page)
    .getByLabel("Parent bookmark")
    .selectOption({ label: "Drawing set" });
  await apply(page, "bookmark");
  await expect(
    page.getByRole("button", { name: "Collapse Drawing set", exact: true }),
  ).toBeVisible();
  await bookmarks(page);
  await dialog(page)
    .getByRole("button", { name: "Drawing set", exact: true })
    .click();
  await dialog(page)
    .getByRole("button", { name: "Delete bookmark…", exact: true })
    .click();
  await dialog(page)
    .getByRole("button", { name: "Confirm delete", exact: true })
    .click();
  await expect(dialog(page)).toBeHidden();
  await expect(
    page.getByRole("button", { name: "Bookmark: Detail Ω", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Bookmark: Detail Ω", exact: true }),
  ).toBeVisible();
  const saved = await save(page, info, "bookmarks.ops");
  expect(Object.values(saved.snapshot.originals)).toEqual([original]);
  const entries = readBookmarks(
    await PDFDocument.load(saved.snapshot.pdf),
  ).entries;
  expect(entries.slice(0, 2)).toMatchObject([
    { title: "Drawing set", parent: null },
    {
      title: "Detail Ω",
      parent: 0,
      style: {
        bold: true,
        italic: true,
        color: [30 / 255, 102 / 255, 153 / 255],
      },
      target: {
        page: 1,
        view: { kind: "FitR", left: 300, bottom: 300, right: 600, top: 550 },
      },
    },
  ]);
  for (const mode of ["annotations", "flattened"]) {
    await page.getByLabel("PDF export mode").selectOption(mode);
    const downloading = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export PDF", exact: true }).click();
    const path = info.outputPath(`bookmarks-${mode}.pdf`);
    await (await downloading).saveAs(path);
    const bytes = Uint8Array.from(await fs.readFile(path));
    expect(readBookmarks(await PDFDocument.load(bytes)).entries).toEqual(
      entries,
    );
    const reader = getDocument({ data: bytes });
    try {
      const outline = await (await reader.promise).getOutline();
      const item = outline![0].items[0];
      expect(item).toMatchObject({
        title: "Detail Ω",
        bold: true,
        italic: true,
      });
      expect([...item.color]).toEqual([30, 102, 153]);
    } finally {
      await reader.destroy();
    }
  }
  await page.getByLabel("Open PDF or project").setInputFiles(saved.path);
  await page.getByRole("button", { name: "Bookmarks", exact: true }).click();
  await page
    .getByRole("button", { name: "Bookmark: Detail Ω", exact: true })
    .click();
  await expect(page.getByTestId("drawing-surface")).toHaveAttribute(
    "data-source-page",
    "2",
  );
  await expect(page.locator(".statusbar")).toContainText("Project up to date");
  await bookmarks(page);
  await page.setViewportSize({ width: 980, height: 700 });
  await page.screenshot({ path: info.outputPath("bookmark-editor.png") });
  await dialog(page)
    .getByRole("button", { name: "Close", exact: true })
    .click();
});

test("drawn link hotspots follow crop/rotation/UserUnit, can be retargeted/resized/deleted and survive project/PDF roundtrips", async ({
  page,
}, info) => {
  const original = await open(page, 90, 1.5);
  await page
    .getByRole("link", { name: "PDF link: Detail callout", exact: true })
    .click();
  await expect(page.getByTestId("drawing-surface")).toHaveAttribute(
    "data-source-page",
    "2",
  );
  await page.getByRole("button", { name: "Fit page", exact: true }).click();
  await expect(page.locator(".statusbar")).not.toContainText(
    "Opening PDF destination",
  );
  await page
    .getByRole("button", { name: "Draw PDF link", exact: true })
    .click();
  const drawing = page.getByLabel("Draw PDF link rectangle"),
    box = (await drawing.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5, {
    steps: 4,
  });
  await page.mouse.up();
  await expect(dialog(page)).toBeVisible();
  await dialog(page).getByLabel("Link label").fill("Index return Ω");
  await dialog(page).getByLabel("Destination sheet").selectOption("0");
  await dialog(page)
    .getByRole("combobox", { name: "Destination view", exact: true })
    .selectOption("Fit");
  await apply(page, "link");
  const saved = await save(page, info, "drawn-link.ops");
  const link = readPageLinks(
    await PDFDocument.load(saved.snapshot.pdf),
    1,
  ).links.find((l) => l.label === "Index return Ω")!;
  // Display-space quarter-page rectangle maps back to the cropped, rotated PDF.
  for (const [actual, expected] of link.rect.map((v, i) => [
    v,
    [260, 200, 500, 380][i],
  ]))
    expect(Math.abs(actual - expected)).toBeLessThan(3);
  expect(link.target).toEqual({ kind: "page", page: 0, view: { kind: "Fit" } });
  expect(Object.values(saved.snapshot.originals)).toEqual([original]);
  await page
    .getByRole("link", { name: "PDF link: Index return Ω", exact: true })
    .click();
  await expect(page.getByTestId("drawing-surface")).toHaveAttribute(
    "data-source-page",
    "1",
  );
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await page
    .getByRole("button", { name: "Edit PDF links", exact: true })
    .click();
  await dialog(page)
    .getByRole("button", { name: "Index return Ω", exact: true })
    .click();
  await dialog(page).getByLabel("Link label").fill("Resized return");
  await dialog(page).getByLabel("Replace hotspot with rectangle").check();
  for (const [edge, value] of Object.entries({
    left: 200,
    bottom: 200,
    right: 400,
    top: 350,
  }))
    await dialog(page).getByLabel(`Hotspot ${edge}`).fill(String(value));
  await apply(page, "link");
  for (const mode of ["annotations", "flattened"]) {
    await page.getByLabel("PDF export mode").selectOption(mode);
    const downloading = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export PDF", exact: true }).click();
    const path = info.outputPath(`links-${mode}.pdf`);
    await (await downloading).saveAs(path);
    expect(
      readPageLinks(
        await PDFDocument.load(await fs.readFile(path)),
        1,
      ).links.find((l) => l.label === "Resized return"),
    ).toMatchObject({ rect: [200, 200, 400, 350], target: { page: 0 } });
  }
  await page
    .getByRole("button", { name: "Edit PDF links", exact: true })
    .click();
  await dialog(page)
    .getByRole("button", { name: "Resized return", exact: true })
    .click();
  await page.screenshot({ path: info.outputPath("link-editor.png") });
  await dialog(page)
    .getByRole("button", { name: "Delete link…", exact: true })
    .click();
  await dialog(page)
    .getByRole("button", { name: "Confirm delete", exact: true })
    .click();
  await expect(dialog(page)).toBeHidden();
  await expect(
    page.getByRole("link", { name: "PDF link: Resized return", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(
    page.getByRole("link", { name: "PDF link: Resized return", exact: true }),
  ).toBeVisible();
  await page.getByLabel("Open PDF or project").setInputFiles(saved.path);
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await expect(
    page.getByRole("link", { name: "PDF link: Index return Ω", exact: true }),
  ).toBeVisible();
});

test("canceled drafts and invalid destinations preserve source, while text editing and Escape stay inside the navigation editor", async ({
  page,
}, info) => {
  const original = await open(page);
  await bookmarks(page);
  await dialog(page).getByLabel("Bookmark title").fill("Discarded");
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();
  await expect(page.locator(".statusbar")).toContainText("Project up to date");
  await page
    .getByRole("button", { name: "Draw PDF link", exact: true })
    .click();
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Draw PDF link rectangle")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Edit PDF links", exact: true })
    .click();
  await dialog(page).getByLabel("Destination action").selectOption("page");
  await dialog(page)
    .getByRole("combobox", { name: "Destination view", exact: true })
    .selectOption("FitR");
  for (const [edge, value] of Object.entries({
    left: 100,
    bottom: 0,
    right: 0,
    top: 10,
  }))
    await dialog(page)
      .getByLabel(`Destination ${edge}`, { exact: true })
      .fill(String(value));
  await dialog(page)
    .getByRole("button", { name: "Apply link", exact: true })
    .click();
  await expect(dialog(page).getByRole("alert")).toContainText(
    "valid destination",
  );
  await dialog(page)
    .getByRole("button", { name: "Close", exact: true })
    .click();
  const saved = await save(page, info, "unchanged.ops");
  expect(saved.snapshot.pdf).toEqual(original);
  expect(saved.snapshot.project.sourceDocuments).toBeUndefined();
  expect(saved.snapshot.project.markups).toEqual([]);
});

test("drag stages sibling and hierarchy changes with cancellation and cycle protection", async ({
  page,
}, info) => {
  await open(page);
  await bookmarks(page);
  const editor = dialog(page);
  const positionAndZoom = editor.getByRole("button", {
    name: "Position and zoom",
    exact: true,
  });
  const index = editor.getByRole("button", { name: "Index", exact: true });
  await index.dragTo(positionAndZoom, { targetPosition: { x: 60, y: 2 } });
  await expect(editor.getByLabel("Sibling position")).toHaveValue("1");
  await expect(editor.getByRole("status")).toContainText(
    "Bookmark move staged",
  );
  await page.keyboard.press("Escape");
  await expect(editor).toBeHidden();
  await expect(page.locator(".statusbar")).toContainText("Project up to date");

  await bookmarks(page);
  await index.dragTo(positionAndZoom);
  await expect(
    editor.getByLabel("Parent bookmark").locator("option:checked"),
  ).toHaveText("Position and zoom");
  await apply(page, "bookmark");
  await expect(
    page.getByRole("button", { name: "Collapse Position and zoom" }),
  ).toBeVisible();

  await bookmarks(page);
  await positionAndZoom.dragTo(index);
  await expect(editor.getByRole("status")).toHaveCount(0);
  await expect(editor.getByLabel("Parent bookmark")).toHaveValue("root");
  await index.dragTo(positionAndZoom, { targetPosition: { x: 60, y: 2 } });
  await apply(page, "bookmark");
  const saved = await save(page, info, "dragged-bookmarks.ops");
  expect(
    readBookmarks(await PDFDocument.load(saved.snapshot.pdf)).entries.slice(
      0,
      2,
    ),
  ).toMatchObject([
    { title: "Index", parent: null },
    { title: "Position and zoom", parent: null },
  ]);
});

test("create, bind, rename and retarget a native named destination, then delete and undo", async ({
  page,
}, info) => {
  const original = await open(page);
  const editor = dialog(page);
  const namedTab = editor.getByRole("button", {
    name: "Named destinations",
    exact: true,
  });
  const openNamed = async () => {
    await page
      .getByRole("button", { name: "Edit PDF links", exact: true })
      .click();
    await namedTab.click();
  };
  const link = page.getByRole("link", {
    name: "PDF link: Detail callout",
    exact: true,
  });
  await openNamed();
  await editor
    .getByRole("button", { name: "New named destination", exact: true })
    .click();
  await editor.getByLabel("Destination name", { exact: true }).fill("Review Ω");
  await editor.getByLabel("Destination sheet").selectOption("0");
  await editor
    .getByRole("combobox", { name: "Destination view", exact: true })
    .selectOption("Fit");
  await apply(page, "named destination");

  await page
    .getByRole("button", { name: "Edit PDF links", exact: true })
    .click();
  await editor
    .getByRole("button", { name: "Detail callout", exact: true })
    .click();
  await editor.getByLabel("Destination action").selectOption("named");
  await editor
    .getByRole("combobox", { name: "Named destination", exact: true })
    .selectOption({ label: "Review Ω · Name tree" });
  await apply(page, "link");

  await openNamed();
  await editor.getByRole("button", { name: /^Review Ω/ }).click();
  await editor
    .getByLabel("Destination name", { exact: true })
    .fill("Exhibit Ω");
  await apply(page, "named destination");

  await openNamed();
  await editor.getByRole("button", { name: /^Exhibit Ω/ }).click();
  await editor.getByLabel("Replace destination view").check();
  await editor.getByLabel("Destination sheet").selectOption("1");
  await editor
    .getByRole("combobox", { name: "Destination view", exact: true })
    .selectOption("Fit");
  await apply(page, "named destination");

  await openNamed();
  await editor.getByRole("button", { name: /^Exhibit Ω/ }).click();
  await editor
    .getByRole("button", { name: "Delete named destination…", exact: true })
    .click();
  await expect(editor.getByText("unresolved", { exact: false })).toBeVisible();
  await editor
    .getByRole("button", { name: "Confirm delete", exact: true })
    .click();
  await expect(editor).toBeHidden();
  await expect(link).toHaveAttribute("data-available", "false");
  await expect(link.locator("title")).toContainText(
    "Unresolved local destination",
  );
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(link).toHaveAttribute("data-available", "true");

  const saved = await save(page, info, "named-destination.ops");
  expect(Object.values(saved.snapshot.originals)).toEqual([original]);
  const exportDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export PDF", exact: true }).click();
  const exported = info.outputPath("named-destination.pdf");
  await (await exportDownload).saveAs(exported);
  const reader = getDocument({
    data: Uint8Array.from(await fs.readFile(exported)),
  });
  try {
    const pdf = await reader.promise;
    expect(await pdf.getDestination("Review Ω")).toBeNull();
    expect(await pdf.getDestination("Exhibit Ω")).toEqual([
      (await pdf.getPage(2)).ref,
      { name: "Fit" },
    ]);
    const hotspots = await (await pdf.getPage(1)).getAnnotations();
    expect(hotspots.some((annotation) => annotation.dest === "Exhibit Ω")).toBe(
      true,
    );
  } finally {
    await reader.destroy();
  }
  await page.getByLabel("Open PDF or project").setInputFiles(saved.path);
  await expect(link).toHaveAttribute("data-available", "true");
  await link.click();
  await expect(page.getByTestId("drawing-surface")).toHaveAttribute(
    "data-source-page",
    "2",
  );
});

test("navigation traps focus in deletion review and keeps pending Apply open", async ({
  page,
}) => {
  await page.setViewportSize({ width: 980, height: 672 });
  await open(page);
  await bookmarks(page);
  const editor = dialog(page);
  const opener = page.getByRole("button", {
    name: "Edit bookmarks",
    exact: true,
  });
  const close = editor.getByRole("button", { name: "Close", exact: true });
  await expect(
    editor.getByRole("textbox", { name: "Bookmark title" }),
  ).toBeFocused();
  await editor
    .getByRole("button", { name: "Named destinations", exact: true })
    .click();
  await editor
    .getByRole("button", { name: "Delete named destination…", exact: true })
    .click();
  const keep = editor.getByRole("button", {
    name: "Keep destination",
    exact: true,
  });
  await expect(keep).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(close).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(keep).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(editor).toBeHidden();
  await expect(opener).toBeFocused();

  await opener.click();
  const originalInvoker = await opener.elementHandle();
  await editor
    .getByRole("textbox", { name: "Bookmark title" })
    .fill("Focus restored");
  // Pause a real source-bound edit at its digest boundary so Escape reaches the
  // disabled editor while the operation is still pending.
  await page.evaluate(() => {
    const subtle = crypto.subtle;
    const digest = subtle.digest.bind(subtle);
    let finish!: () => void;
    const gate = new Promise<void>((resolve) => {
      finish = resolve;
    });
    subtle.digest = async (...params) => {
      await gate;
      return digest(...params);
    };
    document.addEventListener(
      "test:release-navigation-digest",
      () => {
        subtle.digest = digest;
        finish();
      },
      { once: true },
    );
  });
  try {
    await editor
      .getByRole("button", { name: "Apply bookmark", exact: true })
      .click();
    await expect(close).toBeDisabled();
    await expect(editor).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(editor).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(editor).toBeFocused();
  } finally {
    await page.evaluate(() =>
      document.dispatchEvent(new Event("test:release-navigation-digest")),
    );
  }
  await expect(editor).toBeHidden();
  await expect(
    page.getByRole("button", { name: "Bookmark: Focus restored", exact: true }),
  ).toBeVisible();
  await expect(opener).toBeFocused();
  expect(
    await originalInvoker!.evaluate(
      (element) => element === document.activeElement,
    ),
  ).toBe(true);
});
