import { captureAndPlaceSnapshot } from "../src/snapshot/snapshot-check.mjs";
import {
  expectImages,
  verifyImageMarkup,
} from "../src/image-markup/image-markup-check.mjs";
import {
  readCaptionLayout,
  verifyCaptionEditing,
  verifyHandAndPolylength,
} from "../src/viewing/hand-measurement-check.mjs";
import {
  expectRadialCaptions,
  verifyRadialMeasurements,
} from "../src/viewing/radial-measurement-check.mjs";
import {
  expectRiseDropCaptions,
  verifyRiseDrop,
} from "../src/viewing/rise-drop-check.mjs";
import {
  expectAdvancedCutouts,
  expectCutoutQuantities,
  expectEllipseCutouts,
  verifyAdvancedCutouts,
  verifyCutouts,
  verifyEllipseCutouts,
} from "../src/viewing/cutout-check.mjs";
import {
  expectCurvedPolylength,
  verifyCurvedPolylength,
} from "../src/viewing/curved-polylength-check.mjs";
import {
  expectArcMarkup,
  expectedArcGeometry,
  verifyArcMarkup,
} from "../src/viewing/arc-markup-check.mjs";
import {
  calloutText,
  expectCallout,
  verifyCallout,
} from "../src/callout/callout-check.mjs";
import {
  boxText,
  expectTextBox,
  verifyTextBox,
} from "../src/callout/text-box-check.mjs";
import {
  expectedSnapMarkups,
  snapMarkupsAfterReopen,
  verifyMarkupSnapping,
} from "../src/viewing/markup-snapping-check.mjs";
import {
  expectWallArea,
  verifyWallArea,
} from "../src/viewing/wall-area-check.mjs";
import { verifyDesktopNavigationEditing } from "../src/navigation/desktop-check.mjs";
import { verifyDesktopDocuments } from "../src/documents/desktop-check.mjs";
import { verifyDesktopPrinting } from "../src/printing/desktop-check.mjs";
import { _electron as electron } from "playwright";
import { expect } from "@playwright/test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { realpath } from "node:fs";
import { promisify } from "node:util";
const nativePath = promisify(realpath.native);
import path from "node:path";
import {
  PDFDocument,
  PDFName,
  PDFDict,
  PDFHexString,
  PDFString,
  PDFArray,
  PDFNumber,
} from "pdf-lib";
import JSZip from "jszip";
import { ensureArtifacts } from "./artifacts.cjs";
const outputDirectory = path.join(ensureArtifacts().tests, "desktop");
await fs.mkdir(outputDirectory, { recursive: true });
const profile = await fs.mkdtemp(path.join(outputDirectory, "profile-"));
console.log(
  process.env.OPENPLAN_EXECUTABLE
    ? "Launching the supplied application executable."
    : "Launching the source application with Electron.",
);
const app = await electron.launch({
  args: [
    ...(process.env.OPENPLAN_EXECUTABLE ? [] : ["."]),
    `--user-data-dir=${profile}`,
  ],
  ...(process.env.OPENPLAN_EXECUTABLE
    ? { executablePath: process.env.OPENPLAN_EXECUTABLE }
    : {}),
});
console.log("Electron launched. Opening the sample workspace.");
try {
  assert.equal(
    path.resolve(await app.evaluate(({ app }) => app.getPath("userData"))),
    path.resolve(profile),
  );
  if (process.env.OPENPLAN_EXECUTABLE) {
    assert.equal(await app.evaluate(({ app }) => app.isPackaged), true);
    assert.equal(
      await nativePath(await app.evaluate(({ app }) => app.getPath("exe"))),
      await nativePath(process.env.OPENPLAN_EXECUTABLE),
    );
    const metadata = JSON.parse(await fs.readFile("package.json", "utf8"));
    assert.equal(
      await app.evaluate(({ app }) => app.getVersion()),
      metadata.version,
    );
  }
  const page = await app.firstWindow();
  page.setDefaultTimeout(30_000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.getByRole("button", { name: "Open sample drawing" }).click();
  await page.getByTestId("drawing-surface").waitFor();
  assert.equal(
    await page.title(),
    "OpenPlan Studio — Open-source PDF Review & Takeoff",
  );
  const isolation = await page.evaluate(() => ({
    node: typeof window.require,
    bridge: typeof window.desktop?.saveFile,
  }));
  assert.deepEqual(isolation, { node: "undefined", bridge: "function" });
  const prefs = await app.evaluate(({ BrowserWindow }) => {
    const p =
      BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences();
    return {
      sandbox: p.sandbox,
      contextIsolation: p.contextIsolation,
      nodeIntegration: p.nodeIntegration,
    };
  });
  assert.deepEqual(prefs, {
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
  });
  console.log(
    "Sample workspace ready. Checking native saving, PDF export, and sheet operations.",
  );
  await page.getByRole("button", { name: "Count", exact: true }).click();
  await page
    .getByTestId("drawing-surface")
    .click({ position: { x: 100, y: 100 } });
  assert.equal(await page.locator("tbody tr").count(), 1);
  // Replace only the native picker in this verifier; exercise the real IPC and disk writer.
  const output = path.join(outputDirectory, "native.ops");
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
  }, output);
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await page.getByText("Editable project saved", { exact: true }).waitFor();
  assert.ok((await fs.stat(output)).size > 100);
  // A canceled Save As must return normally and leave the document open.
  await app.evaluate(({ dialog }) => {
    dialog.showSaveDialog = async () => ({
      canceled: true,
      filePath: undefined,
    });
  });
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await page.locator(".busy-shield").waitFor({ state: "hidden" });
  await page.getByLabel("Open PDF or project").setInputFiles(output);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await page.getByTestId("drawing-surface").waitFor();
  assert.equal(await page.locator("tbody tr").count(), 1);
  const pdfOutput = path.join(outputDirectory, "native.pdf");
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
  }, pdfOutput);
  await page.getByLabel("PDF export mode").selectOption("annotations");
  await page.getByRole("button", { name: "Export PDF", exact: true }).click();
  await page
    .getByText(/^PDF exported with editable annotation objects/)
    .waitFor();
  const exported = await PDFDocument.load(await fs.readFile(pdfOutput));
  const annotations = exported.getPage(0).node.Annots();
  assert.equal(annotations?.size(), 1);
  const annotation = exported.context.lookup(annotations.get(0), PDFDict);
  assert.equal(annotation.lookup(PDFName.of("Subtype")).toString(), "/Stamp");
  assert.ok(annotation.has(PDFName.of("AP")));
  await page.getByLabel("Open PDF or project").setInputFiles(pdfOutput);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await page.getByTestId("drawing-surface").waitFor();
  assert.equal(await page.locator("tbody tr").count(), 1);
  await page
    .getByRole("button", { name: "Organize sheets", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Move source page 2 up", exact: true })
    .click();
  await page.getByLabel("Select source page 1").check();
  await page.getByLabel("PDF export mode").selectOption("annotations");
  const extractOutput = path.join(outputDirectory, "extracted.pdf");
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
  }, extractOutput);
  await page
    .getByRole("button", { name: "Extract 1 selected sheet", exact: true })
    .click();
  await page.locator(".busy-shield").waitFor({ state: "hidden" });
  const extracted = await PDFDocument.load(await fs.readFile(extractOutput));
  assert.equal(extracted.getPageCount(), 1);
  assert.equal(extracted.getPage(0).node.Annots()?.size(), 1);
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
  }, output);
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await page.getByText("Editable project saved", { exact: true }).waitFor();
  await page.getByLabel("Insert PDF files").setInputFiles(pdfOutput);
  await page
    .getByRole("button", { name: "Insert 2 sheets", exact: true })
    .click();
  await page.locator(".busy-shield").waitFor({ state: "hidden" });
  assert.equal(await page.locator(".page-card").count(), 4);
  assert.equal(await page.locator("tbody tr").count(), 2);
  await page.getByRole("button", { name: "Source files", exact: true }).click();
  const recovered = path.join(outputDirectory, "recovered-original.pdf");
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
  }, recovered);
  await page
    .locator(".source-file-row")
    .last()
    .getByRole("button", { name: "Download original" })
    .click();
  await page.locator(".busy-shield").waitFor({ state: "hidden" });
  assert.deepEqual(await fs.readFile(recovered), await fs.readFile(pdfOutput));
  await page.getByRole("button", { name: "Close source files" }).click();
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
  }, output);
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await page.getByText("Editable project saved", { exact: true }).waitFor();
  await page.getByLabel("Open PDF or project").setInputFiles(output);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  assert.equal(await page.locator(".page-card").count(), 4);
  assert.equal(await page.locator("tbody tr").count(), 2);
  await page.screenshot({ path: path.join(outputDirectory, "app.png") });
  console.log("Checking PDF navigation, crops, and measurement calibration.");
  const navigation = await PDFDocument.create();
  navigation.addPage([400, 300]);
  const detail = navigation.addPage([400, 300]);
  detail.drawText("BOOKMARK DETAIL", { x: 40, y: 240 });
  const outline = navigation.context.obj({ Type: "Outlines" });
  const outlineRef = navigation.context.register(outline);
  const bookmarkRef = navigation.context.register(
    navigation.context.obj({
      Title: PDFString.of("Native detail"),
      Parent: outlineRef,
      Dest: [detail.ref, "Fit"],
    }),
  );
  outline.set(PDFName.of("First"), bookmarkRef);
  outline.set(PDFName.of("Last"), bookmarkRef);
  navigation.catalog.set(PDFName.of("Outlines"), outlineRef);
  navigation.getPage(0).node.set(
    PDFName.of("Annots"),
    navigation.context.obj([
      navigation.context.register(
        navigation.context.obj({
          Type: "Annot",
          Subtype: "Link",
          Rect: [40, 150, 200, 190],
          Border: [0, 0, 0],
          Contents: PDFString.of("Native detail callout"),
          Dest: [detail.ref, "XYZ", 80, 250, 2],
        }),
      ),
    ]),
  );
  const contentBookmark = navigation.context.register(
    navigation.context.obj({
      Title: PDFString.of("Native content fit"),
      Parent: outlineRef,
      Prev: bookmarkRef,
      Dest: [detail.ref, "FitB"],
    }),
  );
  navigation.context
    .lookup(bookmarkRef, PDFDict)
    .set(PDFName.of("Next"), contentBookmark);
  outline.set(PDFName.of("Last"), contentBookmark);
  const navigationFile = path.join(outputDirectory, "bookmarks.pdf");
  await fs.writeFile(navigationFile, await navigation.save());
  await page.getByLabel("Open PDF or project").setInputFiles(navigationFile);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await page
    .getByRole("link", { name: "PDF link: Native detail callout", exact: true })
    .click();
  await page.getByTestId("drawing-surface").waitFor();
  await page
    .locator(".view-controls")
    .getByText("200%", { exact: true })
    .waitFor();
  await page
    .getByRole("button", { name: "Previous view", exact: true })
    .click();
  await page
    .locator('[data-testid="drawing-surface"][data-source-page="1"]')
    .waitFor();
  await page.getByRole("button", { name: "Next view", exact: true }).click();
  await page
    .locator('[data-testid="drawing-surface"][data-source-page="2"]')
    .waitFor();
  await page.getByRole("button", { name: "Bookmarks", exact: true }).click();
  await page
    .getByRole("button", { name: "Bookmark: Native content fit", exact: true })
    .click();
  await page
    .locator(".view-controls")
    .getByText("200%", { exact: true })
    .waitFor({ state: "hidden" });
  await page.getByTestId("drawing-surface").waitFor();
  await page
    .getByRole("button", { name: "Previous view", exact: true })
    .click();
  await page
    .locator(".view-controls")
    .getByText("200%", { exact: true })
    .waitFor();
  await page
    .getByRole("button", { name: "Bookmark: Native detail", exact: true })
    .click();
  assert.match(
    await page.locator(".view-controls > div").first().innerText(),
    /Page 2 \/ 2/,
  );
  await page.getByRole("button", { name: "Sheets", exact: true }).click();
  await page
    .getByRole("button", { name: "Crop current sheet", exact: true })
    .click();
  await page.getByTestId("crop-surface").waitFor();
  for (const side of ["left", "top", "right", "bottom"])
    await page.getByLabel(`Crop ${side} margin`).fill("0.5");
  await page.getByRole("button", { name: "Apply crop", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Crop sheet", exact: true })
    .waitFor({ state: "hidden" });
  const croppedOutput = path.join(outputDirectory, "cropped.pdf");
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
  }, croppedOutput);
  await page.getByLabel("PDF export mode").selectOption("annotations");
  await page.getByRole("button", { name: "Export PDF", exact: true }).click();
  await page
    .getByText(/^PDF exported with editable annotation objects/)
    .waitFor();
  const cropped = await PDFDocument.load(await fs.readFile(croppedOutput));
  assert.deepEqual(cropped.getPage(1).getCropBox(), {
    x: 36,
    y: 36,
    width: 328,
    height: 228,
  });
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
  }, output);
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await page.getByText("Editable project saved", { exact: true }).waitFor();
  const archive = await JSZip.loadAsync(await fs.readFile(output));
  assert.deepEqual(
    await archive.file("document.pdf").async("uint8array"),
    new Uint8Array(await fs.readFile(navigationFile)),
  );
  assert.deepEqual(
    JSON.parse(await archive.file("project.json").async("string")).crops[1],
    { x: 36, y: 36, width: 328, height: 228 },
  );
  await page.getByLabel("Open PDF or project").setInputFiles(output);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await page
    .locator('[data-testid="drawing-surface"][data-source-page="2"]')
    .waitFor();
  assert.ok(
    Math.abs(
      (await page.getByTestId("sheet").boundingBox()).width - 328 * 0.9,
    ) < 1,
  );
  // Exercise region editing and fixed calibration through the native save bridge.
  await page
    .getByRole("button", { name: "Add scale region", exact: true })
    .click();
  const draw = async (a, b, c, d) => {
    const surface = await page.getByTestId("drawing-surface").boundingBox();
    await page.mouse.move(
      surface.x + a * surface.width,
      surface.y + b * surface.height,
    );
    await page.mouse.down();
    await page.mouse.move(
      surface.x + c * surface.width,
      surface.y + d * surface.height,
      { steps: 5 },
    );
    await page.mouse.up();
  };
  await draw(0.1, 0.1, 0.8, 0.8);
  await page.getByLabel("Region name", { exact: true }).fill("Native detail");
  await page
    .getByLabel("Scale denominator (1 : …)", { exact: true })
    .fill("720");
  await page.getByLabel("Display units", { exact: true }).selectOption("m");
  await page
    .getByRole("button", { name: "Apply region scale", exact: true })
    .click();
  await page.getByRole("button", { name: "Length", exact: true }).click();
  await draw(0.2, 0.3, 0.6, 0.3);
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await page.getByText("Editable project saved", { exact: true }).waitFor();
  const regionArchive = await JSZip.loadAsync(await fs.readFile(output));
  const regionProject = JSON.parse(
    await regionArchive.file("project.json").async("string"),
  );
  assert.equal(regionProject.scaleRegions.length, 1);
  assert.equal(regionProject.scaleRegions[0].page, 1);
  assert.equal(regionProject.markups[0].calibration.kind, "region");
  assert.equal(regionProject.markups[0].calibration.scale.unit, "m");
  assert.ok(
    Math.abs(
      regionProject.markups[0].calibration.scale.metersPerPoint - 0.254,
    ) < 1e-10,
  );
  await page.getByLabel("Open PDF or project").setInputFiles(output);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await page
    .locator('[data-testid="drawing-surface"][data-source-page="2"]')
    .waitFor();
  await page
    .getByRole("button", {
      name: "Edit scale region Native detail",
      exact: true,
    })
    .waitFor();
  assert.match(await page.locator("tbody tr").innerText(), /33\.3[0-9] m/);
  const retainedCalibration = regionProject.markups[0].calibration;
  await page
    .getByRole("button", { name: "Set drawing scale", exact: true })
    .click();
  await page.getByText("Scale presets", { exact: true }).click();
  await page
    .getByLabel("Scale preset", { exact: true })
    .selectOption("arch-48");
  await page
    .getByText("Apply to other sheets (1 selected)", { exact: true })
    .click();
  await page
    .getByRole("button", { name: "Select all included sheets" })
    .click();
  await page
    .getByRole("button", { name: "Apply to 2 sheets", exact: true })
    .click();
  await page
    .getByRole("button", {
      name: "Redraw boundary of Native detail",
      exact: true,
    })
    .click();
  await draw(0.15, 0.15, 0.85, 0.85);
  await page
    .getByRole("button", { name: "Apply region scale", exact: true })
    .click();
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await page.getByText("Editable project saved", { exact: true }).waitFor();
  const batchArchive = await JSZip.loadAsync(await fs.readFile(output));
  const batchProject = JSON.parse(
    await batchArchive.file("project.json").async("string"),
  );
  assert.equal(Object.keys(batchProject.scales).length, 2);
  for (const scale of Object.values(batchProject.scales)) {
    assert.equal(scale.unit, "ft");
    assert.ok(Math.abs(scale.metersPerPoint - (0.0254 * 48) / 72) < 1e-10);
  }
  assert.equal(
    batchProject.scaleRegions[0].id,
    regionProject.scaleRegions[0].id,
  );
  assert.notDeepEqual(
    batchProject.scaleRegions[0].bounds,
    regionProject.scaleRegions[0].bounds,
  );
  assert.deepEqual(batchProject.markups[0].calibration, retainedCalibration);
  const viewportPDF = await PDFDocument.create();
  const viewportPage = viewportPDF.addPage([400, 300]);
  const numberFormat = (unit, factor) => ({ U: PDFString.of(unit), C: factor });
  viewportPage.node.set(
    PDFName.of("VP"),
    viewportPDF.context.obj([
      {
        Type: "Viewport",
        Name: PDFString.of("Imported native region"),
        BBox: [0, 0, 400, 300],
        Measure: {
          Subtype: "RL",
          R: PDFString.of("0.1 meters per PDF unit"),
          X: [numberFormat("m", 0.1)],
          D: [numberFormat("m", 1)],
          A: [numberFormat("m²", 1)],
        },
      },
    ]),
  );
  const viewportInput = path.join(outputDirectory, "viewport-source.pdf");
  await fs.writeFile(viewportInput, await viewportPDF.save());
  await page.getByLabel("Open PDF or project").setInputFiles(viewportInput);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await page.getByTestId("drawing-surface").waitFor();
  assert.equal(
    await page.getByLabel("Automatic region rule").inputValue(),
    "pdf",
  );
  await page.getByRole("button", { name: "Length", exact: true }).click();
  const nativeSurface = await page.getByTestId("drawing-surface").boundingBox();
  await page.mouse.move(
    nativeSurface.x + nativeSurface.width * 0.2,
    nativeSurface.y + nativeSurface.height * 0.3,
  );
  await page.mouse.down();
  await page.mouse.move(
    nativeSurface.x + nativeSurface.width * 0.6,
    nativeSurface.y + nativeSurface.height * 0.3,
    { steps: 5 },
  );
  await page.mouse.up();
  assert.match(await page.locator("tbody tr").innerText(), /16 m/);
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await page.getByText("Editable project saved", { exact: true }).waitFor();
  const viewportArchive = await JSZip.loadAsync(await fs.readFile(output));
  const viewportProject = JSON.parse(
    await viewportArchive.file("project.json").async("string"),
  );
  assert.equal(viewportProject.viewportSources[0].entries.length, 1);
  assert.equal(
    viewportProject.markups[0].calibration.id,
    viewportProject.scaleRegions[0].id,
  );
  const viewportOutput = path.join(outputDirectory, "viewport-export.pdf");
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
  }, viewportOutput);
  await page.getByLabel("PDF export mode").selectOption("annotations");
  await page.getByRole("button", { name: "Export PDF", exact: true }).click();
  await page
    .getByText(/^PDF exported with editable annotation objects/)
    .waitFor();
  const nativeViewportExport = await PDFDocument.load(
    await fs.readFile(viewportOutput),
  );
  const nativeViewports = nativeViewportExport
    .getPage(0)
    .node.lookup(PDFName.of("VP"), PDFArray);
  assert.equal(nativeViewports.size(), 1);
  assert.equal(
    nativeViewports
      .lookup(0, PDFDict)
      .lookup(PDFName.of("Measure"), PDFDict)
      .lookup(PDFName.of("X"), PDFArray)
      .lookup(0, PDFDict)
      .lookup(PDFName.of("C"), PDFNumber)
      .asNumber(),
    0.1,
  );
  await page.getByLabel("Open PDF or project").setInputFiles(viewportOutput);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await page
    .getByRole("button", {
      name: "Edit scale region Imported native region",
      exact: true,
    })
    .waitFor();
  assert.match(await page.locator("tbody tr").innerText(), /16 m/);
  // A foreign measurement must use its own dictionary, not the containing viewport.
  const foreignMeasurement = nativeViewportExport
    .getPage(0)
    .node.Annots()
    .lookup(0, PDFDict);
  foreignMeasurement.delete(PDFName.of("OpenPlan"));
  foreignMeasurement.set(
    PDFName.of("L"),
    nativeViewportExport.context.obj([80, 210, 240, 210]),
  );
  foreignMeasurement.set(
    PDFName.of("Contents"),
    PDFString.of("Foreign survey length"),
  );
  foreignMeasurement.set(
    PDFName.of("Measure"),
    nativeViewportExport.context.obj({
      Subtype: "RL",
      R: PDFString.of("0.25 m per PDF unit"),
      X: [numberFormat("m", 0.25)],
      D: [numberFormat("m", 1)],
      A: [numberFormat("m²", 1)],
    }),
  );
  const measurementInput = path.join(outputDirectory, "measurement-source.pdf");
  const measurementBytes = await nativeViewportExport.save();
  await fs.writeFile(measurementInput, measurementBytes);
  await page.getByLabel("Open PDF or project").setInputFiles(measurementInput);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await page
    .getByRole("button", { name: "Convert supported markups", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Convert supported annotations", exact: true })
    .click();
  await page.locator(".busy-shield").waitFor({ state: "hidden" });
  assert.match(await page.locator("tbody tr").innerText(), /40 m/);
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
  }, output);
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await page.getByText("Editable project saved", { exact: true }).waitFor();
  const measurementArchive = await JSZip.loadAsync(await fs.readFile(output));
  assert.deepEqual(
    await measurementArchive.file("document.pdf").async("uint8array"),
    measurementBytes,
  );
  const measurementProject = JSON.parse(
    await measurementArchive.file("project.json").async("string"),
  );
  assert.equal(measurementProject.markups[0].calibration.kind, "imported");
  assert.equal(
    measurementProject.markups[0].calibration.scale.metersPerPoint,
    0.25,
  );
  await page.getByLabel("Open PDF or project").setInputFiles(output);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  assert.match(await page.locator("tbody tr").innerText(), /40 m/);
  console.log(
    "Checking the native clipboard, markup selection, and tool library.",
  );
  await app.evaluate(async ({ clipboard, ClipboardItem }) => {
    globalThis.__openplanSavedClipboard = await Promise.all(
      (await clipboard.read())
        .filter((item) => item.types.length > 0)
        .map(
          async (item) =>
            new ClipboardItem(
              Object.fromEntries(
                await Promise.all(
                  item.types.map(async (type) => [
                    type,
                    await item.getType(type),
                  ]),
                ),
              ),
            ),
        ),
    );
  });
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu().getMenuItemById("select-all").click(),
  );
  await page.getByText("1 selected", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Copy", exact: true }).click();
  await page.getByText(/1 markup\(s\) copied/).waitFor();
  const clipboardText = await app.evaluate(async ({ clipboard }) => {
    const text = await clipboard.readText();
    globalThis.__openplanOwnedClipboard = text;
    return text;
  });
  assert.equal(JSON.parse(clipboardText).format, "openplan-markups");
  await page.getByRole("button", { name: "Paste", exact: true }).click();
  await page.getByText(/1 markup\(s\) pasted/).waitFor();
  assert.equal(await page.locator("tbody tr").count(), 2);
  assert.match(await page.locator("tbody tr").last().innerText(), /40 m/);
  await page
    .getByRole("button", { name: "Select sheet markups", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Clear selection", exact: true })
    .click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.getByLabel("Selection status").selectOption("Accepted");
  assert.equal(
    await page.locator("tbody tr").filter({ hasText: "Accepted" }).count(),
    2,
  );
  await page
    .getByLabel("Group name", { exact: true })
    .fill("Native measurement group");
  await page
    .getByRole("button", { name: "Group selection", exact: true })
    .click();
  const groupOutput = path.join(outputDirectory, "grouped.ops");
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
  }, groupOutput);
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await page.getByText("Editable project saved", { exact: true }).waitFor();
  const groupZip = await JSZip.loadAsync(await fs.readFile(groupOutput));
  const groupProject = JSON.parse(
    await groupZip.file("project.json").async("string"),
  );
  assert.equal(
    groupProject.markups[0].groupPath[0].name,
    "Native measurement group",
  );
  assert.equal(
    groupProject.markups[0].groupPath[0].id,
    groupProject.markups[1].groupPath[0].id,
  );
  await page.getByLabel("Open PDF or project").setInputFiles(groupOutput);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await page.locator("tbody tr").first().click();
  assert.match(
    await page.locator(".selection-toolbar").innerText(),
    /2 selected/,
  );
  await page.getByRole("button", { name: "Copy", exact: true }).click();
  await page.getByText(/2 markup\(s\) copied/).waitFor();
  const groupedClipboard = await app.evaluate(async ({ clipboard }) => {
    const text = await clipboard.readText();
    globalThis.__openplanOwnedClipboard = text;
    return text;
  });
  assert.equal(
    JSON.parse(groupedClipboard).markups[0].groupPath[0].name,
    "Native measurement group",
  );
  await page.getByRole("button", { name: "Paste", exact: true }).click();
  await page.getByText(/2 markup\(s\) pasted/).waitFor();
  assert.equal(await page.locator("tbody tr").count(), 4);
  await page
    .getByRole("button", { name: "Delete selection", exact: true })
    .click();
  assert.equal(await page.locator("tbody tr").count(), 2);
  await page.locator("tbody tr").first().click();
  await page
    .getByRole("button", { name: "Delete selection", exact: true })
    .click();
  assert.equal(await page.locator("tbody tr").count(), 0);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await page.locator(".busy-shield").waitFor({ state: "hidden" });
  assert.equal(await page.locator("tbody tr").count(), 2);
  await page.locator("tbody tr").first().click();
  await page.getByRole("button", { name: "Tools", exact: true }).click();
  await page
    .getByLabel("Tool or set name", { exact: true })
    .fill("Desktop assembly");
  await page
    .getByRole("button", { name: "Save selection as tool", exact: true })
    .click();
  await page
    .getByText("Saved Desktop assembly to the tool library.", { exact: true })
    .waitFor();
  const toolsOutput = path.join(outputDirectory, "library.optools.json");
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
  }, toolsOutput);
  await page
    .getByRole("button", { name: "Export library", exact: true })
    .click();
  await page.locator(".busy-shield").waitFor({ state: "hidden" });
  await page.getByText("Tool library exported.", { exact: true }).waitFor();
  const library = JSON.parse(await fs.readFile(toolsOutput, "utf8"));
  assert.equal(library.sets[0].tools[0].name, "Desktop assembly");
  assert.equal(library.sets[0].tools[0].markups.length, 2);
  // Save generated document before reloading so this is a normal renderer restart.
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
  }, groupOutput);
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await page.getByText("Editable project saved", { exact: true }).waitFor();
  // Other generated tabs may still be dirty; this verifier owns and discards
  // them for the renderer-restart check. The tab checkpoint separately proves
  // that a dirty background document protects native window close.
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBoxSync = () => 1;
  });
  console.log("Checking renderer reload and native document commands.");
  await page.reload();
  await verifyDesktopDocuments(app, page, outputDirectory);
  await page.getByLabel("Open PDF or project").setInputFiles(groupOutput);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Tools", exact: true }).click();
  await page
    .getByRole("button", { name: "Use tool Desktop assembly", exact: true })
    .click();
  await page
    .getByTestId("drawing-surface")
    .click({ position: { x: 180, y: 180 } });
  await page.locator(".busy-shield").waitFor({ state: "hidden" });
  assert.equal(await page.locator("tbody tr").count(), 4);
  assert.match(await page.locator("tbody tr").last().innerText(), /40 m/);
  await page.keyboard.press("Escape");
  await page.getByLabel("Import tool library").setInputFiles(toolsOutput);
  await page.getByText(/Imported 1 tool set/).waitFor();
  assert.equal(
    await page
      .getByLabel("Tool set", { exact: true })
      .locator("option")
      .count(),
    2,
  );
  // Exercise the text layer and real clipboard through both toolbar and native
  // Edit/Copy. The existing clipboard snapshot is restored by the outer owner.
  console.log("Checking PDF text workflows and sheet authoring.");
  const textPDF = await PDFDocument.create();
  textPDF
    .addPage([600, 400])
    .drawText("Desktop text copy", { x: 50, y: 300, size: 20 });
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await page.getByText("Editable project saved", { exact: true }).waitFor();
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "desktop-text.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await textPDF.save()),
  });
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await page
    .getByRole("button", { name: "Select PDF text", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Select page text", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Copy selected text", exact: true })
    .click();
  await page
    .getByText("17 character(s) copied from PDF text.", { exact: true })
    .waitFor();
  assert.equal(
    await app.evaluate(async ({ clipboard }) => {
      const text = await clipboard.readText();
      globalThis.__openplanOwnedClipboard = text;
      return text;
    }),
    "Desktop text copy",
  );
  await app.evaluate(async ({ clipboard }) => {
    globalThis.__openplanOwnedClipboard = "native menu copy control";
    await clipboard.writeText(globalThis.__openplanOwnedClipboard);
  });
  await page.getByTestId("pdf-text-layer").focus();
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].webContents.copy(),
  );
  await page.waitForFunction(
    async () =>
      (await window.desktop.readMarkupClipboard()) === "Desktop text copy",
  );
  await app.evaluate(() => {
    globalThis.__openplanOwnedClipboard = "Desktop text copy";
  });
  await page
    .getByRole("button", { name: "Clear text selection", exact: true })
    .click();
  await page.getByTestId("pdf-text-layer").focus();
  await page.keyboard.press(
    process.platform === "darwin" ? "Meta+a" : "Control+a",
  );
  assert.equal(
    await page.evaluate(() => window.getSelection()?.toString()),
    "Desktop text copy",
  );
  await page
    .getByRole("button", { name: "Clear text selection", exact: true })
    .click();
  await page.getByTestId("pdf-text-layer").focus();
  await app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu().getMenuItemById("select-all").click(),
  );
  await page.waitForFunction(
    () => window.getSelection()?.toString() === "Desktop text copy",
  );
  const textInput = page.getByRole("textbox", {
    name: "Label / comment",
    exact: true,
  });
  await textInput.fill("Keep input editing");
  await app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu().getMenuItemById("select-all").click(),
  );
  await page.waitForFunction(() => {
    const input = document.activeElement;
    return (
      input.selectionStart === 0 && input.selectionEnd === input.value.length
    );
  });
  // Native editing stays in the focused input; project commands own the canvas.
  await textInput.press("ArrowRight");
  await textInput.pressSequentially("!");
  await app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu().getMenuItemById("undo").click(),
  );
  await page.waitForFunction(
    () => document.activeElement.value === "Keep input editing",
  );
  await app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu().getMenuItemById("redo").click(),
  );
  await page.waitForFunction(
    () => document.activeElement.value === "Keep input editing!",
  );
  for (const name of ["Highlight text", "Underline text"]) {
    await page
      .getByRole("button", { name: "Select page text", exact: true })
      .click();
    await page.getByRole("button", { name, exact: true }).click();
  }
  assert.equal(await page.locator("tbody tr").count(), 2);
  await page.getByTestId("pdf-text-layer").focus();
  await app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu().getMenuItemById("undo").click(),
  );
  await page.waitForFunction(
    () => document.querySelectorAll(".register tbody tr").length === 1,
  );
  await app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu().getMenuItemById("redo").click(),
  );
  await page.waitForFunction(
    () => document.querySelectorAll(".register tbody tr").length === 2,
  );
  const modifier = process.platform === "darwin" ? "Meta" : "Control";
  await page.keyboard.press(`${modifier}+z`);
  await page.waitForFunction(
    () => document.querySelectorAll(".register tbody tr").length === 1,
  );
  await page.keyboard.press(`${modifier}+Shift+z`);
  await page.waitForFunction(
    () => document.querySelectorAll(".register tbody tr").length === 2,
  );
  const textOutput = path.join(outputDirectory, "text-markups.ops");
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
  }, textOutput);
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await page.getByText("Editable project saved", { exact: true }).waitFor();
  const textZip = await JSZip.loadAsync(await fs.readFile(textOutput));
  const textProject = JSON.parse(
    await textZip.file("project.json").async("string"),
  );
  assert.deepEqual(
    textProject.markups.map((m) => m.kind),
    ["text-highlight", "underline"],
  );
  assert.ok(
    textProject.markups.every(
      (m) => m.text === "Desktop text copy" && m.points.length === 4,
    ),
  );
  await page.getByLabel("Open PDF or project").setInputFiles(textOutput);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  assert.equal(await page.locator("tbody tr").count(), 2);
  const textExport = path.join(outputDirectory, "text-markups.pdf");
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
  }, textExport);
  await page.getByLabel("PDF export mode").selectOption("annotations");
  await page.getByRole("button", { name: "Export PDF", exact: true }).click();
  await page.locator(".busy-shield").waitFor({ state: "hidden" });
  const textExported = await PDFDocument.load(await fs.readFile(textExport));
  assert.deepEqual(
    textExported
      .getPage(0)
      .node.Annots()
      .asArray()
      .map((ref) =>
        textExported.context
          .lookup(ref, PDFDict)
          .lookup(PDFName.of("Subtype"), PDFName)
          .asString(),
      ),
    ["/Highlight", "/Underline"],
  );
  await page.getByLabel("Open PDF or project").setInputFiles(textExport);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  assert.equal(await page.locator("tbody tr").count(), 2);
  await page.getByRole("button", { name: "Tools", exact: true }).click();
  await page.keyboard.press(
    process.platform === "darwin" ? "Meta+f" : "Control+f",
  );
  await page.waitForFunction(
    () =>
      document.activeElement?.getAttribute("aria-label") === "Search PDF text",
  );
  await page.getByLabel("Search PDF text").fill("Desktop text");
  await page
    .getByRole("button", { name: "Search document", exact: true })
    .click();
  await page.getByText("1 match · 1 of 1", { exact: true }).waitFor();
  await page.waitForFunction(
    () =>
      [...(CSS.highlights.get("openplan-search-active") ?? [])]
        .map((range) => range.toString())
        .join("") === "Desktop text",
  );
  assert.equal(await page.locator("tbody tr").count(), 2);
  await page.getByRole("button", { name: "Next match", exact: true }).click();
  await page.getByText("1 match · 1 of 1", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Clear search", exact: true }).click();
  await page.waitForFunction(() => !CSS.highlights.has("openplan-search"));
  await page.getByRole("button", { name: "Blank sheets", exact: true }).click();
  await page.getByLabel("Paper size", { exact: true }).selectOption("letter");
  await page
    .getByRole("button", { name: "Prepare blank sheets", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Insert 1 sheet", exact: true })
    .click();
  await page.waitForFunction(
    () => document.querySelectorAll(".page-card").length === 2,
  );
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await page.waitForFunction(
    () => document.querySelectorAll(".page-card").length === 1,
  );
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await page.waitForFunction(
    () => document.querySelectorAll(".page-card").length === 2,
  );
  const blankOutput = path.join(outputDirectory, "blank-inserted.ops");
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
  }, blankOutput);
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await page.getByText("Editable project saved", { exact: true }).waitFor();
  const blankZip = await JSZip.loadAsync(await fs.readFile(blankOutput));
  const blankProject = JSON.parse(
    await blankZip.file("project.json").async("string"),
  );
  assert.deepEqual(blankProject.pageOrder, [0, 1]);
  assert.equal(blankProject.markups.length, 2);
  assert.deepEqual(
    await blankZip
      .file(`sources/${blankProject.sourceDocuments[0].id}.pdf`)
      .async("uint8array"),
    new Uint8Array(await fs.readFile(textExport)),
  );
  const blankDocument = await PDFDocument.load(
    await blankZip.file("document.pdf").async("uint8array"),
  );
  assert.deepEqual(blankDocument.getPage(1).getSize(), {
    width: 612,
    height: 792,
  });
  await page.getByLabel("Open PDF or project").setInputFiles(blankOutput);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  assert.equal(await page.locator(".page-card").count(), 2);
  assert.equal(await page.locator("tbody tr").count(), 2);
  await page
    .getByRole("button", { name: "Organize sheets", exact: true })
    .click();
  await page.getByLabel("Select source page 1", { exact: true }).check();
  await page
    .getByRole("button", { name: "Duplicate 1 selected sheet", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Create 1 copy", exact: true })
    .click();
  await page.waitForFunction(
    () => document.querySelectorAll(".page-card").length === 3,
  );
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await page.waitForFunction(
    () => document.querySelectorAll(".page-card").length === 2,
  );
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await page.waitForFunction(
    () => document.querySelectorAll(".page-card").length === 3,
  );
  const duplicateOutput = path.join(outputDirectory, "duplicated.ops");
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
  }, duplicateOutput);
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await page.getByText("Editable project saved", { exact: true }).waitFor();
  const duplicateZip = await JSZip.loadAsync(
    await fs.readFile(duplicateOutput),
  );
  const duplicateProject = JSON.parse(
    await duplicateZip.file("project.json").async("string"),
  );
  assert.deepEqual(duplicateProject.pageOrder, [0, 2, 1]);
  assert.equal(duplicateProject.version, 23);
  assert.equal(duplicateProject.markups.length, 4);
  assert.equal(new Set(duplicateProject.markups.map((m) => m.id)).size, 4);
  assert.deepEqual(
    duplicateProject.pageSources[2],
    duplicateProject.pageSources[0],
  );
  assert.deepEqual(
    duplicateProject.sourceDocuments,
    blankProject.sourceDocuments,
  );
  assert.deepEqual(
    await duplicateZip
      .file(`sources/${duplicateProject.sourceDocuments[0].id}.pdf`)
      .async("uint8array"),
    new Uint8Array(await fs.readFile(textExport)),
  );
  await page.getByLabel("Open PDF or project").setInputFiles(duplicateOutput);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  assert.equal(await page.locator(".page-card").count(), 3);
  assert.equal(await page.locator("tbody tr").count(), 4);
  await page
    .getByRole("button", { name: "Organize sheets", exact: true })
    .click();
  await page.getByLabel("Select source page 1", { exact: true }).check();
  const revisionChooser = page.waitForEvent("filechooser");
  await page
    .getByRole("button", { name: "Replace 1 selected sheet", exact: true })
    .click();
  await (await revisionChooser).setFiles(textExport);
  await page
    .getByRole("button", { name: "Review replacements", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Replace 1 sheet", exact: true })
    .click();
  await page.waitForFunction(
    () =>
      document
        .querySelector('[data-testid="drawing-surface"]')
        ?.getAttribute("data-source-page") === "4",
  );
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await page.waitForFunction(
    () => document.querySelectorAll("tbody tr").length === 4,
  );
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await page.waitForFunction(
    () => document.querySelectorAll("tbody tr").length === 6,
  );
  const revisionsOutput = path.join(outputDirectory, "revised.ops");
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
  }, revisionsOutput);
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await page.getByText("Editable project saved", { exact: true }).waitFor();
  const revisionsZip = await JSZip.loadAsync(
    await fs.readFile(revisionsOutput),
  );
  const revisionsProject = JSON.parse(
    await revisionsZip.file("project.json").async("string"),
  );
  assert.deepEqual(revisionsProject.pageOrder, [3, 2, 1]);
  assert.equal(revisionsProject.sheetRevisions.length, 1);
  assert.equal(revisionsProject.sheetRevisions[0].previous, 0);
  assert.equal(revisionsProject.sheetRevisions[0].revised, 3);
  assert.equal(revisionsProject.markups.length, 8);
  assert.equal(new Set(revisionsProject.markups.map((m) => m.id)).size, 8);
  assert.deepEqual(
    await revisionsZip
      .file(`sources/${revisionsProject.sourceDocuments[0].id}.pdf`)
      .async("uint8array"),
    new Uint8Array(await fs.readFile(textExport)),
  );
  await page.getByLabel("Open PDF or project").setInputFiles(revisionsOutput);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  assert.equal(await page.locator(".page-card").count(), 3);
  assert.equal(await page.locator("tbody tr").count(), 6);
  await page
    .getByRole("button", { name: "Organize sheets", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Select all sheets", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Crop 3 selected sheets", exact: true })
    .click();
  await page.getByLabel("Equal margins", { exact: true }).check();
  await page.getByLabel("Batch left margin").fill("0.25");
  await page
    .getByRole("button", { name: "Apply to 3 sheets", exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "Crop selected sheets", exact: true })
    .waitFor({ state: "hidden" });
  const batchCropOutput = path.join(outputDirectory, "batch-cropped.ops");
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
  }, batchCropOutput);
  const readBatchCrop = async () => {
    await page
      .getByRole("button", { name: "Save project", exact: true })
      .click();
    await page.getByText("Editable project saved", { exact: true }).waitFor();
    const zip = await JSZip.loadAsync(await fs.readFile(batchCropOutput));
    return {
      zip,
      project: JSON.parse(await zip.file("project.json").async("string")),
    };
  };
  const batchCropped = await readBatchCrop();
  const revisionBytes = await revisionsZip
    .file("document.pdf")
    .async("uint8array");
  assert.deepEqual(
    await batchCropped.zip.file("document.pdf").async("uint8array"),
    revisionBytes,
  );
  assert.deepEqual(
    { ...batchCropped.project, crops: {} },
    { ...revisionsProject, crops: {} },
  );
  const batchPDF = await PDFDocument.load(revisionBytes);
  for (const index of revisionsProject.pageOrder) {
    const p = batchPDF.getPage(index),
      media = p.getMediaBox();
    const unit =
      p.node.lookupMaybe(PDFName.of("UserUnit"), PDFNumber)?.asNumber() ?? 1;
    assert.deepEqual(batchCropped.project.crops[index], {
      x: media.x + 18 / unit,
      y: media.y + 18 / unit,
      width: media.width - 36 / unit,
      height: media.height - 36 / unit,
    });
  }
  for (const source of revisionsProject.sourceDocuments)
    assert.deepEqual(
      await batchCropped.zip
        .file(`sources/${source.id}.pdf`)
        .async("uint8array"),
      await revisionsZip.file(`sources/${source.id}.pdf`).async("uint8array"),
    );
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  assert.deepEqual(
    (await readBatchCrop()).project.crops,
    revisionsProject.crops,
  );
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  assert.deepEqual(
    (await readBatchCrop()).project.crops,
    batchCropped.project.crops,
  );
  await page.getByLabel("Open PDF or project").setInputFiles(batchCropOutput);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  assert.equal(await page.locator("tbody tr").count(), 6);
  await page
    .getByRole("button", { name: "Organize sheets", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Select all sheets", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Crop 3 selected sheets", exact: true })
    .click();
  await page.getByLabel("Crop operation").selectOption("source");
  await page
    .getByRole("button", { name: "Apply to 3 sheets", exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "Crop selected sheets", exact: true })
    .waitFor({ state: "hidden" });
  const restoredCrops = { ...revisionsProject.crops };
  for (const index of revisionsProject.pageOrder) delete restoredCrops[index];
  assert.deepEqual((await readBatchCrop()).project.crops, restoredCrops);
  console.log("Checking native bookmark, named destination, and link editing.");
  await verifyDesktopNavigationEditing(
    app,
    page,
    outputDirectory,
    navigationFile,
  );
  await verifyHandAndPolylength(page);
  const captionLayout = await verifyCaptionEditing(page);
  const measurementFile = path.join(outputDirectory, "hand-measurement.ops");
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
  }, measurementFile);
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await page.getByText("Editable project saved", { exact: true }).waitFor();
  await page.getByLabel("Open PDF or project").setInputFiles(measurementFile);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  assert.deepEqual(await readCaptionLayout(page), captionLayout);
  assert.ok((await page.locator("tbody tr").innerText()).includes("3'-0\""));
  const measurementPDF = path.join(outputDirectory, "hand-measurement.pdf");
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
  }, measurementPDF);
  await page.getByLabel("PDF export mode").selectOption("annotations");
  await page.getByRole("button", { name: "Export PDF", exact: true }).click();
  await page
    .getByText(/^PDF exported with editable annotation objects/)
    .waitFor();
  await page.getByLabel("Open PDF or project").setInputFiles(measurementPDF);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  assert.deepEqual(await readCaptionLayout(page), captionLayout);
  const flatMeasurementPDF = path.join(
    outputDirectory,
    "hand-measurement-flat.pdf",
  );
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
  }, flatMeasurementPDF);
  await page.getByLabel("PDF export mode").selectOption("flattened");
  await page.getByRole("button", { name: "Export PDF", exact: true }).click();
  await page
    .getByText(/^PDF exported with visible markups flattened/)
    .waitFor();
  const flatMeasurement = await PDFDocument.load(
    await fs.readFile(flatMeasurementPDF),
  );
  assert.equal(flatMeasurement.getPage(0).node.Annots()?.size() ?? 0, 0);
  await page
    .getByLabel("Open PDF or project")
    .setInputFiles(flatMeasurementPDF);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await page.getByTestId("drawing-surface").waitFor();
  await expect(page.locator("tbody tr")).toHaveCount(0);
  console.log(
    "Hand/polylength desktop workflow passed: pan, zoom, X/Y scales, fractional precision, individual caption positioning and rotation, undo/redo, native project and annotated PDF round trips, and flattened PDF export.",
  );
  await verifyRadialMeasurements(page);
  const saveMeasurementFile = async (filename, command, notice) => {
    const target = path.join(outputDirectory, filename);
    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    }, target);
    await page.getByRole("button", { name: command, exact: true }).click();
    await page.getByText(notice).waitFor();
    return target;
  };
  const radialProject = await saveMeasurementFile(
    "directional-dimensions.ops",
    "Save project",
    "Editable project saved",
  );
  await page.getByLabel("Open PDF or project").setInputFiles(radialProject);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await expectRadialCaptions(page);
  await page.getByLabel("PDF export mode").selectOption("annotations");
  const radialNative = await saveMeasurementFile(
    "directional-annotations.pdf",
    "Export PDF",
    /^PDF exported with editable annotation objects/,
  );
  await page.getByLabel("PDF export mode").selectOption("flattened");
  const radialFlat = await saveMeasurementFile(
    "directional-flattened.pdf",
    "Export PDF",
    /^PDF exported with visible markups flattened/,
  );
  const flatRadialPDF = await PDFDocument.load(await fs.readFile(radialFlat));
  assert.equal(flatRadialPDF.getPage(0).node.Annots()?.size() ?? 0, 0);
  await page.getByLabel("Open PDF or project").setInputFiles(radialNative);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await expectRadialCaptions(page);
  console.log(
    "Radius and diameter desktop workflow passed: live directional measurements on rotated cropped UserUnit paper, anisotropic calibration, endpoint and caption edits, undo, project and annotated PDF reopen, and flattened PDF export.",
  );
  console.log("Checking polylength rise/drop and both PDF exports.");
  const riseOriginal = await verifyRiseDrop(page);
  const riseProject = await saveMeasurementFile(
    "riser-conduit.ops",
    "Save project",
    "Editable project saved",
  );
  const riseArchive = await JSZip.loadAsync(await fs.readFile(riseProject));
  assert.deepEqual(
    await riseArchive.file("document.pdf").async("uint8array"),
    riseOriginal,
  );
  const storedRise = JSON.parse(
    await riseArchive.file("project.json").async("string"),
  );
  assert.equal(storedRise.version, 23);
  assert.equal(storedRise.markups[0].riseDropMeters, 6 * 0.3048);
  await page.getByLabel("Open PDF or project").setInputFiles(riseProject);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await expectRiseDropCaptions(page);
  await page.getByLabel("PDF export mode").selectOption("annotations");
  const riseNative = await saveMeasurementFile(
    "riser-annotated.pdf",
    "Export PDF",
    /^PDF exported with editable annotation objects/,
  );
  const risePDF = await PDFDocument.load(await fs.readFile(riseNative));
  const riseAnnotation = risePDF.context.lookup(
    risePDF.getPage(0).node.Annots().get(0),
    PDFDict,
  );
  assert.equal(
    riseAnnotation.lookup(PDFName.of("Subtype"), PDFName).asString(),
    "/PolyLine",
  );
  assert.equal(riseAnnotation.has(PDFName.of("IT")), false);
  assert.equal(riseAnnotation.has(PDFName.of("Measure")), false);
  assert.match(
    riseAnnotation.lookup(PDFName.of("Contents"), PDFHexString).decodeText(),
    /Rise\/drop 6'-0"/,
  );
  await page.getByLabel("PDF export mode").selectOption("flattened");
  const riseFlat = await saveMeasurementFile(
    "riser-flattened.pdf",
    "Export PDF",
    /^PDF exported with visible markups flattened/,
  );
  const flatRisePDF = await PDFDocument.load(await fs.readFile(riseFlat));
  assert.equal(flatRisePDF.getPage(0).node.Annots()?.size() ?? 0, 0);
  await page.getByLabel("Open PDF or project").setInputFiles(riseNative);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await expectRiseDropCaptions(page);
  console.log(
    "Polylength rise/drop passed with anisotropic calibration, unit switching, undo and reset, recalculation, project and annotated PDF reopen, and flattened export.",
  );
  console.log("Checking Area and Volume cutouts and both PDF exports.");
  const cutoutOriginal = await verifyCutouts(page);
  const cutoutProject = await saveMeasurementFile(
    "floor-openings.ops",
    "Save project",
    "Editable project saved",
  );
  const cutoutArchive = await JSZip.loadAsync(await fs.readFile(cutoutProject));
  assert.deepEqual(
    await cutoutArchive.file("document.pdf").async("uint8array"),
    cutoutOriginal,
  );
  const storedCutouts = JSON.parse(
    await cutoutArchive.file("project.json").async("string"),
  );
  assert.equal(storedCutouts.version, 23);
  await page.getByLabel("Open PDF or project").setInputFiles(cutoutProject);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await expectCutoutQuantities(page);
  await page.getByLabel("PDF export mode").selectOption("annotations");
  const cutoutNative = await saveMeasurementFile(
    "floor-openings-annotated.pdf",
    "Export PDF",
    /^PDF exported with editable annotation objects/,
  );
  const cutoutPDF = await PDFDocument.load(await fs.readFile(cutoutNative));
  const cutoutAnnotations = cutoutPDF.getPage(0).node.Annots();
  assert.equal(cutoutAnnotations.size(), 3);
  for (const index of [1, 2]) {
    const annotation = cutoutPDF.context.lookup(
      cutoutAnnotations.get(index),
      PDFDict,
    );
    assert.equal(
      annotation.lookup(PDFName.of("Subtype"), PDFName).asString(),
      "/Stamp",
    );
    for (const field of ["IT", "Measure", "Vertices", "IC"])
      assert.equal(annotation.has(PDFName.of(field)), false);
    assert.equal(annotation.has(PDFName.of("AP")), true);
    const metadata = JSON.parse(
      annotation.lookup(PDFName.of("OpenPlan"), PDFHexString).decodeText(),
    );
    assert.equal(metadata.version, 16);
    assert.deepEqual(
      metadata.markup.cutouts,
      storedCutouts.markups[index].cutouts,
    );
    assert.equal(metadata.markup.cutouts.length, 1);
  }
  await page.getByLabel("PDF export mode").selectOption("flattened");
  const cutoutFlat = await saveMeasurementFile(
    "floor-openings-flattened.pdf",
    "Export PDF",
    /^PDF exported with visible markups flattened/,
  );
  const flatCutoutPDF = await PDFDocument.load(await fs.readFile(cutoutFlat));
  assert.equal(flatCutoutPDF.getPage(0).node.Annots()?.size() ?? 0, 0);
  await page.getByLabel("Open PDF or project").setInputFiles(cutoutNative);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await expectCutoutQuantities(page);
  console.log(
    "Area and Volume cutouts passed with net quantities, vertex edits, invalid-edit rejection, undo, preserved originals, native project and annotation reopen, and flattened export.",
  );
  console.log(
    "Checking overlapping, edge-crossing and fully removing cutouts.",
  );
  const booleanOriginal = await verifyAdvancedCutouts(page);
  const booleanProject = await saveMeasurementFile(
    "boolean-cutouts.ops",
    "Save project",
    "Editable project saved",
  );
  const booleanArchive = await JSZip.loadAsync(
    await fs.readFile(booleanProject),
  );
  assert.deepEqual(
    await booleanArchive.file("document.pdf").async("uint8array"),
    booleanOriginal,
  );
  const storedBoolean = JSON.parse(
    await booleanArchive.file("project.json").async("string"),
  );
  assert.equal(storedBoolean.version, 23);
  assert.equal(storedBoolean.markups[1].cutouts.length, 2);
  assert.equal(storedBoolean.markups[2].cutouts.length, 1);
  assert.equal(storedBoolean.markups[2].showCaption, false);
  await page.getByLabel("Open PDF or project").setInputFiles(booleanProject);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await expectAdvancedCutouts(page);
  await page.getByLabel("PDF export mode").selectOption("annotations");
  const booleanNative = await saveMeasurementFile(
    "boolean-cutouts-annotated.pdf",
    "Export PDF",
    /^PDF exported with editable annotation objects/,
  );
  const booleanPDF = await PDFDocument.load(await fs.readFile(booleanNative));
  const booleanAnnotations = booleanPDF.getPage(0).node.Annots();
  assert.equal(booleanAnnotations.size(), 3);
  for (const index of [1, 2]) {
    const stamp = booleanPDF.context.lookup(
      booleanAnnotations.get(index),
      PDFDict,
    );
    assert.equal(
      stamp.lookup(PDFName.of("Subtype"), PDFName).asString(),
      "/Stamp",
    );
    assert.equal(stamp.has(PDFName.of("AP")), true);
    for (const field of ["IT", "Measure", "Vertices", "IC", "BS"])
      assert.equal(stamp.has(PDFName.of(field)), false);
    const metadata = JSON.parse(
      stamp.lookup(PDFName.of("OpenPlan"), PDFHexString).decodeText(),
    );
    assert.equal(metadata.version, 16);
    assert.deepEqual(
      metadata.markup.cutouts,
      storedBoolean.markups[index].cutouts,
    );
    const comment = stamp
      .lookup(PDFName.of("Contents"), PDFHexString)
      .decodeText();
    if (index === 1)
      assert.match(comment, /Total cutout deduction 24 ft²\nNet area 36 ft²/);
    else {
      assert.match(
        comment,
        /Total cutout deduction 60 ft²\nNet area 0 ft²\nNet volume 0 ft³/,
      );
      const rect = stamp.lookup(PDFName.of("Rect"), PDFArray);
      assert.deepEqual(
        rect.asArray().map((coordinate) => coordinate.asNumber()),
        [48, 127, 97, 185],
      );
    }
  }
  await page.getByLabel("PDF export mode").selectOption("flattened");
  const booleanFlat = await saveMeasurementFile(
    "boolean-cutouts-flattened.pdf",
    "Export PDF",
    /^PDF exported with visible markups flattened/,
  );
  const flatBooleanPDF = await PDFDocument.load(await fs.readFile(booleanFlat));
  assert.equal(flatBooleanPDF.getPage(0).node.Annots()?.size() ?? 0, 0);
  await page.getByLabel("Open PDF or project").setInputFiles(booleanNative);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await expectAdvancedCutouts(page);
  console.log(
    "Boolean cutouts passed with overlapping footprints deducted once, separate islands, editable zero material, source-anchored Stamp and flattened export.",
  );
  console.log(
    "Checking editable ellipse cutouts, curve bounds and both PDF exports.",
  );
  const ellipseOriginal = await verifyEllipseCutouts(page);
  const ellipseProject = await saveMeasurementFile(
    "ellipse-cutouts.ops",
    "Save project",
    "Editable project saved",
  );
  const ellipseArchive = await JSZip.loadAsync(
    await fs.readFile(ellipseProject),
  );
  assert.deepEqual(
    await ellipseArchive.file("document.pdf").async("uint8array"),
    ellipseOriginal,
  );
  const storedEllipses = JSON.parse(
    await ellipseArchive.file("project.json").async("string"),
  );
  assert.equal(storedEllipses.version, 23);
  assert.deepEqual(storedEllipses.markups[1].cutouts[0], {
    kind: "ellipse",
    center: { x: 68, y: 84 },
    axisA: { x: 77, y: 84 },
    axisB: { x: 68, y: 93 },
  });
  assert.equal(storedEllipses.markups[1].cutouts.length, 2);
  assert.equal(storedEllipses.markups[2].cutouts[0].kind, "ellipse");
  await page.getByLabel("Open PDF or project").setInputFiles(ellipseProject);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await expectEllipseCutouts(page);
  await page.getByLabel("PDF export mode").selectOption("annotations");
  const ellipseNative = await saveMeasurementFile(
    "ellipse-cutouts-annotated.pdf",
    "Export PDF",
    /^PDF exported with editable annotation objects/,
  );
  const ellipsePDF = await PDFDocument.load(await fs.readFile(ellipseNative));
  const ellipseAnnotations = ellipsePDF.getPage(0).node.Annots();
  assert.equal(ellipseAnnotations.size(), 3);
  for (const index of [1, 2]) {
    const annotation = ellipsePDF.context.lookup(
      ellipseAnnotations.get(index),
      PDFDict,
    );
    assert.equal(
      annotation.lookup(PDFName.of("Subtype"), PDFName).asString(),
      "/Stamp",
    );
    assert.equal(annotation.has(PDFName.of("AP")), true);
    for (const key of ["IT", "Measure", "Vertices", "IC", "BS"])
      assert.equal(annotation.has(PDFName.of(key)), false);
    const metadata = JSON.parse(
      annotation.lookup(PDFName.of("OpenPlan"), PDFHexString).decodeText(),
    );
    assert.equal(metadata.version, 16);
    assert.deepEqual(
      metadata.markup.cutouts,
      storedEllipses.markups[index].cutouts,
    );
    const comment = annotation
      .lookup(PDFName.of("Contents"), PDFHexString)
      .decodeText();
    assert.match(comment, /Net area curve overestimate at most .* ft²/);
    if (index === 2)
      assert.match(comment, /Net volume curve overestimate at most .* ft³/);
    assert.match(comment, /before numeric and display rounding/);
  }
  await page.getByLabel("PDF export mode").selectOption("flattened");
  const ellipseFlat = await saveMeasurementFile(
    "ellipse-cutouts-flattened.pdf",
    "Export PDF",
    /^PDF exported with visible markups flattened/,
  );
  const flatEllipsePDF = await PDFDocument.load(await fs.readFile(ellipseFlat));
  assert.equal(flatEllipsePDF.getPage(0).node.Annots()?.size() ?? 0, 0);
  await page.getByLabel("Open PDF or project").setInputFiles(ellipseNative);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await expectEllipseCutouts(page);
  console.log(
    "Ellipse cutouts passed with independent polygon overlap, editable handles, bounded Area and Volume, preserved source bytes, and both PDF exports.",
  );
  console.log(
    "Checking curved Polylength, length bounds and both PDF exports.",
  );
  const curvedOriginal = await verifyCurvedPolylength(page);
  const curvedProject = await saveMeasurementFile(
    "curved-pipe.ops",
    "Save project",
    "Editable project saved",
  );
  const curvedArchive = await JSZip.loadAsync(await fs.readFile(curvedProject));
  assert.deepEqual(
    await curvedArchive.file("document.pdf").async("uint8array"),
    curvedOriginal,
  );
  const storedCurved = JSON.parse(
    await curvedArchive.file("project.json").async("string"),
  );
  assert.equal(storedCurved.version, 23);
  const [pipe] = storedCurved.markups;
  assert.equal(pipe.riseDropMeters, 2);
  assert.deepEqual(pipe.points, [
    { x: 70, y: 65 },
    { x: 70, y: 95 },
    { x: 86, y: 95 },
  ]);
  assert.equal(Object.keys(pipe.segmentArcs).length, 1);
  assert.ok(Math.abs(pipe.segmentArcs[0].halfSweep - Math.PI / 2) <= 1e-12);
  await page.getByLabel("Open PDF or project").setInputFiles(curvedProject);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await expectCurvedPolylength(page);

  await page.getByLabel("PDF export mode").selectOption("annotations");
  const curvedNative = await saveMeasurementFile(
    "curved-pipe-annotated.pdf",
    "Export PDF",
    /^PDF exported with editable annotation objects/,
  );
  const curvedPDF = await PDFDocument.load(await fs.readFile(curvedNative));
  const curvedAnnots = curvedPDF.getPage(0).node.Annots();
  assert.equal(curvedAnnots.size(), 1);
  const curveStamp = curvedPDF.context.lookup(curvedAnnots.get(0), PDFDict);
  assert.equal(
    curveStamp.lookup(PDFName.of("Subtype"), PDFName).asString(),
    "/Stamp",
  );
  assert.equal(curveStamp.has(PDFName.of("AP")), true);
  for (const key of ["IT", "Measure", "Vertices", "IC", "BS"])
    assert.equal(curveStamp.has(PDFName.of(key)), false);
  const curveMetadata = JSON.parse(
    curveStamp.lookup(PDFName.of("OpenPlan"), PDFHexString).decodeText(),
  );
  assert.equal(curveMetadata.version, 16);
  assert.deepEqual(curveMetadata.markup.segmentArcs, pipe.segmentArcs);
  assert.equal(curveMetadata.markup.riseDropMeters, 2);
  const curvedComment = curveStamp
    .lookup(PDFName.of("Contents"), PDFHexString)
    .decodeText();
  assert.match(
    curvedComment,
    /Plan length ≈5.23 m\nRise\/drop 2 m\nTotal ≈7.23 m/,
  );
  assert.match(
    curvedComment,
    /Curved Polylength tolerance ±.* m before numeric and display rounding/,
  );

  await page.getByLabel("PDF export mode").selectOption("flattened");
  const curvedFlat = await saveMeasurementFile(
    "curved-pipe-flattened.pdf",
    "Export PDF",
    /^PDF exported with visible markups flattened/,
  );
  const flatCurvedPDF = await PDFDocument.load(await fs.readFile(curvedFlat));
  assert.equal(flatCurvedPDF.getPage(0).node.Annots()?.size() ?? 0, 0);
  await page.getByLabel("Open PDF or project").setInputFiles(curvedNative);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await expectCurvedPolylength(page);
  console.log(
    "Curved Polylength passed with pinned curves, native keyboard and pointer edits, independent X/Y scale, preserved rise/drop, bounds, and both PDF exports.",
  );
  console.log(
    "Checking dedicated Arc placement, handles, refit and both PDF exports.",
  );
  const arcOriginal = await verifyArcMarkup(page);
  const arcProject = await saveMeasurementFile(
    "arc-layout.ops",
    "Save project",
    "Editable project saved",
  );
  const arcArchive = await JSZip.loadAsync(await fs.readFile(arcProject));
  assert.deepEqual(
    await arcArchive.file("document.pdf").async("uint8array"),
    arcOriginal,
  );
  const storedArc = JSON.parse(
    await arcArchive.file("project.json").async("string"),
  );
  assert.equal(storedArc.version, 23);
  const drawnArc = storedArc.markups.find((markup) => markup.kind === "arc");
  assert.deepEqual(drawnArc.points, expectedArcGeometry.points);
  assert.equal(drawnArc.calibration, undefined);
  const geometry = drawnArc.segmentArcs[0];
  assert.ok(
    Math.abs(geometry.midpoint.x - expectedArcGeometry.midpoint.x) < 1e-9,
  );
  assert.ok(
    Math.abs(geometry.midpoint.y - expectedArcGeometry.midpoint.y) < 1e-9,
  );
  assert.ok(
    Math.abs(geometry.halfSweep - expectedArcGeometry.halfSweep) < 1e-12,
  );
  await page.getByLabel("Open PDF or project").setInputFiles(arcProject);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await expectArcMarkup(page);

  await page.getByLabel("PDF export mode").selectOption("annotations");
  const arcNative = await saveMeasurementFile(
    "arc-annotated.pdf",
    "Export PDF",
    /^PDF exported with editable annotation objects/,
  );
  const arcPDF = await PDFDocument.load(await fs.readFile(arcNative));
  const arcAnnots = arcPDF.getPage(0).node.Annots();
  assert.equal(arcAnnots.size(), 2);
  const arcStamp = arcPDF.context.lookup(arcAnnots.get(1), PDFDict);
  assert.equal(
    arcStamp.lookup(PDFName.of("Subtype"), PDFName).asString(),
    "/Stamp",
  );
  assert.equal(
    arcStamp.lookup(PDFName.of("Name"), PDFName).asString(),
    "/OpenPlanArc",
  );
  assert.equal(
    arcStamp.lookup(PDFName.of("Contents"), PDFHexString).decodeText(),
    "Clearance arc",
  );
  assert.equal(arcStamp.has(PDFName.of("AP")), true);
  for (const key of ["IT", "Measure", "Vertices", "L", "BS", "IC"])
    assert.equal(arcStamp.has(PDFName.of(key)), false);
  const arcMetadata = JSON.parse(
    arcStamp.lookup(PDFName.of("OpenPlan"), PDFHexString).decodeText(),
  );
  assert.equal(arcMetadata.version, 16);
  assert.equal(arcMetadata.markup.kind, "arc");
  assert.deepEqual(arcMetadata.markup.calibration, {
    kind: "imported",
    scale: null,
  });
  assert.deepEqual(arcMetadata.markup.segmentArcs, drawnArc.segmentArcs);

  await page.getByLabel("PDF export mode").selectOption("flattened");
  const arcFlat = await saveMeasurementFile(
    "arc-flattened.pdf",
    "Export PDF",
    /^PDF exported with visible markups flattened/,
  );
  const flattenedArc = await PDFDocument.load(await fs.readFile(arcFlat));
  assert.equal(flattenedArc.getPage(0).node.Annots()?.size() ?? 0, 0);
  await page.getByLabel("Open PDF or project").setInputFiles(arcNative);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await expectArcMarkup(page);
  console.log(
    "Dedicated Arc passed with three-point input, native keyboard and pointer edits, major sweep, no quantities, preserved source bytes, and both PDF exports.",
  );
  console.log(
    "Checking local PNG and EXIF JPEG markup in the native renderer.",
  );
  const imageInput = await verifyImageMarkup(page);
  const imageProjectPath = await saveMeasurementFile(
    "image-detail.ops",
    "Save project",
    "Editable project saved",
  );
  const imageArchive = await JSZip.loadAsync(
    await fs.readFile(imageProjectPath),
  );
  assert.deepEqual(
    await imageArchive.file("document.pdf").async("uint8array"),
    imageInput.bytes,
  );
  const imageProject = JSON.parse(
    await imageArchive.file("project.json").async("string"),
  );
  assert.equal(imageProject.version, 23);
  assert.equal(Object.keys(imageProject.imageAssets).length, 2);
  for (const [index, image] of imageProject.markups.entries())
    assert.deepEqual(
      Buffer.from(
        imageProject.imageAssets[image.imageAssetId].base64,
        "base64",
      ),
      imageInput.files[index].buffer,
    );
  await page.getByLabel("Open PDF or project").setInputFiles(imageProjectPath);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await expectImages(page);
  await page.getByLabel("PDF export mode").selectOption("annotations");
  const imageAnnotated = await saveMeasurementFile(
    "image-annotated.pdf",
    "Export PDF",
    /^PDF exported with editable annotation objects/,
  );
  const imagePdf = await PDFDocument.load(await fs.readFile(imageAnnotated));
  const imageAnnots = imagePdf.getPage(0).node.Annots();
  assert.equal(imageAnnots.size(), 2);
  for (let i = 0; i < imageAnnots.size(); i++) {
    const stamp = imageAnnots.lookup(i, PDFDict);
    assert.equal(
      stamp.lookup(PDFName.of("Name"), PDFName).asString(),
      "/OpenPlanImage",
    );
    assert.deepEqual(
      Buffer.from(stamp.lookup(PDFName.of("OpenPlanImageAsset")).getContents()),
      imageInput.files[i].buffer,
    );
  }
  await page.getByLabel("PDF export mode").selectOption("flattened");
  const imageFlat = await saveMeasurementFile(
    "image-flattened.pdf",
    "Export PDF",
    /^PDF exported/,
  );
  const flattenedImages = await PDFDocument.load(await fs.readFile(imageFlat));
  assert.equal(flattenedImages.getPage(0).node.Annots()?.size() ?? 0, 0);
  await page.getByLabel("Open PDF or project").setInputFiles(imageAnnotated);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await expectImages(page);
  console.log(
    "Image workflow passed with exact original bytes, native app editing, archived project and both PDF modes.",
  );
  console.log(
    "Checking rectangular raster Snapshot placement and original preservation.",
  );
  const snapshotSource = await captureAndPlaceSnapshot(page);
  const snapshotFile = await saveMeasurementFile(
    "snapshot-detail.ops",
    "Save project",
    "Editable project saved",
  );
  const snapshotArchive = await JSZip.loadAsync(
    await fs.readFile(snapshotFile),
  );
  assert.deepEqual(
    await snapshotArchive.file("document.pdf").async("uint8array"),
    snapshotSource,
  );
  const snapshotProject = JSON.parse(
    await snapshotArchive.file("project.json").async("string"),
  );
  const snapshotImage = snapshotProject.markups[0];
  assert.equal(snapshotImage.kind, "image");
  assert.equal(snapshotImage.calibration, undefined);
  const snapshotAsset = snapshotProject.imageAssets[snapshotImage.imageAssetId];
  assert.equal(snapshotAsset.mediaType, "image/png");
  assert.deepEqual([snapshotAsset.width, snapshotAsset.height], [302, 177]);
  assert.ok(
    Math.abs(
      Math.hypot(
        snapshotImage.points[1].x - snapshotImage.points[0].x,
        snapshotImage.points[1].y - snapshotImage.points[0].y,
      ) *
        2 -
        144.5,
    ) < 0.01,
  );
  await page.getByLabel("Open PDF or project").setInputFiles(snapshotFile);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await expect(
    page.getByTestId("drawing-surface").locator("[data-image-frame] image"),
  ).toHaveCount(1);
  console.log(
    "Raster Snapshot passed with cropped paper dimensions, an exact PNG asset, original PDF preservation and project reopen.",
  );
  console.log(
    "Checking standalone Text box on cold fonts and both PDF exports.",
  );
  const textBoxOriginal = await verifyTextBox(page);
  const textBoxProject = await saveMeasurementFile(
    "text-box-layout.ops",
    "Save project",
    "Editable project saved",
  );
  const textBoxArchive = await JSZip.loadAsync(
    await fs.readFile(textBoxProject),
  );
  assert.deepEqual(
    await textBoxArchive.file("document.pdf").async("uint8array"),
    textBoxOriginal,
  );
  const storedTextBox = JSON.parse(
    await textBoxArchive.file("project.json").async("string"),
  );
  assert.equal(storedTextBox.version, 23);
  const [drawnTextBox] = storedTextBox.markups;
  assert.equal(drawnTextBox.kind, "text-box");
  assert.equal(drawnTextBox.points.length, 3);
  assert.equal(drawnTextBox.text, boxText);
  assert.deepEqual(drawnTextBox.textBox, { fontSize: 12, alignment: "center" });
  assert.equal(Object.hasOwn(drawnTextBox, "callout"), false);
  await page.getByLabel("Open PDF or project").setInputFiles(textBoxProject);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await expectTextBox(page);
  await page.getByLabel("PDF export mode").selectOption("annotations");
  const textBoxNative = await saveMeasurementFile(
    "text-box-annotated.pdf",
    "Export PDF",
    /^PDF exported with editable annotation objects/,
  );
  const textBoxPDF = await PDFDocument.load(await fs.readFile(textBoxNative));
  const textBoxAnnots = textBoxPDF.getPage(0).node.Annots();
  assert.equal(textBoxAnnots.size(), 1);
  const textBoxStamp = textBoxPDF.context.lookup(textBoxAnnots.get(0), PDFDict);
  assert.equal(
    textBoxStamp.lookup(PDFName.of("Subtype"), PDFName).asString(),
    "/Stamp",
  );
  assert.equal(
    textBoxStamp.lookup(PDFName.of("Name"), PDFName).asString(),
    "/OpenPlanTextBox",
  );
  assert.equal(
    textBoxStamp.lookup(PDFName.of("Contents"), PDFHexString).decodeText(),
    boxText,
  );
  assert.equal(textBoxStamp.has(PDFName.of("AP")), true);
  assert.equal(textBoxStamp.has(PDFName.of("CL")), false);
  const textBoxMetadata = JSON.parse(
    textBoxStamp.lookup(PDFName.of("OpenPlan"), PDFHexString).decodeText(),
  );
  assert.equal(textBoxMetadata.version, 16);
  assert.deepEqual(textBoxMetadata.markup.points, drawnTextBox.points);
  assert.deepEqual(textBoxMetadata.markup.calibration, {
    kind: "imported",
    scale: null,
  });
  await page.getByLabel("PDF export mode").selectOption("flattened");
  const textBoxFlat = await saveMeasurementFile(
    "text-box-flattened.pdf",
    "Export PDF",
    /^PDF exported with visible markups flattened/,
  );
  assert.equal(
    (await PDFDocument.load(await fs.readFile(textBoxFlat)))
      .getPage(0)
      .node.Annots()
      ?.size() ?? 0,
    0,
  );
  await page.getByLabel("Open PDF or project").setInputFiles(textBoxNative);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await expectTextBox(page);
  console.log(
    "Text box passed with native typing Undo, fit/resize, original bytes, and both leader-free PDF appearances.",
  );

  console.log("Checking editable multiline Callouts and both PDF exports.");
  const calloutOriginal = await verifyCallout(page);
  const calloutProject = await saveMeasurementFile(
    "callout-layout.ops",
    "Save project",
    "Editable project saved",
  );
  const calloutArchive = await JSZip.loadAsync(
    await fs.readFile(calloutProject),
  );
  assert.deepEqual(
    await calloutArchive.file("document.pdf").async("uint8array"),
    calloutOriginal,
  );
  const storedCallout = JSON.parse(
    await calloutArchive.file("project.json").async("string"),
  );
  assert.equal(storedCallout.version, 23);
  const drawnCallout = storedCallout.markups.find(
    (markup) => markup.kind === "callout",
  );
  assert.equal(drawnCallout.text, calloutText);
  assert.deepEqual(drawnCallout.callout, { fontSize: 12, alignment: "right" });
  await page.getByLabel("Open PDF or project").setInputFiles(calloutProject);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await expectCallout(page);
  await page.getByLabel("PDF export mode").selectOption("annotations");
  const calloutNative = await saveMeasurementFile(
    "callout-annotated.pdf",
    "Export PDF",
    /^PDF exported with editable annotation objects/,
  );
  const calloutPDF = await PDFDocument.load(await fs.readFile(calloutNative));
  const calloutAnnots = calloutPDF.getPage(0).node.Annots();
  assert.equal(calloutAnnots.size(), 1);
  const calloutStamp = calloutPDF.context.lookup(calloutAnnots.get(0), PDFDict);
  assert.equal(
    calloutStamp.lookup(PDFName.of("Subtype"), PDFName).asString(),
    "/Stamp",
  );
  assert.equal(
    calloutStamp.lookup(PDFName.of("Name"), PDFName).asString(),
    "/OpenPlanCallout",
  );
  assert.equal(
    calloutStamp.lookup(PDFName.of("Contents"), PDFHexString).decodeText(),
    calloutText,
  );
  assert.equal(calloutStamp.has(PDFName.of("AP")), true);
  const calloutMetadata = JSON.parse(
    calloutStamp.lookup(PDFName.of("OpenPlan"), PDFHexString).decodeText(),
  );
  assert.equal(calloutMetadata.version, 16);
  assert.deepEqual(calloutMetadata.markup.calibration, {
    kind: "imported",
    scale: null,
  });
  assert.deepEqual(calloutMetadata.markup.points, drawnCallout.points);
  await page.getByLabel("PDF export mode").selectOption("flattened");
  const calloutFlat = await saveMeasurementFile(
    "callout-flattened.pdf",
    "Export PDF",
    /^PDF exported with visible markups flattened/,
  );
  assert.equal(
    (await PDFDocument.load(await fs.readFile(calloutFlat)))
      .getPage(0)
      .node.Annots()
      ?.size() ?? 0,
    0,
  );
  await page.getByLabel("Open PDF or project").setInputFiles(calloutNative);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await expectCallout(page);
  console.log(
    "Callout passed with construction symbols, native text Undo/Redo, overflow repair, geometry handles, preserved originals and both PDF exports.",
  );
  console.log(
    "Checking visible markup snapping, interrupted drags and saved coordinates.",
  );
  const snapOriginal = await verifyMarkupSnapping(page);
  const snapProject = await saveMeasurementFile(
    "snap-verified.ops",
    "Save project",
    "Editable project saved",
  );
  const snapArchive = await JSZip.loadAsync(await fs.readFile(snapProject));
  assert.deepEqual(
    await snapArchive.file("document.pdf").async("uint8array"),
    snapOriginal,
  );
  const storedSnap = JSON.parse(
    await snapArchive.file("project.json").async("string"),
  );
  assert.equal(storedSnap.version, 23);
  assert.equal(Object.hasOwn(storedSnap, "snapToMarkup"), false);
  assert.equal(Object.hasOwn(storedSnap, "snapGuide"), false);
  assert.equal(Object.hasOwn(storedSnap, "snapToContent"), false);
  assert.deepEqual(
    snapMarkupsAfterReopen(storedSnap.markups),
    expectedSnapMarkups,
  );
  await page.getByLabel("Open PDF or project").setInputFiles(snapProject);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await expect(
    page.getByRole("checkbox", { name: "Snap to Markup", exact: true }),
  ).not.toBeChecked();
  await expect(page.getByTestId("markup-snap-guide")).toHaveCount(0);
  await expect(page.locator("tbody tr")).toHaveCount(storedSnap.markups.length);
  console.log(
    "Snap to Content and Snap to Markup passed with fixed CSS radius, visible features, Shift, capture cancellation, vertex and arc edits, Undo, and exact saved PDF points.",
  );
  console.log("Checking wall area, opening deductions and both PDF exports.");
  const wallOriginal = await verifyWallArea(page, {
    nativeEdit: (command) =>
      app.evaluate(
        ({ Menu }, id) => Menu.getApplicationMenu().getMenuItemById(id).click(),
        command,
      ),
  });
  const wallProject = await saveMeasurementFile(
    "west-walls.ops",
    "Save project",
    "Editable project saved",
  );
  const wallArchive = await JSZip.loadAsync(await fs.readFile(wallProject));
  assert.deepEqual(
    await wallArchive.file("document.pdf").async("uint8array"),
    wallOriginal,
  );
  const storedWall = JSON.parse(
    await wallArchive.file("project.json").async("string"),
  );
  assert.equal(storedWall.version, 23);
  assert.equal(storedWall.markups[0].wall.heightMeters, 8 * 0.3048);
  assert.equal(storedWall.markups[0].wall.openings.length, 2);
  await page.getByLabel("Open PDF or project").setInputFiles(wallProject);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await expectWallArea(page);
  await page.getByLabel("PDF export mode").selectOption("annotations");
  const wallNative = await saveMeasurementFile(
    "west-walls-annotated.pdf",
    "Export PDF",
    /^PDF exported with editable annotation objects/,
  );
  const wallPDF = await PDFDocument.load(await fs.readFile(wallNative));
  const wallAnnotations = wallPDF.getPage(0).node.Annots();
  assert.equal(wallAnnotations.size(), 1);
  const wallStamp = wallPDF.context.lookup(wallAnnotations.get(0), PDFDict);
  assert.equal(
    wallStamp.lookup(PDFName.of("Subtype"), PDFName).asString(),
    "/Stamp",
  );
  assert.equal(wallStamp.has(PDFName.of("AP")), true);
  for (const field of ["IT", "Measure", "Vertices", "IC", "BS"])
    assert.equal(wallStamp.has(PDFName.of(field)), false);
  const wallMetadata = JSON.parse(
    wallStamp.lookup(PDFName.of("OpenPlan"), PDFHexString).decodeText(),
  );
  assert.equal(wallMetadata.version, 16);
  assert.deepEqual(wallMetadata.markup.wall, storedWall.markups[0].wall);
  assert.match(
    wallStamp.lookup(PDFName.of("Contents"), PDFHexString).decodeText(),
    /Opening deductions 25 ft²\nDoors: .*\nWindows: .*\nNet wall area 71 ft²/,
  );
  await page.getByLabel("PDF export mode").selectOption("flattened");
  const wallFlat = await saveMeasurementFile(
    "west-walls-flattened.pdf",
    "Export PDF",
    /^PDF exported with visible markups flattened/,
  );
  const flatWallPDF = await PDFDocument.load(await fs.readFile(wallFlat));
  assert.equal(flatWallPDF.getPage(0).node.Annots()?.size() ?? 0, 0);
  await page.getByLabel("Open PDF or project").setInputFiles(wallNative);
  await page.getByText("Document opened locally", { exact: true }).waitFor();
  await expectWallArea(page);
  console.log(
    "Wall area passed with exact height and openings, modal keyboard and native Undo isolation, closure and caption Undo, unavailable recalculation, project and Stamp reopen, and flattened export.",
  );
  console.log("Checking desktop printing and print-window cleanup.");
  await verifyDesktopPrinting(app, page);
  console.log(
    "Desktop printing passed: current/selected/all included sheets, working order, crop/rotation/UserUnit physical sizes, visible markups and native print flags, cancellation, failure and window cleanup. Physical printer dispatch was intercepted.",
  );
  assert.deepEqual(errors, []);
} finally {
  try {
    console.log("Restoring the verifier's clipboard state.");
    await app.evaluate(async ({ clipboard }) => {
      if (
        globalThis.__openplanSavedClipboard &&
        globalThis.__openplanOwnedClipboard === (await clipboard.readText())
      ) {
        if (globalThis.__openplanSavedClipboard.length)
          await clipboard.write(globalThis.__openplanSavedClipboard);
        else await clipboard.clear();
      }
    });
  } finally {
    try {
      // The verifier owns these generated test documents; discard any remaining
      // unsaved test edits when closing instead of blocking on a native dialog.
      console.log("Preparing the workspace to close.");
      await app.evaluate(({ dialog }) => {
        dialog.showMessageBoxSync = () => 1;
      });
    } finally {
      console.log("Closing Electron.");
      await app.close();
      console.log("Electron closed. Removing the isolated profile.");
      await fs.rm(profile, { recursive: true, force: true });
    }
  }
}
console.log(
  "Desktop smoke passed: sandboxed PDF viewing, native project save/reopen, cancellation, editable PDF export/reopen, native sheet extraction, PDF insertion, original-file recovery, bookmark navigation and PDF links/exact destinations/view history/content fit and non-destructive crop save/export/reopen, fixed scale-region measurements, scale presets, batch assignment, region boundary redraw, native viewport import/export/reopen, foreign measurement conversion/project reopening, system markup clipboard, multi-selection batch edit/delete/undo and persistent group save/reopen/copy/paste and tool-library save/reload/place/export/import, PDF text selection and toolbar/native menu clipboard copying, text annotation save/export/reopen and native input/project undo/redo and PDF search navigation/highlight cleanup and blank-sheet insertion/undo/redo/save/reopen and independent sheet duplication/original provenance/undo/redo/native save/reopen and sheet replacement/review/markup transfer/revision history/undo/redo/native save/reopen and automatic alignment/proposal review/native export/evidence preservation and drawing differences/worker detection/editable cloud PDF/native CSV/save cancellation and drawing overlays/native layered PDF export/save cancellation/editor preservation and side-by-side review/linked views/view-only rotation/editor return and independent document tabs/native File commands/Save All/background-close protection/save-and-close cancellation and batch crop/review/physical margins/undo/redo/native save/reopen/source-crop restoration in an isolated profile.",
);
