import {
  prepareOriginal,
  prepareRenderingSource,
} from "../src/rendering-source";
import { it, expect, vi } from "vitest";
import { PDFDocument, PDFDict, PDFName, PDFHexString } from "pdf-lib";
import {
  annotationFingerprint,
  setAnnotationMetadata,
  inspectAnnotations,
  removeImportedAnnotations,
} from "../src/annotation-data";
import { emptyProject, ratioScale, type Markup } from "../src/model";
import { saveProject, loadProject } from "../src/project";
const m: Markup = {
  id: "test-id",
  kind: "line",
  page: 0,
  points: [
    { x: 10, y: 20 },
    { x: 90, y: 70 },
  ],
  color: "#d94841",
  width: 2,
  text: "Review Ω",
  author: "Author",
  status: "Open",
  layer: "Review",
  created: "2026-11-28",
  depthMeters: 1,
};
async function fixture() {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([200, 200]);
  const dict = pdf.context.obj({
    Type: "Annot",
    Subtype: "Line",
    Rect: [8, 18, 92, 72],
    L: [10, 20, 90, 70],
    Contents: PDFHexString.fromText(m.text),
  });
  await setAnnotationMetadata(dict, pdf.context, m, ratioScale(48, "ft"));
  page.node.addAnnot(pdf.context.register(dict));
  page.node.addAnnot(
    pdf.context.register(
      pdf.context.obj({
        Type: "Annot",
        Subtype: "Text",
        Rect: [100, 100, 120, 120],
        Contents: PDFHexString.fromText("Foreign annotation"),
      }),
    ),
  );
  return pdf;
}
it("opens a PDF with one parse, preserving the original and foreign annotation", async () => {
  const source = await (await fixture()).save();
  const saved = source.slice();
  const load = vi.spyOn(PDFDocument, "load");
  const result = await prepareOriginal(source, "review.pdf")
    .then((imported) => {
      expect(load).toHaveBeenCalledTimes(1);
      return imported;
    })
    .finally(() => load.mockRestore());
  expect(result.coverage).toEqual({ editable: 1, preserved: 1, reasons: [] });
  expect(result.prepared.nativeCount).toBe(1);
  const displayed = await PDFDocument.load(result.prepared.bytes);
  const annotations = displayed.getPage(0).node.Annots()!;
  expect(annotations.size()).toBe(1);
  expect(
    annotations
      .lookup(0, PDFDict)
      .lookup(PDFName.of("Contents"), PDFHexString)
      .decodeText(),
  ).toBe("Foreign annotation");
  expect(source).toEqual(saved);
});

it("imports bound data while retaining source bytes and native annotations", async () => {
  const pdf = await fixture();
  const source = await pdf.save();
  const saved = source.slice();
  const result = await inspectAnnotations(source, "review.pdf");
  expect(result.coverage).toEqual({ editable: 1, preserved: 1, reasons: [] });
  expect(result.project.markups).toEqual([
    { ...m, calibration: { kind: "imported", scale: ratioScale(48, "ft") } },
  ]);
  const rendered = await PDFDocument.load(
    (await prepareRenderingSource(source, result.project)).bytes,
  );
  expect(rendered.getPage(0).node.Annots()?.size()).toBe(1);
  expect(source).toEqual(saved);
  const zip = await saveProject(result.project, source);
  const reopened = await loadProject(zip.buffer as ArrayBuffer);
  expect(reopened.pdf).toEqual(source);
  expect(reopened.project.annotationSources).toEqual(
    result.project.annotationSources,
  );
  const deleted = { ...result.project, markups: [] };
  const flattened = await PDFDocument.load(
    (await prepareRenderingSource(source, deleted)).bytes,
  );
  expect(flattened.getPage(0).node.Annots()?.size()).toBe(1);
});
it("does not reuse stale private metadata after an external edit", async () => {
  const pdf = await fixture();
  const annotation = pdf.context.lookup(
    pdf.getPage(0).node.Annots()!.get(0),
    PDFDict,
  );
  annotation.set(
    PDFName.of("Contents"),
    PDFHexString.fromText("Changed elsewhere"),
  );
  const r = await inspectAnnotations(await pdf.save(), "external.pdf");
  expect(r.coverage.editable).toBe(0);
  expect(r.coverage.preserved).toBe(2);
  expect(r.coverage.reasons.join(" ")).toContain("externally modified");
  expect(r.project.annotationSources).toEqual([]);
});
it("binds appearance bytes and detects missing or changed source identities", async () => {
  const pdf = await fixture();
  const annotation = pdf.context.lookup(
    pdf.getPage(0).node.Annots()!.get(0),
    PDFDict,
  );
  const a = await annotationFingerprint(annotation, pdf.context);
  annotation.set(
    PDFName.of("AP"),
    pdf.context.obj({
      N: pdf.context.register(
        pdf.context.flateStream("q Q", { Subtype: "Form", BBox: [0, 0, 1, 1] }),
      ),
    }),
  );
  expect(await annotationFingerprint(annotation, pdf.context)).not.toBe(a);
  const sources = [
    {
      page: 0,
      ref: pdf.getPage(0).node.Annots()!.get(0).toString(),
      digest: a,
    },
  ];
  await expect(removeImportedAnnotations(pdf, sources)).rejects.toThrow(
    "identity or content has changed",
  );
  expect(pdf.getPage(0).node.Annots()?.size()).toBe(2);
});
it("preserves linked replies instead of detaching their parent", async () => {
  const pdf = await fixture();
  const root = pdf.getPage(0).node.Annots()!.get(0);
  pdf.getPage(0).node.addAnnot(
    pdf.context.register(
      pdf.context.obj({
        Type: "Annot",
        Subtype: "Text",
        Rect: [0, 0, 20, 20],
        IRT: root,
        Contents: PDFHexString.fromText("Reply"),
      }),
    ),
  );
  const r = await inspectAnnotations(await pdf.save(), "thread.pdf");
  expect(r.coverage.editable).toBe(0);
  expect(r.coverage.preserved).toBe(3);
});
it("accepts old projects without imported annotation references", async () => {
  const p = emptyProject("old.pdf");
  const { annotationSources: _, ...old } = p;
  const JSZip = (await import("jszip")).default;
  const zip = new JSZip();
  zip.file("project.json", JSON.stringify({ ...old, version: 1 }));
  const pdf = await PDFDocument.create();
  pdf.addPage();
  zip.file("document.pdf", await pdf.save());
  const bytes = await zip.generateAsync({ type: "arraybuffer" });
  expect((await loadProject(bytes)).project.annotationSources).toEqual([]);
  expect((await loadProject(bytes)).project.version).toBe(23);
});

