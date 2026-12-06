import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import {
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFStream,
} from "pdf-lib";
import { PNG } from "pngjs";
import { redBounds } from "../../tests/fixtures/image";
import { inspectAnnotations } from "../annotation-data";
import { convertNativeAnnotations } from "../native-import";
import { emptyProject } from "../model";
import { loadProject, saveProject } from "../project";
import { calloutText, expectCallout, verifyCallout } from "./callout-check.mjs";

async function download(page: Page, command: string, path: string) {
  const started = page.waitForEvent("download");
  await page.getByRole("button", { name: command, exact: true }).click();
  await (await started).saveAs(path);
  return fs.readFile(path);
}

async function reopen(page: Page, path: string, tabName: string) {
  await page.getByLabel("Open PDF or project").setInputFiles(path);
  await expect(
    page.getByRole("tab", { name: tabName, exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByText("Document opened locally", { exact: true }),
  ).toBeVisible();
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
}

function textInk(bytes: Buffer, top: number, bottom: number) {
  const { data, width, height } = PNG.sync.read(bytes);
  let pixels = 0;
  for (
    let y = Math.ceil((top * height) / 500);
    y < (bottom * height) / 500;
    y++
  )
    for (let x = Math.ceil((120 * width) / 440); x < (264 * width) / 440; x++) {
      const index = (y * width + x) * 4;
      if (data[index] - Math.max(data[index + 1], data[index + 2]) > 25)
        pixels++;
    }
  return pixels;
}

test("authors, repairs and exports multiline Callouts with matching editable and flattened strokes", async ({
  page,
}, info) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 980, height: 700 });
  await page.goto("/");
  const original = await verifyCallout(
    page,
    (stage) =>
      page.screenshot({
        path: info.outputPath(`callout-${stage}-980x700.png`),
      }),
    true,
  );
  await page.setViewportSize({ width: 1440, height: 1050 });
  const sourceFile = info.outputPath("callout-layout.ops");
  const snapshot = await loadProject(
    Uint8Array.from(await download(page, "Save project", sourceFile)).buffer,
  );
  expect(snapshot.pdf).toEqual(original);
  expect(snapshot.project.version).toBe(21);
  const [callout] = snapshot.project.markups;
  expect(callout).toMatchObject({
    kind: "callout",
    text: calloutText,
    callout: { fontSize: 12, alignment: "right" },
  });
  expect(callout.points.slice(0, 3)).toEqual([
    { x: 69.5, y: 67.5 },
    { x: 45.5, y: 86 },
    { x: 45.5, y: 165 },
  ]);
  expect(callout.points[3].x).toBeGreaterThan(65);
  expect(callout.calibration).toBeUndefined();

  const exactText = calloutText.replaceAll("\n", "\r\n");
  const fixedArchive = info.outputPath("callout-roundtrip.ops");
  const project = {
    ...snapshot.project,
    name: "Callout roundtrip.pdf",
    markups: [{ ...callout, text: exactText, opacity: 0.7 }],
  };
  await fs.writeFile(fixedArchive, await saveProject(project, snapshot.pdf));
  await reopen(page, fixedArchive, "Callout roundtrip.pdf");
  await expectCallout(page);
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  await page.locator("tbody tr").click();
  await page
    .getByRole("button", { name: "Edit callout text", exact: true })
    .press("Enter");
  const dialog = page.getByRole("dialog", {
    name: "Edit callout text",
    exact: true,
  });
  const draft = dialog.getByRole("textbox", {
    name: "Callout text",
    exact: true,
  });
  await expect(draft).toHaveValue(calloutText);
  await draft.evaluate((node: HTMLTextAreaElement) =>
    node.setSelectionRange(node.value.length, node.value.length),
  );
  await page.keyboard.insertText("Z");
  await expect(draft).toHaveValue(`${calloutText}Z`);
  await draft.press(process.platform === "darwin" ? "Meta+z" : "Control+z");
  await expect(draft).toHaveValue(calloutText);
  await dialog
    .getByRole("button", { name: "Apply callout", exact: true })
    .press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(undo).toBeDisabled();
  await page
    .getByRole("button", { name: "Clear selection", exact: true })
    .click();
  const paper = page.getByTestId("sheet");
  const editor = await paper.screenshot({
    path: info.outputPath("callout-editor.png"),
  });
  const bounds = redBounds(editor, 25);
  expect(bounds[2] - bounds[0]).toBeGreaterThan(100);
  const textRows = [
    [56, 76],
    [88, 109],
  ] as const;
  const rowInk = textRows.map(([top, bottom]) => textInk(editor, top, bottom));
  for (const pixels of rowInk) expect(pixels).toBeGreaterThan(30);
  expect(textInk(editor, 76, 88)).toBe(0);

  const mode = page.getByLabel("PDF export mode");
  await mode.selectOption("annotations");
  const annotated = info.outputPath("callout-annotated.pdf");
  const bytes = await download(page, "Export PDF", annotated);
  const stampPdf = await PDFDocument.load(bytes);
  const sheet = stampPdf.getPage(0);
  expect(sheet.getRotation().angle).toBe(90);
  expect(sheet.getCropBox()).toEqual({ x: 20, y: 30, width: 250, height: 220 });
  expect(sheet.node.lookup(PDFName.of("UserUnit"), PDFNumber).asNumber()).toBe(
    2,
  );
  const annots = sheet.node.Annots()!;
  expect(annots.size()).toBe(1);
  const stamp = stampPdf.context.lookup(annots.get(0), PDFDict);
  expect(stamp.lookup(PDFName.of("Subtype"), PDFName).asString()).toBe(
    "/Stamp",
  );
  expect(stamp.lookup(PDFName.of("Name"), PDFName).asString()).toBe(
    "/OpenPlanCallout",
  );
  expect(stamp.lookup(PDFName.of("Contents"), PDFHexString).decodeText()).toBe(
    exactText,
  );
  expect(
    stamp
      .lookup(PDFName.of("AP"), PDFDict)
      .lookup(PDFName.of("N"), PDFStream)
      .getContentsSize(),
  ).toBeGreaterThan(0);
  for (const key of ["IT", "Measure", "CL", "DA", "RD", "RC"])
    expect(stamp.has(PDFName.of(key))).toBe(false);
  const key = PDFName.of("OpenPlan");
  expect(
    JSON.parse(stamp.lookup(key, PDFHexString).decodeText()),
  ).toMatchObject({
    version: 14,
    markup: {
      kind: "callout",
      text: exactText,
      points: callout.points,
      callout: callout.callout,
      calibration: { kind: "imported", scale: null },
    },
  });
  const reopenedStamp = await inspectAnnotations(bytes, "bound.pdf");
  expect(reopenedStamp.project.markups[0]).toMatchObject({
    text: exactText,
    callout: callout.callout,
  });
  stamp.delete(key);
  const unboundPath = info.outputPath("callout-ordinary-stamp.pdf");
  const unbound = await stampPdf.save();
  await fs.writeFile(unboundPath, unbound);
  const foreign = await convertNativeAnnotations(
    unbound,
    emptyProject("foreign.pdf"),
  );
  expect(foreign.coverage).toMatchObject({ editable: 0, preserved: 1 });

  await mode.selectOption("flattened");
  const flatPath = info.outputPath("callout-flattened.pdf");
  const flat = await PDFDocument.load(
    await download(page, "Export PDF", flatPath),
  );
  expect(flat.getPage(0).node.Annots()?.size() ?? 0).toBe(0);
  await reopen(page, annotated, "callout-annotated.pdf");
  await expectCallout(page);
  for (const [path, name] of [
    [unboundPath, "callout-ordinary-stamp.pdf"],
    [flatPath, "callout-flattened.pdf"],
  ]) {
    await reopen(page, path, name);
    await expect(page.locator("tbody tr")).toHaveCount(0);
    const raster = await paper.screenshot({
      path: info.outputPath(`${name}.png`),
    });
    for (const [index, edge] of redBounds(raster, 25).entries())
      expect(Math.abs(edge - bounds[index])).toBeLessThanOrEqual(3);
    for (const [index, [top, bottom]] of textRows.entries()) {
      const ratio = textInk(raster, top, bottom) / rowInk[index];
      expect(ratio).toBeGreaterThan(0.78);
      expect(ratio).toBeLessThan(1.22);
    }
    expect(textInk(raster, 76, 88)).toBe(0);
  }
});

