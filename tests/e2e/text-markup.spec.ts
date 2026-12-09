import { test, expect, type Page } from "@playwright/test";
import {
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFDict,
  PDFArray,
  PDFHexString,
  degrees,
  StandardFonts,
} from "pdf-lib";
import { PNG } from "pngjs";
import fs from "node:fs/promises";
import { loadProject } from "../../src/project";
import { textMarkupKinds } from "../../src/text-markup";

async function save(page: Page, path: string) {
  const event = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await (await event).saveAs(path);
  const b = await fs.readFile(path);
  return loadProject(
    b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer,
  );
}
async function exportPDF(page: Page, path: string, mode: string) {
  await page.getByLabel("PDF export mode").selectOption(mode);
  const event = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export PDF", exact: true }).click();
  await (await event).saveAs(path);
  return fs.readFile(path);
}
function colorBounds(bytes: Buffer) {
  const img = PNG.sync.read(bytes);
  let left = img.width,
    top = img.height,
    right = -1,
    bottom = -1,
    count = 0;
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; x++) {
      const i = (y * img.width + x) * 4;
      if (
        img.data[i] > img.data[i + 1] + 18 &&
        img.data[i] > img.data[i + 2] + 18
      ) {
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x);
        bottom = Math.max(bottom, y);
        count++;
      }
    }
  expect(count).toBeGreaterThan(10);
  return { bounds: [left, top, right, bottom], count };
}

