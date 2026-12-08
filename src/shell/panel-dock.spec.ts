import { test, expect, type Page } from "@playwright/test";

const dockKey = "openplan.panel-dock.v1";
const defaults = {
  pages: "left",
  bookmarks: "left",
  layers: "left",
  tools: "left",
  properties: "right",
  markups: "bottom",
};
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
const arrange = async (page: Page) => {
  const menu = await openMenu(page, "View");
  await menu.getByRole("menuitem", { name: "Arrange Panels…" }).click();
  return page.getByRole("dialog", { name: "Arrange panels" });
};
const stored = (page: Page) =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), dockKey);
const start = async (page: Page) => {
  await page.goto("/");
  await page.evaluate((key) => {
    localStorage.removeItem(key);
    localStorage.removeItem("openplan.workspace-profiles.v1");
  }, dockKey);
  await page.reload();
  await openSample(page);
};

test("panels move between sides, share a side, persist, travel with a profile and reset", async ({
  page,
}) => {
  await start(page);
  const app = page.locator(".app:not([hidden])"),
    rail = page.getByRole("toolbar", { name: "Panels" }),
    left = page.locator(".left-panel-content"),
    right = page.locator(".right-panel"),
    bottom = page.locator(".register"),
    status = page.locator(".statusbar");
  const button = (name: string) =>
    rail.getByRole("button", { name, exact: true });
  await expect(button("Layers")).toHaveAttribute("data-dock", "left");
  await expect(right.locator(".dock-body")).toHaveCount(0);

  // Layers joins Properties on the right and shows there at once.
  let dialog = await arrange(page);
  await dialog.getByLabel("Layers position").selectOption("right");
  await expect(status).toContainText("Layers docked right.");
  await expect(
    right.locator('.dock-body[data-panel="layers"] .layer-list'),
  ).toBeVisible();
  await expect(right.locator(".panel-title")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(button("Layers")).toHaveAttribute("aria-pressed", "true");
  await expect(button("Layers")).toHaveAttribute("data-dock", "right");
  await expect(button("Properties panel")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  // The left side keeps showing the first panel still docked to it.
  await expect(button("Sheets")).toHaveAttribute("aria-pressed", "true");

  // On a shared side the buttons switch panels and a repeat click keeps one
  // open; the keyboard chord still collapses and reopens the side.
  await button("Properties panel").click();
  await expect(right.locator(".panel-title")).toBeVisible();
  await expect(right.locator(".layer-list")).toHaveCount(0);
  await button("Properties panel").click();
  await expect(right.locator(".panel-title")).toBeVisible();
  await page.keyboard.press("Alt+KeyP");
  await expect(app).toHaveClass(/hide-right/);
  await page.keyboard.press("Alt+KeyY");
  await expect(app).not.toHaveClass(/hide-right/);
  await expect(right.locator(".layer-list")).toBeVisible();

  // The Markups list keeps working on the left; the emptied bottom closes.
  dialog = await arrange(page);
  await dialog.getByLabel("Markups List position").selectOption("left");
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(app).toHaveClass(/hide-markups/);
  await expect(bottom).toBeHidden();
  await expect(
    page.getByRole("separator", { name: "Resize bottom panel" }),
  ).toBeHidden();
  const list = left.locator('.dock-body[data-panel="markups"]');
  await expect(list.locator(".markups-table")).toBeVisible();
  await page.getByRole("button", { name: "Rectangle", exact: true }).click();
  const surface = (await page.getByTestId("drawing-surface").boundingBox())!;
  await page.mouse.move(surface.x + 120, surface.y + 120);
  await page.mouse.down();
  await page.mouse.move(surface.x + 220, surface.y + 190, { steps: 4 });
  await page.mouse.up();
  await expect(list.locator("tbody tr")).toHaveCount(1);
  // Arranging panels is not a document edit: Undo removes only the markup.
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(list.locator("tbody tr")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Undo", exact: true }),
  ).toBeDisabled();
  expect(await stored(page)).toEqual({
    ...defaults,
    layers: "right",
    markups: "left",
  });

  // A profile keeps the arrangement.
  let menu = await openMenu(page, "Window");
  await menu.getByRole("menuitem", { name: "Workspace Profiles…" }).click();
  const profiles = page.getByRole("dialog", { name: "Workspace profiles" });
  await profiles.getByLabel("Profile name").fill("Docked");
  await page.keyboard.press("Enter");
  await expect(profiles.getByRole("status")).toHaveText(
    "Profile “Docked” saved.",
  );
  await profiles.getByRole("button", { name: "Close" }).click();

  // The arrangement outlives the page; Reset restores every default side.
  await page.reload();
  await openSample(page);
  await expect(button("Layers")).toHaveAttribute("data-dock", "right");
  await expect(button("Markups list")).toHaveAttribute("data-dock", "left");
  dialog = await arrange(page);
  await dialog.getByRole("button", { name: "Reset to default" }).click();
  await expect(
    dialog.getByRole("button", { name: "Reset to default" }),
  ).toBeDisabled();
  await expect(dialog.getByLabel("Layers position")).toHaveValue("left");
  await dialog.getByRole("button", { name: "Close" }).click();
  expect(await stored(page)).toEqual(defaults);
  await expect(app).not.toHaveClass(/hide-markups/);
  await expect(bottom.locator(".markups-table")).toBeVisible();
  await expect(right.locator(".panel-title")).toBeVisible();
  await expect(page.locator(".dock-body")).toHaveCount(0);

  menu = await openMenu(page, "Window");
  await menu.getByRole("menuitem", { name: "Apply Profile: Docked" }).click();
  await expect(button("Layers")).toHaveAttribute("data-dock", "right");
  await expect(list.locator(".markups-table")).toBeVisible();
  expect(await stored(page)).toEqual({
    ...defaults,
    layers: "right",
    markups: "left",
  });
});

test("dragging a panel button onto a window edge docks the panel there", async ({
  page,
}) => {
  await start(page);
  const rail = page.getByRole("toolbar", { name: "Panels" }),
    tools = rail.getByRole("button", { name: "Tools", exact: true }),
    zone = (side: string) =>
      page.getByRole("button", { name: `Dock Tool Chest ${side}` }),
    documents = page
      .getByRole("tablist", { name: "Open documents" })
      .getByRole("tab");
  await expect(zone("bottom")).toHaveCount(0);

  // A drag that ends away from every zone changes nothing.
  await tools.hover();
  await page.mouse.down();
  await page.mouse.move(400, 300, { steps: 6 });
  await expect(zone("left")).toHaveAttribute("data-current", "true");
  await expect(zone("right")).toBeVisible();
  await page.mouse.up();
  await expect(zone("bottom")).toHaveCount(0);
  await expect(tools).toHaveAttribute("data-dock", "left");

  await tools.hover();
  await page.mouse.down();
  await page.mouse.move(400, 300, { steps: 6 });
  await zone("bottom").hover();
  await page.mouse.up();
  await expect(zone("bottom")).toHaveCount(0);
  await expect(tools).toHaveAttribute("data-dock", "bottom");
  await expect(tools).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.locator('.register .dock-body[data-panel="tools"]'),
  ).toBeVisible();
  await expect(page.locator(".register .markups-table")).toHaveCount(0);
  await expect(page.locator(".statusbar")).toContainText(
    "Tool Chest docked bottom.",
  );
  // A panel drag is never taken for a dropped file.
  await expect(documents).toHaveCount(1);
  expect(await stored(page)).toEqual({ ...defaults, tools: "bottom" });

  // The Markups list shares the bottom and returns from its own button.
  await rail.getByRole("button", { name: "Markups list" }).click();
  await expect(page.locator(".register .markups-table")).toBeVisible();
});