test("recovers a cold Callout font load and keeps unsupported source text intact", async ({
  page,
}, info) => {
  let attempts = 0;
  let releaseRetry = () => {};
  const retryGate = new Promise<void>((resolve) => {
    releaseRetry = resolve;
  });
  await page.route("**/fonts/NotoSansSymbols-Regular.ttf", async (route) => {
    if (++attempts === 1) return route.abort();
    await retryGate;
    return route.continue();
  });
  await page.goto("/");
  const pdf = await PDFDocument.create();
  pdf.addPage([400, 300]);
  pdf.addPage([400, 300]);
  const bytes = await pdf.save();
  const note = {
    id: "ready",
    page: 0,
    kind: "callout" as const,
    points: [
      { x: 30, y: 200 },
      { x: 50, y: 225 },
      { x: 220, y: 225 },
      { x: 50, y: 135 },
    ],
    callout: { fontSize: 12, alignment: "left" as const },
    color: "#d94841",
    width: 2,
    text: calloutText,
    author: "Reviewer",
    status: "Open" as const,
    layer: "General",
    created: "",
    depthMeters: 0,
  };
  const unsupported = {
    ...note,
    id: "unsupported",
    subject: "Room label",
    text: "Room 📏",
    layer: "Draft",
  };
  const project = {
    ...emptyProject("Font recovery.pdf"),
    pageOrder: [0],
    hiddenLayers: ["Draft"],
    markups: [
      note,
      unsupported,
      { ...unsupported, id: "excluded", page: 1, layer: "General" },
    ],
  };
  const input = info.outputPath("font-recovery.ops");
  await fs.writeFile(input, await saveProject(project, bytes));
  await reopen(page, input, "Font recovery.pdf");
  await expect(page.locator("[data-callout-warning]")).toHaveCount(1);
  await page.locator("tbody tr").filter({ hasText: "⌀20" }).click();
  await page
    .getByRole("button", { name: "Edit callout text", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Edit callout text",
    exact: true,
  });
  await expect(
    dialog.getByRole("button", { name: "Apply callout" }),
  ).toBeDisabled();
  try {
    await dialog.getByRole("button", { name: "Retry fonts" }).press("Enter");
    await expect(
      dialog.getByRole("textbox", { name: "Callout text" }),
    ).toBeFocused();
    await expect(
      dialog.getByRole("status").filter({ hasText: "Loading Callout fonts" }),
    ).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: "Apply callout" }),
    ).toBeDisabled();
    await page.keyboard.press("Escape");
    await page.getByLabel("PDF export mode").selectOption("annotations");
    const pending = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export PDF", exact: true }).click();
    await expect(
      page.getByLabel("Exporting PDF…", { exact: true }),
    ).toBeVisible();
    releaseRetry();
    const path = info.outputPath("only-visible.pdf");
    await (await pending).saveAs(path);
    const valid = await PDFDocument.load(await fs.readFile(path));
    expect(valid.getPageCount()).toBe(1);
    expect(valid.getPage(0).node.Annots()?.size()).toBe(1);
  } finally {
    releaseRetry();
  }
  await expectCallout(page);
  expect(attempts).toBe(2);

  const visible = info.outputPath("needs-repair.ops");
  await fs.writeFile(
    visible,
    await saveProject(
      { ...project, name: "Needs repair.pdf", hiddenLayers: [] },
      bytes,
    ),
  );
  await reopen(page, visible, "Needs repair.pdf");
  await expect(page.locator("[data-callout-warning]")).toHaveCount(1);
  await page.getByRole("button", { name: "Export PDF", exact: true }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Room label" }),
  ).toContainText("U+1F4CF");
  const saved = await loadProject(
    Uint8Array.from(
      await download(
        page,
        "Save project",
        info.outputPath("still-repairable.ops"),
      ),
    ).buffer,
  );
  expect(
    saved.project.markups.find((mark) => mark.id === unsupported.id)?.text,
  ).toBe(unsupported.text);
});
