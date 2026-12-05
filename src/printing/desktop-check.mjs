import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { createCanvas, DOMMatrix, ImageData, Path2D } from "@napi-rs/canvas";
import {
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFOperator,
  PDFOperatorNames,
  PDFString,
  degrees,
  rgb,
} from "pdf-lib";
import JSZip from "jszip";

async function printFixture() {
  const source = await PDFDocument.create();
  const cropped = source.addPage([420, 380]);
  cropped.setRotation(degrees(180));
  cropped.node.set(PDFName.of("UserUnit"), PDFNumber.of(2));
  cropped.drawRectangle({
    x: 40,
    y: 50,
    width: 35,
    height: 30,
    color: rgb(1, 0, 0),
  });
  const context = source.context;
  const optionalLayers = [
    {
      name: "ScreenOnly",
      x: 230,
      view: "ON",
      print: "OFF",
      color: rgb(1, 0, 1),
    },
    {
      name: "PrintOnly",
      x: 265,
      view: "OFF",
      print: "ON",
      color: rgb(0, 0, 1),
    },
  ];
  const layerRefs = optionalLayers.map(({ name, view, print }) =>
    context.register(
      context.obj({
        Type: "OCG",
        Name: PDFString.of(name),
        Usage: { View: { ViewState: view }, Print: { PrintState: print } },
      }),
    ),
  );
  source.catalog.set(
    PDFName.of("OCProperties"),
    context.obj({ OCGs: layerRefs, D: { BaseState: "ON", Order: layerRefs } }),
  );
  cropped.node
    .Resources()
    .set(
      PDFName.of("Properties"),
      context.obj(
        Object.fromEntries(
          optionalLayers.map(({ name }, index) => [name, layerRefs[index]]),
        ),
      ),
    );
  for (const { name, x, color } of optionalLayers) {
    cropped.pushOperators(
      PDFOperator.of(PDFOperatorNames.BeginMarkedContentSequence, [
        PDFName.of("OC"),
        PDFName.of(name),
      ]),
    );
    cropped.drawRectangle({ x, y: 54, width: 24, height: 21, color });
    cropped.pushOperators(PDFOperator.of(PDFOperatorNames.EndMarkedContent));
  }
  for (const [x, flags, color] of [
    [120, 4, "0 1 1"],
    [165, 0, "1 1 0"],
  ]) {
    const appearance = context.register(
      context.flateStream(`${color} rg 0 0 24 21 re f`, {
        Type: "XObject",
        Subtype: "Form",
        BBox: [0, 0, 24, 21],
        Resources: {},
      }),
    );
    cropped.node.addAnnot(
      context.register(
        context.obj({
          Type: "Annot",
          Subtype: "Stamp",
          Rect: [x, 54, x + 24, 75],
          P: cropped.ref,
          F: flags,
          AP: { N: appearance },
        }),
      ),
    );
  }
  source
    .addPage([612, 792])
    .drawRectangle({ x: 0, y: 0, width: 72, height: 72, color: rgb(0, 0, 1) });
  source.addPage([504, 648]);
  const mark = (id, color, y, layer) => ({
    id,
    page: 0,
    kind: "rectangle",
    points: [
      { x: 40, y },
      { x: 65, y: y + 25 },
    ],
    color,
    fillColor: color,
    fillOpacity: 1,
    width: 1,
    text: "",
    author: "Desktop printing verifier",
    status: "Open",
    layer,
    created: "2026-01-01T00:00:00Z",
    depthMeters: 0,
  });
  const archive = new JSZip();
  archive.file("document.pdf", await source.save());
  archive.file(
    "project.json",
    JSON.stringify({
      format: "openplan-studio",
      version: 11,
      name: "Print sheets fixture.pdf",
      pageOrder: [1, 0],
      sheetRevisions: [],
      crops: { 0: { x: 10, y: 30, width: 360, height: 216 } },
      rotations: { 0: 270 },
      scales: {},
      hiddenLayers: ["Hidden"],
      markups: [
        mark("visible", "#00ff00", 103, "Visible"),
        mark("hidden", "#ff00ff", 160, "Hidden"),
      ],
    }),
  );
  return archive.generateAsync({ type: "nodebuffer" });
}

function near(value, expected) {
  assert.ok(
    Math.abs(value - expected) < 0.4,
    `Expected ${expected} pt, got ${value} pt`,
  );
}