test("selected text annotations retain lettering baselines through all page rotations, native appearances, conversion and project reopening", async ({
  page,
}, info) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  const pdf = await PDFDocument.create(),
    font = await pdf.embedFont(StandardFonts.Helvetica);
  const angles = [0, 33, 90, -17];
  for (let i = 0; i < 4; i++) {
    const p = pdf.addPage([500, 400]);
    p.setCropBox(20, 30, 440, 330);
    p.setRotation(degrees(i * 90));
    p.node.set(PDFName.of("UserUnit"), PDFNumber.of(1.5));
    p.drawText("PLAN", {
      x: 140,
      y: 170,
      size: 24,
      font,
      rotate: degrees(angles[i]),
    });
  }
  const source = await pdf.save();
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "text-quads.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(source),
  });
  const before: ReturnType<typeof colorBounds>[] = [];
  const buttons = [
    "Highlight text",
    "Underline text",
    "Strike out text",
    "Squiggle text",
  ];
  for (let i = 0; i < 4; i++) {
    await page
      .getByRole("button", { name: "Select PDF text", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Select page text", exact: true })
      .click();
    await page.getByRole("button", { name: buttons[i], exact: true }).click();
    await expect(page.locator(".register tbody tr")).toHaveCount(i + 1);
    await expect(
      page.getByText("0 characters selected", { exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Select", exact: true }).click();
    before.push(colorBounds(await page.getByTestId("sheet").screenshot()));
    if (i < 3)
      await page
        .getByRole("button", { name: "Next page", exact: true })
        .click();
  }
  const project = await save(page, info.outputPath("text-quads.ops"));
  expect(project.pdf).toEqual(source);
  expect(project.project.version).toBe(25);
  expect(project.project.markups.map((m) => m.kind)).toEqual([
    ...textMarkupKinds,
  ]);
  for (let i = 0; i < 4; i++) {
    const m = project.project.markups[i];
    expect(m.text).toBe("PLAN");
    expect(m.points).toHaveLength(4);
    const dx = m.points[1].x - m.points[0].x,
      dy = m.points[1].y - m.points[0].y;
    expect((Math.atan2(dy, dx) * 180) / Math.PI).toBeCloseTo(angles[i], 2);
    expect(
      Math.abs(Math.hypot(dx, dy) - font.widthOfTextAtSize("PLAN", 24)),
    ).toBeLessThan(0.5);
  }
  const native = await exportPDF(
    page,
    info.outputPath("text-quads-native.pdf"),
    "annotations",
  );
  const exported = await PDFDocument.load(native);
  for (let i = 0; i < 4; i++) {
    const p = exported.getPage(i),
      dict = exported.context.lookup(p.node.Annots()!.get(0), PDFDict);
    expect(dict.lookup(PDFName.of("Subtype"), PDFName).asString()).toBe(
      "/" + ["Highlight", "Underline", "StrikeOut", "Squiggly"][i],
    );
    const qp = dict.lookup(PDFName.of("QuadPoints"), PDFArray),
      rect = dict
        .lookup(PDFName.of("Rect"), PDFArray)
        .asArray()
        .map((n) => (n as PDFNumber).asNumber());
    expect(qp.size()).toBe(8);
    expect(
      JSON.parse(dict.lookup(PDFName.of("OpenPlan"), PDFHexString).decodeText())
        .version,
    ).toBe(18);
    for (let j = 0; j < 4; j++) {
      const x = qp.lookup(j * 2, PDFNumber).asNumber(),
        y = qp.lookup(j * 2 + 1, PDFNumber).asNumber();
      expect(x).toBeGreaterThanOrEqual(rect[0]);
      expect(x).toBeLessThanOrEqual(rect[2]);
      expect(y).toBeGreaterThanOrEqual(rect[1]);
      expect(y).toBeLessThanOrEqual(rect[3]);
    }
    // Render public PDF appearance streams, independently of private editable data.
    dict.delete(PDFName.of("OpenPlan"));
  }
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "foreign-text.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await exported.save()),
  });
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  await expect(page.locator(".register tbody tr")).toHaveCount(0);
  for (let i = 0; i < 4; i++) {
    const after = colorBounds(await page.getByTestId("sheet").screenshot());
    for (let j = 0; j < 4; j++)
      expect(
        Math.abs(before[i].bounds[j] - after.bounds[j]),
      ).toBeLessThanOrEqual(3);
    expect(after.count / before[i].count).toBeGreaterThan(0.7);
    expect(after.count / before[i].count).toBeLessThan(1.3);
    if (i < 3)
      await page
        .getByRole("button", { name: "Next page", exact: true })
        .click();
  }
  await page
    .getByRole("button", { name: "Convert supported markups", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Convert supported annotations", exact: true })
    .click();
  await expect(page.locator(".register tbody tr")).toHaveCount(4);
  const converted = await save(page, info.outputPath("converted-text.ops"));
  expect(converted.project.markups.map((m) => m.kind)).toEqual([
    ...textMarkupKinds,
  ]);
  for (let i = 0; i < 4; i++)
    expect(converted.project.markups[i].points).toEqual(
      project.project.markups[i].points,
    );
  await page
    .getByLabel("Open PDF or project")
    .setInputFiles(info.outputPath("text-quads.ops"));
  await expect(page.locator(".register tbody tr")).toHaveCount(4);
  await exportPDF(page, info.outputPath("text-quads-flat.pdf"), "flattened");
  await page.screenshot({ path: info.outputPath("text-markup-workspace.png") });
  expect(errors).toEqual([]);
});

test("partial multi-line text annotations undo and redo atomically and remain reusable drawings", async ({
  page,
}, info) => {
  const pdf = await PDFDocument.create(),
    font = await pdf.embedFont(StandardFonts.Helvetica),
    bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const p = pdf.addPage([500, 400]);
  p.drawText("ALPHA", { x: 40, y: 300, size: 20, font });
  p.drawText("BETA", { x: 120, y: 300, size: 20, font: bold });
  p.drawText("SECOND LINE", { x: 40, y: 260, size: 20, font });
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "multi-line.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await pdf.save()),
  });
  await page
    .getByRole("button", { name: "Select PDF text", exact: true })
    .click();
  await expect(page.getByTestId("pdf-text-layer")).toContainText("SECOND LINE");
  await page.evaluate(() => {
    const spans = [
      ...document.querySelectorAll('[data-testid="pdf-text-layer"] span'),
    ];
    const first = spans.find((s) => s.textContent === "ALPHA")!.firstChild!,
      last = spans.find((s) => s.textContent === "SECOND LINE")!.firstChild!;
    const range = document.createRange();
    range.setStart(first, 2);
    range.setEnd(last, 6);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
  });
  await page
    .getByRole("button", { name: "Highlight text", exact: true })
    .click();
  await expect(page.locator(".register tbody tr")).toHaveCount(1);
  const modifier = process.platform === "darwin" ? "Meta" : "Control";
  await page.keyboard.press(`${modifier}+z`);
  await expect(page.locator(".register tbody tr")).toHaveCount(0);
  await page.keyboard.press(`${modifier}+Shift+z`);
  await expect(page.locator(".register tbody tr")).toHaveCount(1);
  const result = await save(page, info.outputPath("multi-line.ops"));
  const markup = result.project.markups[0];
  expect(markup.points.length).toBeGreaterThanOrEqual(12);
  expect(markup.text).toMatch(/^PHA\s+BETA\s+SECOND$/);
  expect(
    Math.abs(markup.points[0].x - (40 + font.widthOfTextAtSize("AL", 20))),
  ).toBeLessThan(0.5);
  const q = markup.points.slice(-4);
  expect(
    Math.abs(q[1].x - q[0].x - font.widthOfTextAtSize("SECOND", 20)),
  ).toBeLessThan(0.5);
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await page.locator(".register tbody tr").click();
  await page.getByRole("button", { name: "Tools", exact: true }).click();
  await page
    .getByLabel("Tool or set name", { exact: true })
    .fill("Text review");
  await page
    .getByRole("button", { name: "Save selection as tool", exact: true })
    .click();
  await expect(page.getByLabel("Mode for Text review")).toHaveValue("drawing");
  await expect(
    page
      .getByLabel("Mode for Text review")
      .locator('option[value="properties"]'),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "Use tool Text review", exact: true })
    .click();
  await page
    .getByTestId("drawing-surface")
    .click({ position: { x: 250, y: 220 } });
  await expect(page.locator(".register tbody tr")).toHaveCount(2);
  const placed = await save(page, info.outputPath("multi-line-tool.ops"));
  expect(placed.project.markups[1].points.length).toBe(markup.points.length);
  expect(placed.project.markups[1].id).not.toBe(markup.id);
});

