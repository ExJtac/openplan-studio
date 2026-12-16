import { expect, test } from "vitest";
import { PDFDocument, PDFName, PDFDict, PDFArray, PDFPageLeaf } from "pdf-lib";
import { cropFixture } from "../../tests/fixtures/crops";
import {
  emptyProject,
  axisRatioScale,
  ratioScale,
  markupScale,
  scaleRatios,
} from "../model";
import { saveProject, loadProject } from "../project";
import { copySheets, pasteSheets } from "./sheet-clipboard";

async function destination() {
  const pdf = await PDFDocument.create();
  pdf.addPage([500, 500]);
  const project = emptyProject("Destination.pdf");
  project.scales[0] = axisRatioScale(48, 96, "ft", 1, 0);
  return { project, pdf: await pdf.save(), originals: {} };
}
const frame = { userUnit: 1, rotation: 0 };

test("page copies carry working edits, selected PDF sheets only and independent identities through repeated paste and reopen", async () => {
  const { source, project } = await cropFixture();
  project.pageOrder = [1, 3, 0];
  project.rotations[0] = 90;
  project.crops[0] = { x: 100, y: 120, width: 300, height: 200 };
  const original = source.slice();
  const clip = await copySheets(
    { project, pdf: source, originals: {} },
    [0, 1],
  );
  expect(clip.frames.map((f) => f.rotation)).toEqual([90, 90]);
  const extracted = await PDFDocument.load(clip.bytes);
  expect(extracted.getPageCount()).toBe(2);
  expect(
    extracted.context
      .enumerateIndirectObjects()
      .filter(([, obj]) => obj instanceof PDFPageLeaf),
  ).toHaveLength(2);
  expect(extracted.getPage(0).getRotation().angle).toBe(90);
  expect(extracted.getPage(1).node.Annots()?.size() ?? 0).toBe(0);
  const base = await destination();
  const first = await pasteSheets(base, 0, clip, "all", frame, true);
  const pasted = first.snapshot.project;
  expect(pasted.pageOrder).toEqual([1, 2, 0]);
  expect(pasted.crops[2]).toEqual(project.crops[0]);
  expect(pasted.rotations[2]).toBe(90);
  expect(scaleRatios(pasted.scales[1], 1.5, 90).horizontal).toBeCloseTo(48);
  expect(scaleRatios(pasted.scales[1], 1.5, 90).vertical).toBeCloseTo(96);
  expect(
    markupScale(
      pasted.markups.find((m) => m.page === 1 && m.kind === "length")!,
      pasted.scales[1],
    )?.metersPerPoint,
  ).toBeCloseTo(0.01);
  expect(base.project.markups).toHaveLength(0);
  expect(source).toEqual(original);
  const second = await pasteSheets(first.snapshot, 0, clip, "keep", frame);
  const { pdf, project: next, originals } = second.snapshot;
  expect(next.pageOrder).toEqual([1, 2, 0, 3, 4]);
  expect(next.scales[3]).toEqual(project.scales[1]);
  expect(
    new Set([...next.markups, ...project.markups].map((m) => m.id)).size,
  ).toBe(next.markups.length + project.markups.length);
  expect(next.markups).toHaveLength(clip.edits.markups.length * 2);
  expect(next.sourceDocuments?.map((doc) => doc.pageCount)).toEqual([1, 2, 2]);
  const saved = await saveProject(next, pdf, originals);
  const reopened = await loadProject(saved.buffer as ArrayBuffer);
  expect(reopened.project).toEqual(next);
});

test("preserves local links within the selection, omits links outside and fills only missing scales", async () => {
  const pdf = await PDFDocument.create();
  const pages = [0, 1, 2].map(() => pdf.addPage([400, 300]));
  for (const target of [pages[1], pages[2]]) {
    const link = pdf.context.obj({
      Type: "Annot",
      Subtype: "Link",
      Rect: [0, 0, 10, 10],
      Dest: [target.ref, "Fit"],
    });
    pages[0].node.addAnnot(pdf.context.register(link));
  }
  const project = emptyProject("Source.pdf");
  project.scales[0] = ratioScale(100, "m");
  const source = { project, pdf: await pdf.save(), originals: {} };
  await expect(copySheets(source, [2, 2])).rejects.toThrow();
  const clip = await copySheets(source, [0, 1]);
  expect(clip.warnings.length).toBeGreaterThan(0);
  const base = await destination();
  const { snapshot } = await pasteSheets(base, 0, clip, "missing", frame);
  expect(snapshot.project.scales[1]).toEqual(project.scales[0]);
  expect(snapshot.project.scales[2]).toEqual(base.project.scales[0]);
  const result = await PDFDocument.load(snapshot.pdf);
  const links = result.getPage(1).node.Annots()!;
  expect(
    links.lookup(0, PDFDict).lookup(PDFName.of("Dest"), PDFArray).get(0),
  ).toBe(result.getPage(2).ref);
  expect(links.lookup(1, PDFDict).has(PDFName.of("Dest"))).toBe(false);
});

test("pasted viewport measurements follow the new region and survive saving", async () => {
  const { viewportFixture } = await import("../../tests/fixtures/viewports");
  const { inspectAnnotations } = await import("../annotation-data");
  const { calibrationForMarkup, measurement } = await import("../model");
  const pdf = await viewportFixture();
  const { project } = await inspectAnnotations(pdf, "Regions.pdf");
  const { project: drawing } = await cropFixture();
  const mark = {
    ...drawing.markups[0],
    points: [
      { x: 200, y: 150 },
      { x: 100, y: 150 },
    ],
  };
  mark.calibration = calibrationForMarkup(project, mark);
  project.markups.push(mark);
  const clip = await copySheets({ project, pdf, originals: {} }, [0]);
  const { snapshot } = await pasteSheets(
    await destination(),
    0,
    clip,
    "all",
    frame,
  );
  const copy = snapshot.project.markups[0];
  expect(measurement(copy)).toEqual(measurement(mark));
  expect(copy.calibration).not.toEqual(mark.calibration);
  expect(copy.calibration?.kind).toBe("region");
  if (copy.calibration?.kind !== "region") throw new Error("Missing region");
  const id = copy.calibration.id;
  expect(snapshot.project.scaleRegions.find((r) => r.id === id)?.page).toBe(1);
  expect(
    snapshot.project.viewportSources[1].entries.some((e) => e.regionId === id),
  ).toBe(true);
  const saved = await saveProject(
    snapshot.project,
    snapshot.pdf,
    snapshot.originals,
  );
  expect((await loadProject(saved.buffer as ArrayBuffer)).project).toEqual(
    snapshot.project,
  );
});
