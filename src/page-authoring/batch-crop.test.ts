import { describe, it, expect } from "vitest";
import { PDFDocument, PDFName, PDFNumber, degrees } from "pdf-lib";
import { cropFixture } from "../../tests/fixtures/crops";
import {
  prepareBatchCrop,
  applyBatchCrop,
  reviewBatchCrop,
} from "./batch-crop";
import { saveProject, loadProject } from "../project";

describe("batch crop", () => {
  it("uses physical displayed margins at every rotation and preserves source, annotations, measurements and page order", async () => {
    const { source, project } = await cropFixture();
    project.pageOrder = [3, 1, 0, 2];
    const base = { pdf: source, project, originals: {} },
      before = structuredClone(base);
    const prepared = await prepareBatchCrop(base, [0, 1, 2, 3]);
    expect(prepared.sheets.map((s) => s.page)).toEqual([3, 1, 0, 2]);
    const next = applyBatchCrop(prepared, {
      mode: "margins",
      margins: { left: 72, top: 36, right: 18, bottom: 54 },
    });
    expect(next.project.crops).toEqual({
      0: { x: 88, y: 96, width: 420, height: 300 },
      1: { x: 64, y: 108, width: 420, height: 300 },
      2: { x: 52, y: 84, width: 420, height: 300 },
      3: { x: 76, y: 72, width: 420, height: 300 },
    });
    expect(base).toEqual(before);
    expect(next.pdf).toBe(source);
    expect(next.originals).toBe(base.originals);
    expect({ ...next.project, crops: {} }).toEqual({ ...project, crops: {} });
    const archive = await saveProject(next.project, next.pdf, next.originals);
    const reopened = await loadProject(archive.buffer as ArrayBuffer);
    expect(reopened.project).toEqual(next.project);
    expect(reopened.pdf).toEqual(source);
  });
  it("restores source crops and full media without touching unselected or excluded sheets", async () => {
    const { source, project } = await cropFixture();
    project.pageOrder = [1, 0, 2];
    project.crops = {
      0: { x: 100, y: 120, width: 300, height: 200 },
      3: { x: 100, y: 120, width: 300, height: 200 },
    };
    project.rotations[0] = 90;
    const prepared = await prepareBatchCrop(
      { pdf: source, project, originals: {} },
      [0, 1],
    );
    expect(prepared.sheets.find((s) => s.page === 0)?.margins).toEqual({
      left: 90,
      top: 90,
      right: 150,
      bottom: 180,
    });
    const full = applyBatchCrop(prepared, { mode: "media" });
    expect(full.project.crops[0]).toEqual({
      x: 40,
      y: 60,
      width: 480,
      height: 360,
    });
    const restored = applyBatchCrop(prepared, { mode: "source" });
    expect(restored.project.crops).toEqual({ 3: project.crops[3] });
    expect(
      reviewBatchCrop(prepared, { mode: "source" }).every(
        (s) => s.crop?.width === 440,
      ),
    ).toBe(true);
    await expect(prepareBatchCrop(prepared.base, [3])).rejects.toThrow(
      "included",
    );
    await expect(prepareBatchCrop(prepared.base, [0, 0])).rejects.toThrow(
      "once",
    );
    await expect(prepareBatchCrop(prepared.base, [])).rejects.toThrow(
      "included",
    );
  });
  it("rejects invalid or sheet-erasing margins as one atomic batch", async () => {
    const { source, project } = await cropFixture();
    const prepared = await prepareBatchCrop(
      { pdf: source, project, originals: {} },
      [0, 1],
    );
    const options = {
      mode: "margins" as const,
      margins: { left: 540, top: 0, right: 0, bottom: 0 },
    };
    expect(reviewBatchCrop(prepared, options).map((s) => !!s.error)).toEqual([
      false,
      true,
    ]);
    expect(() => applyBatchCrop(prepared, options)).toThrow("invalid margins");
    expect(project.crops).toEqual({});
    for (const left of [-1, NaN, Infinity])
      expect(() =>
        applyBatchCrop(prepared, {
          ...options,
          margins: { ...options.margins, left },
        }),
      ).toThrow();
  });
  it("normalizes reversed source boxes, projects extra rotation and uses each sheet's own UserUnit", async () => {
    const { source, project } = await cropFixture();
    const pdf = await PDFDocument.load(source);
    const p = pdf.getPage(2);
    p.setMediaBox(-50, -100, 300, 500);
    p.node.set(PDFName.of("CropBox"), pdf.context.obj([220, 350, -20, -70]));
    p.node.set(PDFName.of("UserUnit"), PDFNumber.of(2));
    p.setRotation(degrees(270));
    project.rotations[2] = 90;
    const prepared = await prepareBatchCrop(
      {
        pdf: await pdf.save(),
        project: { ...project, annotationSources: [] },
        originals: {},
      },
      [2],
    );
    expect(prepared.sheets[0].source).toEqual({
      x: -20,
      y: -70,
      width: 240,
      height: 420,
    });
    expect(prepared.sheets[0].frame.width).toBe(600);
    expect(
      applyBatchCrop(prepared, {
        mode: "margins",
        margins: { left: 40, top: 60, right: 20, bottom: 80 },
      }).project.crops[2],
    ).toEqual({ x: -30, y: -60, width: 270, height: 430 });
  });
});
