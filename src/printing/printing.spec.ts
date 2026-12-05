import { expect, test } from "@playwright/test";

test("print dialog wraps focus using the selected radio and restores its invoker", async ({
  page,
}) => {
  await page.setViewportSize({ width: 980, height: 672 });
  await page.addInitScript(() => {
    window.desktop = {
      openExternal: async () => false,
      openFiles: async () => [],
      onDocumentCommand: () => () => {},
      onEditCommand: () => () => {},
      editText: async () => {},
      writeTextClipboard: async () => {},
      writeMarkupClipboard: async () => {},
      readMarkupClipboard: async () => "",
      saveFile: async () => false,
      printSheets: () =>
        new Promise((resolve) => {
          document.documentElement.dataset.testPrintReady = "true";
          document.addEventListener(
            "test:release-print",
            () => resolve("cancelled"),
            { once: true },
          );
        }),
    };
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Open sample drawing" }).click();
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  const opener = page.getByRole("button", {
    name: "Print sheets",
    exact: true,
  });
  await opener.click();
  const dialog = page.getByRole("dialog", {
    name: "Print sheets",
    exact: true,
  });
  const current = dialog.getByRole("radio", { name: /^Current sheet/ });
  const selected = dialog.getByRole("radio", {
    name: "Selected sheets",
    exact: true,
  });
  const cancel = dialog.getByRole("button", { name: "Cancel", exact: true });
  const submit = dialog.getByRole("button", {
    name: "Open print dialog",
    exact: true,
  });
  await expect(current).toBeFocused();
  await expect(submit).toBeEnabled();
  await page.keyboard.press("Shift+Tab");
  await expect(submit).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(current).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(selected).toBeFocused();
  await expect(selected).toBeChecked();
  await dialog
    .getByRole("checkbox", { name: "Sheet 1", exact: true })
    .uncheck();
  await expect(submit).toBeDisabled();
  await cancel.focus();
  await page.keyboard.press("Tab");
  await expect(selected).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(cancel).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
  await opener.click();
  await cancel.click();
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();

  await opener.click();
  await submit.click();
  await expect(dialog).toBeHidden();
  await expect(opener).toBeDisabled();
  const newerFocus = page.getByRole("button", {
    name: "Bookmarks",
    exact: true,
  });
  await newerFocus.focus();
  await expect(newerFocus).toBeFocused();
  // Even if the newer target later blurs, the suspended print no longer owns
  // focus when its native bridge finishes.
  await newerFocus.blur();
  await expect(page.locator("html")).toHaveAttribute(
    "data-test-print-ready",
    "true",
  );
  await page.evaluate(() =>
    document.dispatchEvent(new Event("test:release-print")),
  );
  await expect(opener).toBeEnabled();
  await expect(page.locator("body")).toBeFocused();
});
