import { test, expect, type Page } from "@playwright/test";

const keys = [
  "openplan.workspace-profiles.v1",
  "openplan.panel-sizes.v1",
  "openplan.markups-list.v1",
];
const openSample = async (page: Page) => {
  await page.getByRole("button", { name: "Open sample drawing" }).click();
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
};
const openMenu = async (page: Page, name: string) => {
  await page
    .getByRole("menubar", { name: "Application menu" })
    .getByRole("menuitem", { name, exact: true })
    .click();
  return page.getByRole("menu", { name, exact: true });
};
const width = (page: Page, selector: string) =>
  page.locator(selector).evaluate((el) => el.getBoundingClientRect().width);

test("Window menu switches documents and opens side-by-side review", async ({
  page,
}) => {
  await page.goto("/");
  await openSample(page);
  let menu = await openMenu(page, "Window");
  await expect(
    menu.getByRole("menuitemcheckbox", { name: "1 North House — A-101.pdf" }),
  ).toHaveAttribute("aria-checked", "true");
  // One open document has nothing to switch to.
  await expect(
    menu.getByRole("menuitem", { name: "Next Document" }),
  ).toHaveAttribute("aria-disabled", "true");
  await menu.getByRole("menuitem", { name: "New Document Tab" }).click();
  const tabs = page.getByRole("tablist", { name: "Open documents" });
  await expect(tabs.getByRole("tab")).toHaveCount(2);
  await expect(tabs.getByRole("tab").nth(1)).toHaveAttribute(
    "aria-selected",
    "true",
  );

  menu = await openMenu(page, "Window");
  await expect(
    menu.getByRole("menuitemcheckbox", { name: "2 Drawing desk" }),
  ).toHaveAttribute("aria-checked", "true");
  // An empty desk has no document to review.
  await expect(
    menu.getByRole("menuitem", { name: "Review Side by Side" }),
  ).toHaveAttribute("aria-disabled", "true");
  await menu
    .getByRole("menuitemcheckbox", { name: "1 North House — A-101.pdf" })
    .click();
  await expect(tabs.getByRole("tab").nth(0)).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByTestId("drawing-surface")).toBeVisible();

  menu = await openMenu(page, "Window");
  await menu.getByRole("menuitem", { name: "Previous Document" }).click();
  await expect(tabs.getByRole("tab").nth(1)).toHaveAttribute(
    "aria-selected",
    "true",
  );
  menu = await openMenu(page, "Window");
  await menu.getByRole("menuitem", { name: "Next Document" }).click();
  await expect(tabs.getByRole("tab").nth(0)).toHaveAttribute(
    "aria-selected",
    "true",
  );

  menu = await openMenu(page, "Window");
  await menu.getByRole("menuitem", { name: "Review Side by Side" }).click();
  const close = page.getByRole("button", { name: "Close side-by-side review" });
  await expect(close).toBeVisible();
  await close.click();
  await expect(close).toHaveCount(0);
});

