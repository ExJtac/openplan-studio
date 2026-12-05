import { expect } from "@playwright/test";
import { PDFDocument, PDFName, PDFNumber, degrees } from "pdf-lib";

export async function expectRadialCaptions(page) {
  const surface = page.getByTestId("drawing-surface");
  for (const [kind, caption] of [
    ["radius", "R 10'-0\""],
    ["diameter", "⌀ 20'-0\""],
  ])
    await expect(
      surface.locator(
        `[data-measurement-kind="${kind}"] [data-measurement-caption="total"]`,
      ),
    ).toHaveText(caption);
}

export async function verifyRadialMeasurements(page) {
  const pdf = await PDFDocument.create();
  const sheet = pdf.addPage([360, 320]);
  sheet.setCropBox(20, 30, 250, 220);
  sheet.setRotation(degrees(90));
  sheet.node.set(PDFName.of("UserUnit"), PDFNumber.of(2));
  const original = await pdf.save();
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "directional-dimensions.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(original),
  });
  const surface = page.getByTestId("drawing-surface");
  await expect(surface).toBeVisible();
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await expect(
    page.locator(".view-controls").getByText("100%", { exact: true }),
  ).toBeVisible();
  await expect(surface).toBeVisible();
  await page
    .getByRole("button", { name: "Set drawing scale", exact: true })
    .click();
  const scale = page.getByRole("dialog", { name: "Page scale", exact: true });
  await scale.getByText("Scale presets", { exact: true }).click();
  await scale.getByLabel("Scale preset").selectOption("arch-96");
  await scale.getByLabel("Separate horizontal and vertical scales").check();
  await scale.getByLabel("Vertical scale denominator").fill("192");
  await scale.getByLabel("Length format").selectOption("feet-inches");
  await scale
    .getByRole("button", { name: "Apply to this page", exact: true })
    .click();

  const click = (x, y) => surface.click({ position: { x, y } });
  const move = (x, y) => surface.hover({ position: { x, y } });
  const live = page.getByLabel("Live measurement", { exact: true });
  const rows = page.locator("tbody tr");
  const radius = page.getByRole("button", { name: "Radius", exact: true });
  const escape = await page.evaluateHandle(() => {
    const controller = new AbortController();
    const observed = [];
    const describe = (element) =>
      element instanceof Element
        ? (element.getAttribute("aria-label") ?? element.tagName)
        : null;
    for (const capture of [true, false])
      window.addEventListener(
        "keydown",
        (event) => {
          if (event.key !== "Escape") return;
          observed.push({
            event,
            phase: capture ? "capture" : "bubble",
            trusted: event.isTrusted,
            target: describe(event.target),
            focused: describe(document.activeElement),
            pageFocused: document.hasFocus(),
            dialog: describe(document.querySelector('[role="dialog"]')),
          });
        },
        { capture, signal: controller.signal },
      );
    return {
      finish: () => {
        controller.abort();
        return observed.map(({ event, ...record }) => ({
          ...record,
          prevented: event.defaultPrevented,
        }));
      },
    };
  });
  let escapeEvents;
  try {
    await radius.click();
    await click(80, 90);
    await click(80, 90);
    await expect(live).toContainText("1 placed point(s)");
    await expect(rows).toHaveCount(0);
    await radius.press("Escape");
  } finally {
    escapeEvents = await escape.evaluate((observer) => observer.finish());
    await escape.dispose();
  }
  const delivery = `Escape DOM events: ${JSON.stringify(escapeEvents)}`;
  expect(
    escapeEvents.filter(({ phase, trusted }) => phase === "capture" && trusted),
    delivery,
  ).toHaveLength(1);
  await expect(live, delivery).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Select", exact: true }),
    delivery,
  ).toHaveAttribute("aria-pressed", "true");
  await expect(rows).toHaveCount(0);

  await radius.click();
  await click(80, 90);
  await expect(live).toContainText("Choose an edge point");
  // Physical paper is calibrated at 9 pt/ft horizontally and 4.5 pt/ft vertically.
  await move(152, 117);
  await expect(live).toContainText("Radius: 10'-0\"");
  await click(152, 117);
  await expect(rows).toHaveCount(1);
  await expect(live).toHaveCount(0);

  await page.getByRole("button", { name: "Diameter", exact: true }).click();
  // Keep both dimensions in view in the shorter native desktop window.
  await click(210, 45);
  await expect(live).toContainText("Choose the opposite edge");
  await move(318, 117);
  await expect(live).toContainText("Diameter: 20'-0\"");
  await click(318, 117);
  await expect(rows).toHaveCount(2);
  await expectRadialCaptions(page);

  await page.getByRole("button", { name: "Select", exact: true }).click();
  const diameter = rows.filter({ hasText: "diameter" });
  await diameter.click();
  await expect(page.getByTestId("vertex-1")).toBeVisible();
  await page.getByTestId("vertex-1").hover();
  await page.mouse.down();
  await move(318, 72);
  await page.mouse.up();
  await expect(diameter).not.toContainText("20'-0\"");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(diameter).toContainText("20'-0\"");
  await expectRadialCaptions(page);
  await rows.filter({ hasText: "radius" }).click();
  const rotation = page.getByLabel("Caption rotation (° clockwise)");
  await rotation.fill("31");
  await rotation.press("Enter");
  await expect(
    surface.locator(
      '[data-measurement-kind="radius"] [data-measurement-caption="total"]',
    ),
  ).toHaveAttribute("transform", /^rotate\(3[01]/);
  await page.keyboard.press("Escape");
  return original;
}
