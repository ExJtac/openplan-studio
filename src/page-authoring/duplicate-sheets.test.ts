import { expect, test } from "vitest";
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFString,
} from "pdf-lib";
import { combineFixtures } from "../../tests/fixtures/combine";
import { cropFixture } from "../../tests/fixtures/crops";
import { viewportFixture } from "../../tests/fixtures/viewports";
import { combinePDFs } from "../pdf-combine";
import { inspectAnnotations } from "../annotation-data";
import {
  calibrationForMarkup,
  measurement,
  sourcePageDescription,
} from "../model";
import { loadProject, saveProject } from "../project";
import { prepareRenderingSource } from "../rendering-source";
import { exportViewports } from "../pdf-viewports";
import { duplicateSheets } from "./duplicate-sheets";
import { copyPDFPages } from "./copy-pdf-pages";
import { readPageLabelRanges } from "./pdf-page-labels";

test("duplicates cropped and rotated sheets with independent groups, identity and original provenance across repeated operations", async () => {
  const { source, project } = await cropFixture();
  project.pageOrder = [1, 0];
  project.crops[0] = { x: 100, y: 120, width: 300, height: 200 };
  project.rotations[0] = 90;
  for (const mark of project.markups.filter((m) => m.page === 0))
    mark.groupPath = [{ id: "group", name: "Dimensions" }];
  const before = structuredClone(project);
  const current = { pdf: source, project, originals: {} };
  const { snapshot, pages } = await duplicateSheets(current, [0, 1]);
  expect(pages).toEqual([4, 5]);
  expect(snapshot.project.pageOrder).toEqual([1, 0, 4, 5]);
  expect(project).toEqual(before);
  expect(snapshot.project.crops[5]).toEqual(project.crops[0]);
  expect(snapshot.project.rotations[5]).toBe(90);
  expect(snapshot.project.scales[5]).toEqual(project.scales[0]);
  const copies = snapshot.project.markups.filter((m) => m.page === 5);
  expect(copies.map((m) => m.id)).not.toEqual(
    project.markups.filter((m) => m.page === 0).map((m) => m.id),
  );
  expect(copies[0].groupPath![0].id).not.toBe("group");
  expect(copies[1].groupPath).toEqual(copies[0].groupPath);
  const rendered = await PDFDocument.load(
    (await prepareRenderingSource(snapshot.pdf, snapshot.project)).bytes,
  );
  expect(rendered.getPage(5).getCropBox()).toEqual(project.crops[0]);
  expect(rendered.getPage(5).node.Annots()?.size() ?? 0).toBe(0);
  const native = await PDFDocument.load(snapshot.pdf);
  expect(native.getPage(5).getRotation()).toEqual(
    native.getPage(0).getRotation(),
  );
  expect(native.getPage(5).node.get(PDFName.of("UserUnit"))?.toString()).toBe(
    "1.5",
  );
  const repeated = await duplicateSheets(snapshot, [5]);
  expect(repeated.snapshot.project.sourceDocuments).toHaveLength(1);
  expect(sourcePageDescription(repeated.snapshot.project, 6)).toBe(
    "crop-source.pdf · page 1",
  );
  expect(repeated.snapshot.project.pageSources![6]).toEqual(
    snapshot.project.pageSources![0],
  );
  const archive = await saveProject(
    repeated.snapshot.project,
    repeated.snapshot.pdf,
    repeated.snapshot.originals,
  );
  const reopened = await loadProject(archive.buffer as ArrayBuffer);
  expect(reopened.project).toEqual(repeated.snapshot.project);
  expect(Object.values(reopened.originals)).toEqual([source]);
  const blank = await PDFDocument.create();
  blank.addPage();
  const inserted = (
    await combinePDFs(
      reopened,
      [{ name: "new.pdf", bytes: await blank.save() }],
      6,
    )
  ).snapshot;
  expect(inserted.project.sourceDocuments!.map((s) => s.pageCount)).toEqual([
    4, 1,
  ]);
  expect(inserted.project.pageSources!.slice(0, 7)).toEqual(
    reopened.project.pageSources,
  );
  expect(sourcePageDescription(inserted.project, 7)).toBe("new.pdf · page 1");
  expect(inserted.project.pageOrder).toEqual([1, 0, 4, 5, 6, 7]);
  await expect(
    saveProject(inserted.project, inserted.pdf, inserted.originals),
  ).resolves.toBeInstanceOf(Uint8Array);
  copies[0].points[0].x += 20;
  expect(project.markups[0]).toEqual(before.markups[0]);
  for (const selection of [[], [0, 0], [2], [99]])
    await expect(duplicateSheets(current, selection)).rejects.toThrow(
      /Select included sheets/,
    );
});