it("converts supported native geometry and styles while retaining unsupported objects", async () => {
  const { convertNativeAnnotations } = await import("../src/native-import");
  const pdf = await PDFDocument.create();
  const p = pdf.addPage([300, 300]);
  const square = pdf.context.register(
    pdf.context.obj({
      Type: "Annot",
      Subtype: "Square",
      Rect: [40, 50, 160, 130],
      C: [1, 0, 0],
      IC: [0, 0, 1],
      CA: 0.5,
      BS: { W: 2, S: "D", D: [3, 2] },
      Contents: PDFHexString.fromText("Native box"),
      T: PDFHexString.fromText("Original author"),
    }),
  );
  const popup = pdf.context.register(
    pdf.context.obj({
      Type: "Annot",
      Subtype: "Popup",
      Rect: [170, 50, 280, 130],
      Parent: square,
    }),
  );
  pdf.context.lookup(square, PDFDict).set(PDFName.of("Popup"), popup);
  p.node.addAnnot(popup);
  p.node.addAnnot(square);
  p.node.addAnnot(
    pdf.context.register(
      pdf.context.obj({
        Type: "Annot",
        Subtype: "Text",
        Rect: [10, 10, 30, 30],
        Contents: PDFHexString.fromText("Keep native note"),
      }),
    ),
  );
  const bytes = await pdf.save();
  const result = await convertNativeAnnotations(
    bytes,
    emptyProject("native.pdf"),
  );
  expect(result.converted).toBe(1);
  expect(result.coverage.preserved).toBe(1);
  expect(result.coverage.reasons.join(" ")).not.toContain("Popup");
  expect(result.project.markups[0]).toMatchObject({
    kind: "rectangle",
    color: "#ff0000",
    fillColor: "#0000ff",
    opacity: 0.5,
    dash: [3, 2],
    width: 2,
    author: "Original author",
    points: [
      { x: 40, y: 50 },
      { x: 160, y: 130 },
    ],
  });
  expect(result.project.annotationSources).toHaveLength(2);
  const projected = await prepareRenderingSource(bytes, result.project);
  expect(projected.nativeCount).toBe(1);
  const again = await convertNativeAnnotations(bytes, result.project);
  expect(again.converted).toBe(0);
  const changed = await PDFDocument.load(bytes);
  changed.setTitle("Changed source");
  await expect(
    prepareRenderingSource(await changed.save(), result.project),
  ).rejects.toThrow("identity or content has changed");
});

it("retains a document with malformed native annotation inventory and reports incomplete coverage", async () => {
  const pdf = await PDFDocument.create();
  pdf
    .addPage([200, 200])
    .node.set(PDFName.of("Annots"), PDFName.of("Malformed"));
  const bytes = await pdf.save();
  const imported = await inspectAnnotations(bytes, "malformed-annots.pdf");
  expect(imported.coverage.incomplete).toBe(true);
  expect(imported.coverage.reasons.join(" ")).toContain("page 1");
  const render = await prepareRenderingSource(bytes, imported.project);
  expect(render.nativeCount).toBeNull();
  expect(render.bytes).toBe(bytes);
});
