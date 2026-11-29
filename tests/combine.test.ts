import { combineFixtures } from "./fixtures/combine";
import { test, expect } from "vitest";
import { PDFDocument, PDFDict, PDFName, PDFArray, PDFNumber } from "pdf-lib";
import JSZip from "jszip";
import { combinePDFs } from "../src/pdf-combine";
import { prepareRenderingSource } from "../src/rendering-source";
import { saveProject, loadProject } from "../src/project";
import { renameAppearanceResources } from "../src/pdf-form-merge";

test("combining preserves canonical page links, form values, layers, bookmarks and bound editable annotations", async () => {
  const { current, donor } = await combineFixtures(),
    before = JSON.stringify(current.project);
  const result = await combinePDFs(
    current,
    [{ name: "donor.pdf", bytes: donor }],
    0,
  );
  expect(JSON.stringify(current.project)).toBe(before);
  expect(result.addedPages).toBe(2);
  expect(result.snapshot.project.pageOrder).toEqual([0, 1, 2]);
  expect(result.snapshot.project.markups.map((m) => m.page)).toEqual([0, 2]);
  expect(new Set(result.snapshot.project.markups.map((m) => m.id)).size).toBe(
    2,
  );
  expect(result.snapshot.project.scales[2].metersPerPoint).toBe(0.01);
  expect(
    result.snapshot.project.annotationSources.find(
      (s) => s.scope === "document",
    )?.digest,
  ).toBe(result.snapshot.project.documentDigest);
  const pdf = await PDFDocument.load(result.snapshot.pdf);
  const pages = pdf.getPages();
  expect(pages).toHaveLength(3);
  const annots = pages[1].node.Annots()!;
  const direct = pdf.context
    .lookup(annots.get(0), PDFDict)
    .lookup(PDFName.of("Dest"), PDFArray);
  const named = pdf.context
    .lookup(annots.get(1), PDFDict)
    .lookup(PDFName.of("A"), PDFDict)
    .lookup(PDFName.of("D"), PDFArray);
  expect(direct.get(0)).toBe(pages[2].ref);
  expect(named.get(0)).toBe(pages[2].ref);
  const outline = pdf.catalog
    .lookup(PDFName.of("Outlines"), PDFDict)
    .lookup(PDFName.of("First"), PDFDict)
    .lookup(PDFName.of("First"), PDFDict);
  expect(outline.lookup(PDFName.of("Dest"), PDFArray).get(0)).toBe(
    pages[2].ref,
  );
  const form = pdf.getForm();
  expect(form.getTextField("Room").getText()).toBe("Base");
  const donorField = form.getFields().find((f) => f.getName() !== "Room")!;
  expect(donorField.getName()).toMatch(/^donor \[[a-f\d]+\]\.Room$/);
  expect(form.getTextField(donorField.getName()).getText()).toBe("Donor");
  expect(donorField.acroField.getDefaultAppearance()).toContain("/OP");
  expect(form.getTextField("Room").acroField.getDefaultAppearance()).toContain(
    "/Shared",
  );
  for (const page of pages) {
    const annotations = page.node.Annots();
    for (let i = 0; i < (annotations?.size() ?? 0); i++) {
      const annotation = pdf.context.lookup(annotations!.get(i), PDFDict);
      if (annotation.has(PDFName.of("P")))
        expect(annotation.get(PDFName.of("P"))).toBe(page.ref);
    }
  }
  const oc = pdf.catalog.lookup(PDFName.of("OCProperties"), PDFDict);
  expect(
    oc
      .lookup(PDFName.of("D"), PDFDict)
      .lookup(PDFName.of("OFF"), PDFArray)
      .get(0),
  ).toBe(oc.lookup(PDFName.of("OCGs"), PDFArray).get(0));
  const labels = pdf.catalog
    .lookup(PDFName.of("PageLabels"), PDFDict)
    .lookup(PDFName.of("Nums"), PDFArray);
  expect(labels.lookup(2, PDFNumber).asNumber()).toBe(1);
  const projected = await prepareRenderingSource(
    result.snapshot.pdf,
    result.snapshot.project,
  );
  expect(
    (await PDFDocument.load(projected.bytes)).getPage(2).node.Annots()?.size(),
  ).toBe(1);
  const archive = await saveProject(
    result.snapshot.project,
    result.snapshot.pdf,
    result.snapshot.originals,
  );
  const reopened = await loadProject(archive.buffer as ArrayBuffer);
  const sources = reopened.project.sourceDocuments!;
  expect([...reopened.originals[sources[0].id]]).toEqual([...current.pdf]);
  expect([...reopened.originals[sources[1].id]]).toEqual([...donor]);
  expect(result.warnings).toEqual([expect.stringContaining("Form fields")]);
});

