import { expect, test } from "vitest";
import { PDFDocument, PDFName } from "pdf-lib";
import JSZip from "jszip";
import {
  cropBoxSchema,
  emptyProject,
  projectSchema,
  quantitySummary,
  validateProjectPages,
} from "../src/model";
import {
  applyPageCrops,
  pageCropGeometry,
  prepareCropPreview,
} from "../src/page-crop";
import { prepareRenderingSource } from "../src/rendering-source";
import { saveProject, loadProject } from "../src/project";
import { combinePDFs } from "../src/pdf-combine";
import { cropFixture } from "./fixtures/crops";
import { convertNativeAnnotations } from "../src/native-import";

test("cropping derives views without modifying source bytes, markup geometry, scale or native identity", async () => {
  const { source, project } = await cropFixture();
  const original = source.slice(),
    markups = structuredClone(project.markups),
    quantities = quantitySummary(project);
  project.crops[0] = { x: 100, y: 120, width: 300, height: 200 };
  const projected = await PDFDocument.load(
    (await prepareRenderingSource(source, project)).bytes,
  );
  expect(projected.getPage(0).getCropBox()).toEqual(project.crops[0]);
  expect(projected.getPage(0).node.Annots()?.size() ?? 0).toBe(0);
  expect(
    (await PDFDocument.load(source)).getPage(0).node.Annots()?.size(),
  ).toBe(1);
  expect((await PDFDocument.load(source)).getPage(0).getCropBox()).toEqual({
    x: 60,
    y: 80,
    width: 440,
    height: 320,
  });
  expect(source).toEqual(original);
  expect(project.markups).toEqual(markups);
  expect(quantitySummary(project)).toEqual(quantities);
  const saved = await saveProject(project, source),
    loaded = await loadProject(new Uint8Array(saved).buffer);
  expect(loaded.pdf).toEqual(original);
  expect(loaded.project).toEqual(project);
  const preview = await prepareCropPreview(source, project, 0);
  expect(preview.source).toEqual({ x: 60, y: 80, width: 440, height: 320 });
  expect(
    (await PDFDocument.load(preview.bytes)).getPage(0).getCropBox(),
  ).toEqual(preview.media);
  const restored = await PDFDocument.load(
    (await prepareRenderingSource(source, { ...project, crops: {} })).bytes,
  );
  expect(restored.getPage(0).getCropBox()).toEqual(preview.source);
});
test("crop geometry normalizes reversed PDF boxes, intersects source crop and validates all edits before mutation", async () => {
  const pdf = await PDFDocument.create(),
    p = pdf.addPage([500, 400]);
  p.node.set(PDFName.of("MediaBox"), pdf.context.obj([450, 350, -50, -50]));
  p.node.set(PDFName.of("CropBox"), pdf.context.obj([400, 300, -100, -100]));
  expect(pageCropGeometry(p)).toEqual({
    media: { x: -50, y: -50, width: 500, height: 400 },
    source: { x: -50, y: -50, width: 450, height: 350 },
  });
  p.setCropBox(1000, 1000, 10, 10);
  expect(pageCropGeometry(p).source).toEqual(pageCropGeometry(p).media);
  const before = p.getCropBox();
  expect(() =>
    applyPageCrops(pdf, {
      0: { x: 0, y: 0, width: 100, height: 100 },
      1: { x: 0, y: 0, width: 10, height: 10 },
    }),
  ).toThrow(/outside/);
  expect(p.getCropBox()).toEqual(before);
  expect(() =>
    applyPageCrops(pdf, { 0: { x: -51, y: 0, width: 100, height: 100 } }),
  ).toThrow(/inside/);
  for (const value of [
    { x: 0, y: 0, width: 0, height: 10 },
    { x: 0, y: 0, width: Infinity, height: 10 },
    { x: 1e308, y: 0, width: 1e308, height: 10 },
  ])
    expect(cropBoxSchema.safeParse(value).success).toBe(false);
});
test("version migration retains combined-source manifests and rejects unsupported crop versions and inconsistent archives", async () => {
  const { source, project } = await cropFixture();
  const combined = (
    await combinePDFs(
      { project, pdf: source, originals: {} },
      [{ name: "second.pdf", bytes: source }],
      0,
    )
  ).snapshot;
  expect(project).not.toHaveProperty("imageAssets");
  expect(combined.project).not.toHaveProperty("imageAssets");
  const legacyMarkups = combined.project.markups.map(
    ({ calibration: _, ...m }) => m,
  );
  const old = {
    ...combined.project,
    markups: legacyMarkups,
    version: 4,
    pageSources: undefined,
    sourceDocuments: combined.project.sourceDocuments!.map(
      (source, index, sources) => ({
        ...source,
        pageStart: sources
          .slice(0, index)
          .reduce((sum, s) => sum + s.pageCount, 0),
      }),
    ),
    crops: undefined,
  };
  expect(projectSchema.parse(old)).toEqual({
    ...combined.project,
    markups: legacyMarkups,
    crops: {},
  });
  expect(
    projectSchema.safeParse({ ...old, imageAssets: undefined }).success,
  ).toBe(true);
  expect(projectSchema.safeParse({ ...old, imageAssets: {} }).success).toBe(
    false,
  );
  expect(
    projectSchema.safeParse({
      ...old,
      crops: { 0: { x: 100, y: 100, width: 100, height: 100 } },
    }).success,
  ).toBe(false);
  const bad = {
    ...emptyProject("bad"),
    crops: { 4: { x: 0, y: 0, width: 1, height: 1 } },
  };
  expect(() => validateProjectPages(bad, 4)).toThrow(/references/);
  await expect(saveProject(bad, source)).rejects.toThrow(/outside/);
  const zip = await JSZip.loadAsync(await saveProject(project, source));
  zip.file(
    "project.json",
    JSON.stringify({
      ...project,
      crops: { 0: { x: 0, y: 0, width: 999, height: 999 } },
    }),
  );
  await expect(
    loadProject(await zip.generateAsync({ type: "arraybuffer" })),
  ).rejects.toThrow(/inside/);
});
test("crop overrides stay attached to source pages through exclusion, insertion and archived reopening", async () => {
  const { source, project } = await cropFixture();
  project.crops[2] = { x: 100, y: 120, width: 300, height: 200 };
  project.pageOrder = [2, 0];
  const result = (
    await combinePDFs(
      { project, pdf: source, originals: {} },
      [{ name: "incoming.pdf", bytes: source }],
      2,
    )
  ).snapshot;
  expect(result.project.crops).toEqual(project.crops);
  expect(result.project.pageOrder).toEqual([2, 4, 5, 6, 7, 0]);
  const archive = await saveProject(
    result.project,
    result.pdf,
    result.originals,
  );
  const loaded = await loadProject(new Uint8Array(archive).buffer);
  const pdf = await PDFDocument.load(
    (await prepareRenderingSource(loaded.pdf, loaded.project)).bytes,
  );
  expect(pdf.getPage(2).getCropBox()).toEqual(project.crops[2]);
  expect(pdf.getPage(4).getCropBox()).toEqual({
    x: 60,
    y: 80,
    width: 440,
    height: 320,
  });
});
test("document-bound native conversions are verified before crop projection changes PDF bytes", async () => {
  const pdf = await PDFDocument.create(),
    page = pdf.addPage([400, 300]);
  page.node.addAnnot(
    pdf.context.register(
      pdf.context.obj({
        Type: "Annot",
        Subtype: "Square",
        Rect: [100, 100, 200, 200],
        C: [1, 0, 0],
      }),
    ),
  );
  const source = await pdf.save(),
    converted = await convertNativeAnnotations(
      source,
      emptyProject("native.pdf"),
    );
  expect(converted.project.annotationSources[0].scope).toBe("document");
  converted.project.crops[0] = { x: 50, y: 50, width: 250, height: 200 };
  const projected = await PDFDocument.load(
    (await prepareRenderingSource(source, converted.project)).bytes,
  );
  expect(projected.getPage(0).getCropBox()).toEqual(converted.project.crops[0]);
  expect(projected.getPage(0).node.Annots()?.size() ?? 0).toBe(0);
  pdf.getPage(0).setCropBox(0, 0, 300, 300);
  await expect(
    prepareRenderingSource(await pdf.save(), converted.project),
  ).rejects.toThrow(/changed/);
});