async function assertPrintedSheets(data, expected, pixels = []) {
  globalThis.DOMMatrix ??= DOMMatrix;
  globalThis.ImageData ??= ImageData;
  globalThis.Path2D ??= Path2D;
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({
    data: Uint8Array.from(Buffer.from(data, "base64")),
  });
  try {
    const pdf = await task.promise;
    assert.equal(pdf.numPages, expected.length);
    for (const [[width, height], index] of expected.map((size, index) => [
      size,
      index,
    ])) {
      const page = await pdf.getPage(index + 1);
      const view = page.getViewport({ scale: 1 });
      near(view.width, width);
      near(view.height, height);
      const samples = pixels.filter((sample) => sample.page === index);
      if (!samples.length) continue;
      const canvas = createCanvas(
        Math.ceil(view.width),
        Math.ceil(view.height),
      );
      const canvasContext = canvas.getContext("2d");
      await page.render({ canvas: null, canvasContext, viewport: view })
        .promise;
      for (const { x, y, rgb, label } of samples) {
        const actual = canvasContext.getImageData(x, y, 1, 1).data;
        assert.ok(
          rgb.every((value, channel) => Math.abs(actual[channel] - value) < 15),
          `${label} at (${x}, ${y}): expected ${rgb}, got ${actual}`,
        );
      }
    }
  } finally {
    await task.destroy();
  }
}