test("combined archives reject missing, tampered or inconsistent originals and preserve the current document on insertion failure", async () => {
  const { current, donor } = await combineFixtures();
  const result = await combinePDFs(
    current,
    [{ name: "donor.pdf", bytes: donor }],
    0,
  );
  const archive = await saveProject(
    result.snapshot.project,
    result.snapshot.pdf,
    result.snapshot.originals,
  );
  const source = result.snapshot.project.sourceDocuments![1];
  const missing = await JSZip.loadAsync(archive);
  missing.remove(`sources/${source.id}.pdf`);
  await expect(
    loadProject(await missing.generateAsync({ type: "arraybuffer" })),
  ).rejects.toThrow(/missing/);
  const tampered = await JSZip.loadAsync(archive);
  tampered.file(`sources/${source.id}.pdf`, current.pdf);
  await expect(
    loadProject(await tampered.generateAsync({ type: "arraybuffer" })),
  ).rejects.toThrow(/changed/);
  const badCount = structuredClone(result.snapshot.project);
  badCount.sourceDocuments![0].pageCount = 2;
  await expect(
    saveProject(badCount, result.snapshot.pdf, result.snapshot.originals),
  ).rejects.toThrow(/page count/);
  const prior = JSON.stringify(current.project);
  await expect(
    combinePDFs(
      current,
      [
        { name: "donor.pdf", bytes: donor },
        { name: "invalid.pdf", bytes: new TextEncoder().encode("not a PDF") },
      ],
      0,
    ),
  ).rejects.toThrow();
  expect(JSON.stringify(current.project)).toBe(prior);
  expect(current.originals).toEqual({});
});

test("source IDs are literal archive identities rather than inherited JavaScript object properties", async () => {
  const { current, donor } = await combineFixtures();
  const { snapshot } = await combinePDFs(
    current,
    [{ name: "donor.pdf", bytes: donor }],
    0,
  );
  const oldId = snapshot.project.sourceDocuments![1].id;
  snapshot.project.sourceDocuments![1].id = "__proto__";
  snapshot.project.pageSources = snapshot.project.pageSources!.map((s) =>
    s.sourceId === oldId ? { ...s, sourceId: "__proto__" } : s,
  );
  snapshot.originals = Object.fromEntries(
    Object.entries(snapshot.originals).map(([id, bytes]) => [
      id === oldId ? "__proto__" : id,
      bytes,
    ]),
  );
  const bytes = await saveProject(
    snapshot.project,
    snapshot.pdf,
    snapshot.originals,
  );
  const loaded = await loadProject(bytes.buffer as ArrayBuffer);
  expect(Object.hasOwn(loaded.originals, "__proto__")).toBe(true);
  expect([...loaded.originals["__proto__"]]).toEqual([...donor]);
});

test("default-appearance rewriting parses font and color-space operands without changing strings or comments", () => {
  const aliases = new Map([
    ["Font", new Map([["F1", "MergedFont"]])],
    ["ColorSpace", new Map([["F1", "MergedColor"]])],
  ]);
  const original =
    "/F#31 12 Tf (/F1 99 Tf) Tj % /F1 44 Tf\n/F1 cs 0.5 sc /Other 10 Tf";
  expect(renameAppearanceResources(original, aliases)).toBe(
    "/MergedFont 12 Tf (/F1 99 Tf) Tj % /F1 44 Tf\n/MergedColor cs 0.5 sc /Other 10 Tf",
  );
  expect(() => renameAppearanceResources("(/F1 12 Tf", aliases)).toThrow(
    /unterminated/,
  );
});

test("repeated insertion after an included sheet keeps excluded sheets and all source ranges stable", async () => {
  const { current, donor } = await combineFixtures();
  const first = await combinePDFs(
    current,
    [{ name: "donor.pdf", bytes: donor }],
    0,
  );
  const smaller = {
    ...first.snapshot,
    project: { ...first.snapshot.project, pageOrder: [2, 0] },
  };
  const extra = await PDFDocument.create();
  extra.addPage([800, 500]);
  const bytes = await extra.save();
  const result = await combinePDFs(
    smaller,
    [
      { name: "one.pdf", bytes },
      { name: "two.pdf", bytes },
    ],
    2,
  );
  expect(result.snapshot.project.pageOrder).toEqual([2, 3, 4, 0]);
  expect(
    result.snapshot.project.pageSources?.map((s) => [
      result.snapshot.project.sourceDocuments!.findIndex(
        (d) => d.id === s.sourceId,
      ),
      s.page,
    ]),
  ).toEqual([
    [0, 0],
    [1, 0],
    [1, 1],
    [2, 0],
    [3, 0],
  ]);
  expect((await PDFDocument.load(result.snapshot.pdf)).getPageCount()).toBe(5);
  expect(smaller.project.pageOrder).toEqual([2, 0]);
  await expect(
    prepareRenderingSource(result.snapshot.pdf, result.snapshot.project),
  ).resolves.toBeTruthy();
});

test("combination reports tagged structure limits and removes donor parent-tree indices", async () => {
  const base = await PDFDocument.create();
  base.addPage();
  const donor = await PDFDocument.create(),
    page = donor.addPage();
  page.node.set(PDFName.of("StructParents"), PDFNumber.of(0));
  donor.catalog.set(
    PDFName.of("StructTreeRoot"),
    donor.context.obj({ Type: "StructTreeRoot" }),
  );
  const current = {
    project: (await import("../src/model")).emptyProject("base.pdf"),
    pdf: await base.save(),
    originals: {},
  };
  const result = await combinePDFs(
    current,
    [{ name: "tagged.pdf", bytes: await donor.save() }],
    0,
  );
  const combined = await PDFDocument.load(result.snapshot.pdf);
  expect(combined.getPage(1).node.has(PDFName.of("StructParents"))).toBe(false);
  expect(
    combined.catalog
      .lookup(PDFName.of("MarkInfo"), PDFDict)
      .get(PDFName.of("Marked"))
      ?.toString(),
  ).toBe("false");
  expect(result.warnings).toContainEqual(
    expect.stringContaining("accessibility tagging"),
  );
});