test("copy and annotation permissions are independent and copying-restricted annotations omit text", async ({
  page,
}, info) => {
  const { annotationOnlyPDF, copyOnlyPDF } =
    await import("../fixtures/text-permissions");
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "annotations-only.pdf",
    mimeType: "application/pdf",
    buffer: annotationOnlyPDF,
  });
  await page
    .getByRole("button", { name: "Select PDF text", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Select page text", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Copy selected text", exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "Underline text", exact: true })
    .click();
  const result = await save(page, info.outputPath("permission.ops"));
  expect(result.project.markups[0].text).toBe("");
  expect(result.project.markups[0].points.length).toBeGreaterThanOrEqual(4);
  expect(Buffer.from(result.pdf)).toEqual(annotationOnlyPDF);
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "copy-only.pdf",
    mimeType: "application/pdf",
    buffer: copyOnlyPDF,
  });
  await page
    .getByRole("button", { name: "Select PDF text", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Select page text", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Copy selected text", exact: true }),
  ).toBeEnabled();
  for (const name of [
    "Highlight text",
    "Underline text",
    "Strike out text",
    "Squiggle text",
  ])
    await expect(
      page.getByRole("button", { name, exact: true }),
    ).toBeDisabled();
});

test("opaque native highlights preserve lettering with multiply blending in the workspace and both exports", async ({
  page,
}, info) => {
  const pdf = await PDFDocument.create();
  const p = pdf.addPage([500, 300]);
  p.drawText("BLACK LETTERING", { x: 50, y: 180, size: 24 });
  p.node.addAnnot(
    pdf.context.register(
      pdf.context.obj({
        Type: "Annot",
        Subtype: "Highlight",
        Rect: [45, 175, 310, 205],
        QuadPoints: [45, 205, 310, 205, 45, 175, 310, 175],
        F: 4,
        C: [1, 1, 0],
      }),
    ),
  );
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "opaque-highlight.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await pdf.save()),
  });
  const pixels = async () => {
    const img = PNG.sync.read(await page.getByTestId("sheet").screenshot());
    let dark = 0,
      yellow = 0;
    for (let i = 0; i < img.data.length; i += 4) {
      const [r, g, b] = img.data.subarray(i, i + 3);
      if (r < 60 && g < 60 && b < 60) dark++;
      if (r > 200 && g > 200 && b < 60) yellow++;
    }
    return { dark, yellow };
  };
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  const original = await pixels();
  expect(original.dark).toBeGreaterThan(500);
  expect(original.yellow).toBeGreaterThan(1000);
  await page
    .getByRole("button", { name: "Convert supported markups", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Convert supported annotations", exact: true })
    .click();
  await expect(page.locator(".register tbody tr")).toHaveCount(1);
  await page.getByRole("button", { name: "Select", exact: true }).click();
  const project = await save(page, info.outputPath("opaque-highlight.ops"));
  expect(project.project.markups[0].color).toBe("#ffff00");
  expect(project.project.markups[0].opacity).toBe(1);
  for (const mode of ["workspace", "annotations", "flattened"]) {
    if (mode !== "workspace") {
      await page
        .getByLabel("Open PDF or project")
        .setInputFiles(info.outputPath("opaque-highlight.ops"));
      await expect(page.locator(".register tbody tr")).toHaveCount(1);
      const bytes = await exportPDF(
        page,
        info.outputPath(`opaque-${mode}.pdf`),
        mode,
      );
      const exported = await PDFDocument.load(bytes);
      for (const ref of exported.getPage(0).node.Annots()?.asArray() ?? [])
        exported.context.lookup(ref, PDFDict).delete(PDFName.of("OpenPlan"));
      await page.getByLabel("Open PDF or project").setInputFiles({
        name: `${mode}.pdf`,
        mimeType: "application/pdf",
        buffer: Buffer.from(await exported.save()),
      });
      await expect(page.locator(".register tbody tr")).toHaveCount(0);
    }
    const rendered = await pixels();
    expect(
      rendered.dark / original.dark,
      `${mode} dark lettering`,
    ).toBeGreaterThan(0.85);
    expect(
      rendered.dark / original.dark,
      `${mode} dark lettering`,
    ).toBeLessThan(1.15);
    expect(
      rendered.yellow / original.yellow,
      `${mode} highlight fill`,
    ).toBeGreaterThan(0.85);
    await page
      .getByTestId("sheet")
      .screenshot({ path: info.outputPath(`multiply-${mode}.png`) });
  }
});