// Exercise the real workspace, preload, native IPC and isolated print layout.
// Bypass the operating system dialog and never call the underlying printer API.
export async function verifyDesktopPrinting(app, page) {
  const workspace = await app.evaluate(({ app, BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    const previous = window.getBounds();
    const state = { mode: "capture", calls: [] };
    state.listener = (_event, contents) => {
      contents.print = function (options, callback) {
        if (!this.getURL().startsWith("openplan://print/"))
          throw new Error(
            "The verifier will not dispatch a physical print job.",
          );
        const call = { options, id: this.id, mode: state.mode };
        const { sandbox, nodeIntegration, contextIsolation } =
          this.getLastWebPreferences();
        call.preferences = {
          sandbox,
          nodeIntegration,
          contextIsolation,
          persistent: this.session.isPersistent(),
        };
        state.calls.push(call);
        if (state.mode === "hold") return;
        if (state.mode === "cancel")
          return callback(false, "Print job canceled");
        if (state.mode === "failure")
          return callback(false, "Invalid printer settings");
        void Promise.resolve()
          .then(() =>
            this.printToPDF({
              preferCSSPageSize: true,
              printBackground: true,
              margins: { top: 0, bottom: 0, left: 0, right: 0 },
            }),
          )
          .then(
            (data) => {
              call.capture = { pdf: data.toString("base64") };
              callback(true);
            },
            (error) => {
              const message =
                error instanceof Error ? error.message : String(error);
              call.capture = { error: message };
              callback(false, message);
            },
          );
      };
    };
    globalThis.__sheetPrintingVerifier = state;
    app.on("web-contents-created", state.listener);
    window.setSize(980, 700);
    return { id: window.id, bounds: previous };
  });
  const mode = (value) =>
    app.evaluate((_, value) => {
      globalThis.__sheetPrintingVerifier.mode = value;
    }, value);
  const handoffCount = () =>
    app.evaluate(() => globalThis.__sheetPrintingVerifier.calls.length);
  const idle = () => expect(page.locator(".busy-shield")).toBeHidden();
  // Raster preparation and PDF capture have separate bounds. Check that the
  // workspace leaves its busy state after the corresponding outcome.
  const nativeOperationTimeout = 30_000;
  let submitted = 0;
  let finished = false;
  const dialog = page.getByRole("dialog", { name: "Print sheets" });
  const modifier = process.platform === "darwin" ? "Meta" : "Control";
  const open = async () => {
    await page.keyboard.press(`${modifier}+p`);
    await expect(dialog).toBeVisible();
  };
  const submit = async (label, expectedMode = "capture") => {
    const number = ++submitted;
    await dialog.getByLabel("Raster resolution").selectOption("72");
    await dialog.getByRole("button", { name: "Open print dialog" }).click();
    await expect
      .poll(handoffCount, {
        timeout: nativeOperationTimeout,
        message: `${label} did not reach native print handoff ${number}`,
      })
      .toBe(number);
    const call = await app.evaluate((_, index) => {
      const { id, mode, options, preferences } =
        globalThis.__sheetPrintingVerifier.calls[index];
      return { id, mode, options, preferences };
    }, number - 1);
    assert.equal(
      call.mode,
      expectedMode,
      `${label} used the wrong print interceptor mode`,
    );
    return { ...call, number };
  };
  const capture = async (label) => {
    const call = await submit(label);
    let outcome;
    await expect
      .poll(
        async () => {
          outcome = await app.evaluate(
            (_, index) =>
              globalThis.__sheetPrintingVerifier.calls[index].capture,
            call.number - 1,
          );
          return outcome !== undefined;
        },
        {
          timeout: nativeOperationTimeout,
          message: `${label} did not complete print-to-PDF capture`,
        },
      )
      .toBe(true);
    assert.ok(
      outcome.pdf,
      `${label} print-to-PDF capture failed: ${outcome.error}`,
    );
    await idle();
    assert.equal(
      await handoffCount(),
      call.number,
      `${label} started another print handoff`,
    );
    return { ...call, pdf: outcome.pdf };
  };
  try {
    assert.deepEqual(
      await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0].getSize(),
      ),
      [980, 700],
    );
    await page.getByLabel("Open PDF or project").setInputFiles({
      name: "Print sheets fixture.ops",
      mimeType: "application/zip",
      buffer: await printFixture(),
    });
    await page.getByText("Document opened locally", { exact: true }).waitFor();
    await expect(page.getByTestId("drawing-surface")).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        ),
      )
      .toBe(0);
    const drawingTools = page.locator(".drawing-toolbar");
    const selectTool = drawingTools.getByRole("button", {
      name: "Select",
      exact: true,
    });
    await drawingTools
      .getByRole("button", { name: "Hand", exact: true })
      .click();
    await selectTool.click();
    await expect(selectTool).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "Area", exact: true }).click();
    await page
      .getByTestId("drawing-surface")
      .click({ position: { x: 100, y: 100 } });
    await page.keyboard.press(`${modifier}+p`);
    await expect(
      page.getByText("Finish or cancel the current markup before printing."),
    ).toBeVisible();
    await expect(dialog).toBeHidden();
    await page.keyboard.press("Escape");
    const printOpener = page.getByRole("button", {
      name: "Print sheets",
      exact: true,
    });
    await printOpener.click();
    const currentRange = dialog.getByRole("radio", { name: /^Current sheet/ });
    const selectedRange = dialog.getByRole("radio", {
      name: "Selected sheets",
      exact: true,
    });
    const printAction = dialog.getByRole("button", {
      name: "Open print dialog",
      exact: true,
    });
    const cancel = dialog.getByRole("button", { name: "Cancel", exact: true });
    await expect(currentRange).toBeFocused();
    await expect(printAction).toBeEnabled();
    await page.keyboard.press("Shift+Tab");
    await expect(printAction).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(currentRange).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(selectedRange).toBeChecked();
    await expect(selectedRange).toBeFocused();
    await dialog.getByRole("checkbox", { checked: true }).uncheck();
    await expect(printAction).toBeDisabled();
    await cancel.focus();
    await page.keyboard.press("Tab");
    await expect(selectedRange).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(printOpener).toBeFocused();
    await open();
    const current = await capture("Current sheet");
    assert.equal(current.options.silent, false);
    assert.equal(current.options.scaleFactor, 100);
    assert.deepEqual(current.options.pageSize, {
      width: 215900,
      height: 279400,
    });
    assert.deepEqual(current.preferences, {
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
      persistent: false,
    });
    await assertPrintedSheets(current.pdf, [[612, 792]]);

    await open();
    await dialog.getByLabel("Selected sheets", { exact: true }).check();
    const choiceGeometry = await dialog.evaluate((form) =>
      [...form.querySelectorAll(".print-sheet-range input")].map((input) => {
        const bounds = input.getBoundingClientRect();
        const label = input.labels[0];
        const text = [...label.childNodes]
          .filter(
            (node) =>
              node.nodeType === Node.TEXT_NODE && node.textContent.trim(),
          )
          .flatMap((node) => {
            const range = document.createRange();
            range.selectNodeContents(node);
            return [...range.getClientRects()];
          });
        const { x, y, width, height, right } = bounds;
        return {
          name: label.textContent.trim(),
          width,
          gap: Math.min(...text.map((rect) => rect.left)) - right,
          textLines: new Set(text.map((rect) => rect.top)).size,
          centerHit:
            document.elementFromPoint(x + width / 2, y + height / 2) === input,
        };
      }),
    );
    assert.equal(choiceGeometry.length, 5);
    for (const { name, width, gap, textLines, centerHit } of choiceGeometry) {
      assert.ok(width <= 20, `${name} control spans ${width}px`);
      assert.ok(gap >= 4 && gap <= 8, `${name} has a ${gap}px label gap`);
      assert.equal(textLines, 1, `${name} wraps at minimum window size`);
      assert.equal(centerHit, true, `${name} control is clipped`);
    }
    await dialog.getByLabel("Sheet 1", { exact: true }).uncheck();
    await dialog.getByLabel("Sheet 2", { exact: true }).check();
    await expect(dialog.getByRole("checkbox")).toHaveCount(2);
    const selected = await capture("Selected sheet");
    await assertPrintedSheets(
      selected.pdf,
      [[432, 720]],
      [
        { page: 0, x: 65, y: 90, rgb: [255, 0, 0], label: "Original drawing" },
        { page: 0, x: 170, y: 85, rgb: [0, 255, 0], label: "Visible markup" },
        {
          page: 0,
          x: 285,
          y: 85,
          rgb: [255, 255, 255],
          label: "Hidden markup",
        },
        {
          page: 0,
          x: 65,
          y: 245,
          rgb: [0, 255, 255],
          label: "Native annotation with Print flag",
        },
        {
          page: 0,
          x: 65,
          y: 335,
          rgb: [255, 255, 255],
          label: "Native annotation without Print flag",
        },
        {
          page: 0,
          x: 65,
          y: 465,
          rgb: [255, 255, 255],
          label: "Screen-only native optional content",
        },
        {
          page: 0,
          x: 65,
          y: 535,
          rgb: [0, 0, 255],
          label: "Print-only native optional content",
        },
      ],
    );

    await app.evaluate(({ Menu }) =>
      Menu.getApplicationMenu().getMenuItemById("document-print").click(),
    );
    await dialog.getByLabel("All included sheets (2)", { exact: true }).check();
    const all = await capture("All included sheets");
    await assertPrintedSheets(all.pdf, [
      [612, 792],
      [432, 720],
    ]);

    await mode("hold");
    await open();
    const held = await submit("Interrupted print", "hold");
    const tabCount = await page.getByRole("tab").count();
    await page.keyboard.press(`${modifier}+w`);
    await expect(page.getByRole("tab")).toHaveCount(tabCount);
    const rejected = await page.evaluate(async () => {
      try {
        await window.desktop.printSheets({ dpi: 72, sheets: [] });
      } catch (error) {
        return error.message;
      }
    });
    assert.match(rejected, /finish the current print job/i);
    await app.evaluate(
      ({ BrowserWindow, webContents }, id) =>
        BrowserWindow.fromWebContents(webContents.fromId(id)).destroy(),
      held.id,
    );
    await idle();
    await expect(
      page.getByText(/print window closed before the print job finished/i),
    ).toBeVisible();

    await mode("cancel");
    await open();
    const cancelled = await submit("Cancelled print", "cancel");
    await idle();
    await expect(
      page.getByText("Printing cancelled.", { exact: true }),
    ).toBeVisible();
    assert.equal(await handoffCount(), cancelled.number);

    await mode("failure");
    await open();
    const failed = await submit("Printer settings failure", "failure");
    await idle();
    await expect(page.getByText(/invalid printer settings/i)).toBeVisible();
    assert.equal(await handoffCount(), failed.number);
    const invalidImage = await page.evaluate(async () => {
      try {
        await window.desktop.printSheets({
          dpi: 72,
          sheets: [{ width: 100, height: 100, png: new Uint8Array(33) }],
        });
      } catch (error) {
        return error.message;
      }
    });
    assert.match(invalidImage, /does not match its sheet dimensions/);
    assert.equal(await handoffCount(), failed.number);

    await mode("capture");
    const other = await PDFDocument.create();
    other.addPage([504, 648]);
    await page.getByLabel("Open PDF or project").setInputFiles({
      name: "Other print tab.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from(await other.save()),
    });
    await expect(
      page.getByRole("tab", { name: "Other print tab.pdf", exact: true }),
    ).toHaveAttribute("aria-selected", "true");
    await page.getByText("Document opened locally", { exact: true }).waitFor();
    await page
      .getByRole("tab", { name: "Print sheets fixture.pdf", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Print sheets", exact: true })
      .click();
    const fixtureTab = await capture("Print fixture tab");
    await assertPrintedSheets(fixtureTab.pdf, [[612, 792]]);
    await page
      .getByRole("tab", { name: "Other print tab.pdf", exact: true })
      .click();
    await open();
    const otherTab = await capture("Other print tab");
    await assertPrintedSheets(otherTab.pdf, [[504, 648]]);
    const remaining = await app.evaluate(
      ({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().filter((window) =>
          window.webContents.getURL().startsWith("openplan://print/"),
        ).length,
    );
    assert.equal(remaining, 0);
    finished = true;
  } finally {
    await app.evaluate(
      ({ app, BrowserWindow }, { workspace, finished }) => {
        // Keep the interceptor installed through app teardown if a job is late.
        if (finished) {
          app.off(
            "web-contents-created",
            globalThis.__sheetPrintingVerifier.listener,
          );
          delete globalThis.__sheetPrintingVerifier;
        }
        BrowserWindow.fromId(workspace.id)?.setBounds(workspace.bounds);
      },
      { workspace, finished },
    );
  }
}