test("duplicate native links target copied selected sheets and retain real unselected destinations; form values and containers are independent", async () => {
  const { current, donor } = await combineFixtures();
  const combined = (
    await combinePDFs(current, [{ name: "donor.pdf", bytes: donor }], 0)
  ).snapshot;
  const result = await duplicateSheets(combined, [1, 2]);
  expect(result.snapshot.project.sourceDocuments).toHaveLength(2);
  const pdf = await PDFDocument.load(result.snapshot.pdf),
    pages = pdf.getPages();
  expect(pages).toHaveLength(5);
  const links = pages[3].node.Annots()!;
  expect(
    links.lookup(0, PDFDict).lookup(PDFName.of("Dest"), PDFArray).get(0),
  ).toBe(pages[4].ref);
  expect(
    links
      .lookup(1, PDFDict)
      .lookup(PDFName.of("A"), PDFDict)
      .lookup(PDFName.of("D"), PDFArray)
      .get(0),
  ).toBe(pages[4].ref);
  const fields = pdf.getForm().getFields(),
    copiedField = fields.find((field) => field.getName().startsWith("Copy "))!;
  expect(pdf.getForm().getTextField(copiedField.getName()).getText()).toBe(
    "Donor",
  );
  pdf.getForm().getTextField(copiedField.getName()).setText("Edited copy");
  expect(
    fields
      .filter((field) => !field.getName().startsWith("Copy "))
      .map((field) => pdf.getForm().getTextField(field.getName()).getText()),
  ).toEqual(["Base", "Donor"]);
  expect(copiedField.acroField.getWidgets()).toHaveLength(1);
  expect(copiedField.acroField.getWidgets()[0].P()).toBe(pages[4].ref);
  const labels = readPageLabelRanges(pdf);
  expect(
    labels
      .find(([i]) => i === 4)![1]
      .lookup(PDFName.of("St"), PDFNumber)
      .asNumber(),
  ).toBe(2);
  const single = await duplicateSheets(combined, [1]);
  const singlePDF = await PDFDocument.load(single.snapshot.pdf);
  expect(
    singlePDF
      .getPage(3)
      .node.Annots()!
      .lookup(0, PDFDict)
      .lookup(PDFName.of("Dest"), PDFArray)
      .get(0),
  ).toBe(singlePDF.getPage(2).ref);
  // A field displayed on two pages must copy only selected widgets.
  const shared = await PDFDocument.create(),
    a = shared.addPage(),
    b = shared.addPage();
  const text = shared.getForm().createTextField("Repeated");
  text.setText("Initial");
  text.addToPage(a);
  text.addToPage(b);
  a.drawText("Shared resources");
  b.node.set(PDFName.of("Resources"), a.node.Resources()!);
  const self = shared.context.register(
    shared.context.obj({
      Subtype: "Link",
      Rect: [0, 0, 20, 20],
      Dest: PDFString.of("self"),
    }),
  );
  a.node.addAnnot(self);
  shared.catalog.set(
    PDFName.of("Names"),
    shared.context.obj({
      Dests: { Names: [PDFString.of("self"), [a.ref, "Fit"]] },
    }),
  );
  copyPDFPages(shared, [0]);
  const copied = shared.getPage(2),
    copiedForms = shared
      .getForm()
      .getFields()
      .filter((f) => f.getName().startsWith("Copy "));
  expect(copiedForms).toHaveLength(1);
  expect(copiedForms[0].acroField.getWidgets()).toHaveLength(1);
  expect(
    copied.node
      .Annots()!
      .lookup(1, PDFDict)
      .lookup(PDFName.of("Dest"), PDFArray)
      .get(0),
  ).toBe(copied.ref);
  copied.node
    .Resources()!
    .lookup(PDFName.of("Font"), PDFDict)
    .set(PDFName.of("OnlyCopy"), PDFName.of("Sentinel"));
  expect(
    a.node
      .Resources()!
      .lookup(PDFName.of("Font"), PDFDict)
      .has(PDFName.of("OnlyCopy")),
  ).toBe(false);
  copied.node.Annots()!.remove(1);
  expect(a.node.Annots()!.size()).toBe(2);
  expect(b.node.Annots()!.size()).toBe(1);
  copyPDFPages(shared, [0, 1]);
  shared
    .getPage(3)
    .node.Resources()!
    .lookup(PDFName.of("Font"), PDFDict)
    .set(PDFName.of("OneCopy"), PDFName.of("Sentinel"));
  expect(
    shared
      .getPage(4)
      .node.Resources()!
      .lookup(PDFName.of("Font"), PDFDict)
      .has(PDFName.of("OneCopy")),
  ).toBe(false);
});