test("Batch menu opens the existing batch crop and automatic link reviews", async ({
  page,
}) => {
  await page.goto("/");
  let menu = await openMenu(page, "Batch");
  // Nothing to batch before a document is open.
  for (const name of ["Crop All Sheets…", "Automatic Links…"])
    await expect(menu.getByRole("menuitem", { name })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  await expect(menu.getByRole("menuitem")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await openSample(page);

  menu = await openMenu(page, "Batch");
  await menu.getByRole("menuitem", { name: "Crop All Sheets…" }).click();
  const crop = page.getByRole("dialog", { name: "Crop selected sheets" });
  await expect(crop).toBeVisible();
  await expect(crop.getByRole("heading", { level: 2 })).toHaveText(
    "Crop 2 selected sheets",
  );
  await crop.getByRole("button", { name: "Close batch crop" }).click();
  await expect(crop).toHaveCount(0);

  menu = await openMenu(page, "Batch");
  await menu.getByRole("menuitem", { name: "Automatic Links…" }).click();
  await expect(
    page.getByRole("dialog", { name: "Automatic PDF links" }),
  ).toBeVisible();
});

test("Help opens the keyboard shortcut reference and Escape closes it", async ({
  page,
}) => {
  await page.goto("/");
  const menu = await openMenu(page, "Help");
  await menu.getByRole("menuitem", { name: "Keyboard Shortcuts…" }).click();
  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(dialog.getByText("Fit width")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("a workspace profile saves, restores, persists and deletes a layout", async ({
  page,
}) => {
  await page.goto("/");
  await page.evaluate((list) => {
    for (const key of list) localStorage.removeItem(key);
  }, keys);
  await page.reload();
  await openSample(page);
  const app = page.locator(".app:not([hidden])"),
    list = page.locator(".register"),
    left = page.getByRole("separator", { name: "Resize left panel" });

  // Arrange a layout: wider left panel on Layers, no Properties, other columns.
  await left.focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Alt+KeyY");
  await page.keyboard.press("Alt+KeyP");
  await list.getByText("Columns", { exact: true }).click();
  await list.getByLabel("Show Date column").check();
  await list.getByLabel("Show Author column").uncheck();
  await list.getByText("Columns", { exact: true }).click();
  await list
    .getByRole("columnheader", { name: "PAGE" })
    .getByRole("button")
    .click();
  expect(await width(page, ".left-panel-content")).toBe(229);
  await expect(app).toHaveClass(/hide-right/);

  let menu = await openMenu(page, "Window");
  await menu.getByRole("menuitem", { name: "Workspace Profiles…" }).click();
  const dialog = page.getByRole("dialog", { name: "Workspace profiles" });
  await expect(dialog.getByText("No saved profiles yet.")).toBeVisible();
  const name = dialog.getByLabel("Profile name");
  await expect(name).toBeFocused();
  await dialog.getByRole("button", { name: "Save current layout" }).click();
  await expect(dialog.getByRole("alert")).toHaveText(
    "Enter a name for the profile.",
  );
  await name.fill("  Take   off ");
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("status")).toHaveText(
    "Profile “Take off” saved.",
  );
  await expect(
    dialog.getByRole("list", { name: "Saved profiles" }).getByRole("listitem"),
  ).toHaveText(["Take offApplyDelete"]);
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toHaveCount(0);

  // Change everything the profile keeps.
  await left.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Alt+KeyP");
  await page.keyboard.press("Alt+KeyT");
  await page.keyboard.press("F8");
  await list.getByText("Columns", { exact: true }).click();
  await list.getByLabel("Show Date column").uncheck();
  await list.getByLabel("Show Author column").check();
  await list.getByText("Columns", { exact: true }).click();
  expect(await width(page, ".left-panel-content")).toBe(197);
  await expect(app).not.toHaveClass(/hide-right/);
  await expect(app).toHaveClass(/hide-status/);

  const restored = async () => {
    await expect(app).toHaveClass(/hide-right/);
    await expect(app).not.toHaveClass(/hide-status/);
    expect(await width(page, ".left-panel-content")).toBe(229);
    await expect(
      page
        .getByRole("toolbar", { name: "Panels" })
        .getByRole("button", { name: "Layers" }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(list.getByRole("columnheader", { name: "DATE" })).toHaveCount(
      1,
    );
    await expect(
      list.getByRole("columnheader", { name: "AUTHOR" }),
    ).toHaveCount(0);
    await expect(
      list.getByRole("columnheader", { name: "PAGE" }),
    ).toHaveAttribute("aria-sort", "ascending");
  };
  menu = await openMenu(page, "Window");
  await menu.getByRole("menuitem", { name: "Apply Profile: Take off" }).click();
  await restored();
  // Applying a layout is not a document edit.
  await expect(
    page.getByRole("button", { name: "Undo", exact: true }),
  ).toBeDisabled();

  // The profile outlives the page and applies to the next document.
  await page.evaluate(() => {
    localStorage.removeItem("openplan.panel-sizes.v1");
    localStorage.removeItem("openplan.markups-list.v1");
  });
  await page.reload();
  await openSample(page);
  expect(await width(page, ".left-panel-content")).toBe(197);
  menu = await openMenu(page, "Window");
  await menu.getByRole("menuitem", { name: "Workspace Profiles…" }).click();
  await dialog.getByRole("button", { name: "Apply Take off" }).click();
  await expect(dialog).toHaveCount(0);
  await restored();

  menu = await openMenu(page, "Window");
  await menu.getByRole("menuitem", { name: "Workspace Profiles…" }).click();
  await dialog.getByRole("button", { name: "Delete Take off" }).click();
  await expect(dialog.getByRole("status")).toHaveText(
    "Profile “Take off” deleted.",
  );
  await dialog.getByRole("button", { name: "Close" }).click();
  menu = await openMenu(page, "Window");
  await expect(
    menu.getByRole("menuitem", { name: /Apply Profile/ }),
  ).toHaveCount(0);
  expect(
    await page.evaluate(() =>
      localStorage.getItem("openplan.workspace-profiles.v1"),
    ),
  ).toBe("[]");
});