test("copied viewport regions and captured measurements use new identities without changing quantities or unknown viewport data", async () => {
  const source = await viewportFixture(),
    { project } = await inspectAnnotations(source, "viewports.pdf");
  const { project: drawing } = await cropFixture();
  const markup = {
    ...drawing.markups[0],
    points: [
      { x: 200, y: 150 },
      { x: 100, y: 150 },
    ],
  };
  markup.calibration = calibrationForMarkup(project, markup);
  project.markups.push(markup);
  const { snapshot } = await duplicateSheets(
    { project, pdf: source, originals: {} },
    [0],
  );
  const lastPage = (await PDFDocument.load(source)).getPageCount();
  const copy = snapshot.project.markups.find((m) => m.page === lastPage)!;
  expect(measurement(copy)).toEqual(measurement(markup));
  expect(copy.calibration).toMatchObject({ kind: "region" });
  expect(copy.calibration).not.toEqual(markup.calibration);
  const regions = snapshot.project.scaleRegions.filter(
    (r) => r.page === lastPage,
  );
  expect(regions).toHaveLength(
    project.scaleRegions.filter((r) => r.page === 0).length,
  );
  expect(
    regions.every((r) => !project.scaleRegions.some((old) => old.id === r.id)),
  ).toBe(true);
  const pdf = await PDFDocument.load(snapshot.pdf);
  const before = pdf.getPage(0).node.get(PDFName.of("VP"))!.toString();
  await exportViewports(pdf, snapshot.pdf, snapshot.project, [lastPage]);
  expect(pdf.getPage(0).node.get(PDFName.of("VP"))!.toString()).toBe(before);
  const exported = await inspectAnnotations(await pdf.save(), "exported.pdf");
  expect(
    exported.project.viewportSources[lastPage].entries.map(
      (entry) => entry.reason,
    ),
  ).toEqual(project.viewportSources[0].entries.map((entry) => entry.reason));
});

test("duplication reports signature, structure and article limitations without reusing invalid page associations", async () => {
  const pdf = await PDFDocument.create(),
    page = pdf.addPage();
  const field = pdf.context.register(
    pdf.context.obj({
      FT: "Sig",
      T: PDFString.of("Signed"),
      V: { Type: "Sig" },
    }),
  );
  pdf.catalog.set(PDFName.of("AcroForm"), pdf.context.obj({ Fields: [field] }));
  pdf.catalog.set(
    PDFName.of("StructTreeRoot"),
    pdf.context.obj({ Type: "StructTreeRoot" }),
  );
  page.node.set(PDFName.of("StructParents"), PDFNumber.of(0));
  page.node.set(PDFName.of("Tabs"), PDFName.of("S"));
  page.node.set(
    PDFName.of("B"),
    pdf.context.obj([pdf.context.register(pdf.context.obj({ P: page.ref }))]),
  );
  const result = copyPDFPages(pdf, [0]),
    copy = pdf.getPage(1);
  expect(result.warnings.join(" ")).toMatch(/Signature data/);
  expect(result.warnings.join(" ")).toMatch(/Accessibility tags/);
  expect(result.warnings.join(" ")).toMatch(/Article-thread navigation/);
  for (const key of ["StructParents", "Tabs", "B"]) {
    expect(copy.node.has(PDFName.of(key))).toBe(false);
    expect(page.node.has(PDFName.of(key))).toBe(true);
  }
  expect(
    pdf.catalog
      .lookup(PDFName.of("MarkInfo"), PDFDict)
      .get(PDFName.of("Suspects"))
      ?.toString(),
  ).toBe("true");
});
