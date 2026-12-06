import { expect, test } from "vitest";
import {
  PDFDocument,
  PDFName,
  PDFDict,
  PDFArray,
  PDFString,
  PDFHexString,
  PDFNumber,
} from "pdf-lib";
import { organizePDFPages } from "../src/page-export";
import {
  emptyProject,
  orderedPages,
  projectSchema,
  markupCSV,
  quantitySummary,
  type Markup,
} from "../src/model";

test("sheet selection preserves stable source associations in quantities, CSV and schema migration", () => {
  const project = emptyProject("sheets");
  project.pageOrder = [2, 0];
  project.markups = [0, 1, 2].map(
    (page) =>
      ({
        id: String(page),
        page,
        kind: "count",
        points: [{ x: 1, y: 2 }],
        color: "#ff0000",
        width: 2,
        text: `source-${page}`,
        author: "",
        status: "Open",
        layer: "General",
        created: "",
        depthMeters: 0,
      }) satisfies Markup,
  );
  expect(orderedPages(project, 3)).toEqual([2, 0]);
  expect(quantitySummary(project).totals[0]).toMatchObject({
    value: 2,
    markupIds: ["0", "2"],
  });
  expect(markupCSV(project)).toContain('"2","count","source-0"');
  expect(markupCSV(project)).toContain('"1","count","source-2"');
  expect(markupCSV(project)).not.toContain("source-1");
  expect(
    projectSchema.safeParse({ ...project, pageOrder: [0, 0] }).success,
  ).toBe(false);
  expect(projectSchema.safeParse({ ...project, pageOrder: [] }).success).toBe(
    false,
  );
  expect(() => orderedPages({ ...project, pageOrder: [3] }, 3)).toThrow(
    /outside/,
  );
  expect(projectSchema.safeParse({ ...project, version: 2 }).success).toBe(
    false,
  );
  expect(
    projectSchema.parse({ ...project, version: 2, pageOrder: undefined })
      .version,
  ).toBe(18);
});

test("page projection preserves inherited geometry and retained destinations while disabling excluded targets", async () => {
  const pdf = await PDFDocument.create();
  const pages = [
    pdf.addPage([300, 400]),
    pdf.addPage([450, 600]),
    pdf.addPage([700, 500]),
  ];
  const parent = pages[2].node.Parent()!;
  parent.set(PDFName.of("CropBox"), pdf.context.obj([20, 30, 250, 350]));
  parent.set(PDFName.of("Rotate"), PDFNumber.of(90));
  const kept = pdf.context.obj({
    Subtype: "Link",
    Rect: [0, 0, 20, 20],
    Dest: [pages[0].ref, "Fit"],
  });
  const removed = pdf.context.obj({
    Subtype: "Link",
    Rect: [20, 20, 40, 40],
    A: { S: "GoTo", D: PDFString.of("excluded") },
  });
  const indexed = pdf.context.obj({
    Subtype: "Link",
    Rect: [40, 40, 60, 60],
    Dest: [2, "Fit"],
  });
  const unknown = pdf.context.obj({
    Subtype: "Link",
    Rect: [60, 60, 80, 80],
    Dest: PDFString.of("missing"),
  });
  for (const entry of [kept, removed, indexed, unknown])
    pages[2].node.addAnnot(pdf.context.register(entry));
  const outline = pdf.context.obj({
    Title: PDFString.of("Excluded bookmark"),
    Dest: [pages[1].ref, "Fit"],
  });
  pdf.catalog.set(
    PDFName.of("Outlines"),
    pdf.context.obj({ First: pdf.context.register(outline) }),
  );
  pdf.catalog.set(
    PDFName.of("Names"),
    pdf.context.obj({
      Dests: {
        Names: [
          PDFString.of("excluded"),
          [pages[1].ref, "Fit"],
          PDFString.of("kept"),
          [pages[0].ref, "Fit"],
        ],
      },
    }),
  );
  pdf.catalog.set(
    PDFName.of("OpenAction"),
    pdf.context.obj([pages[1].ref, "Fit"]),
  );
  const result = organizePDFPages(pdf, [2, 0], ["A-1", "A-2", "A-3"]);
  expect(result).toEqual({
    disabledDestinations: 3,
    unresolvedDestinations: 1,
  });
  expect(pdf.getPages().map((p) => p.ref.toString())).toEqual([
    pages[2].ref.toString(),
    pages[0].ref.toString(),
  ]);
  expect(kept.lookup(PDFName.of("Dest"), PDFArray).get(0)).toBe(pages[0].ref);
  expect(indexed.lookup(PDFName.of("Dest"), PDFArray).get(0)).toBe(
    pages[2].ref,
  );
  expect(removed.has(PDFName.of("A"))).toBe(false);
  expect(outline.has(PDFName.of("Dest"))).toBe(false);
  expect(unknown.has(PDFName.of("Dest"))).toBe(true);
  expect(pdf.catalog.has(PDFName.of("OpenAction"))).toBe(false);
  const dests = pdf.catalog
    .lookup(PDFName.of("Names"), PDFDict)
    .lookup(PDFName.of("Dests"), PDFDict)
    .lookup(PDFName.of("Names"), PDFArray);
  expect(dests.size()).toBe(2);
  const reopened = await PDFDocument.load(await pdf.save());
  expect(reopened.getPageCount()).toBe(2);
  expect(reopened.getPage(0).getCropBox()).toEqual({
    x: 20,
    y: 30,
    width: 230,
    height: 320,
  });
  expect(reopened.getPage(0).getRotation().angle).toBe(90);
  expect(reopened.getPage(0).getSize()).toEqual({ width: 700, height: 500 });
  const labels = reopened.catalog
    .lookup(PDFName.of("PageLabels"), PDFDict)
    .lookup(PDFName.of("Nums"), PDFArray);
  expect(
    labels
      .lookup(1, PDFDict)
      .lookup(PDFName.of("P"), PDFHexString)
      .decodeText(),
  ).toBe("A-3");
});

test("malformed destination trees and invalid page orders fail before page-tree changes", async () => {
  const pdf = await PDFDocument.create();
  const pages = [pdf.addPage(), pdf.addPage()];
  expect(() => organizePDFPages(pdf, [])).toThrow();
  expect(() => organizePDFPages(pdf, [1, 1])).toThrow();
  expect(() => organizePDFPages(pdf, [2])).toThrow();
  const tree = pdf.context.obj({});
  tree.set(PDFName.of("Kids"), pdf.context.obj([pdf.context.register(tree)]));
  pdf.catalog.set(PDFName.of("Names"), pdf.context.obj({ Dests: tree }));
  expect(() => organizePDFPages(pdf, [1])).toThrow(/malformed/);
  expect(pdf.getPages()).toEqual(pages);
});

test("legacy names and byte-string destinations retain distinct identities even when their display text matches", async () => {
  const pdf = await PDFDocument.create(),
    pages = [pdf.addPage(), pdf.addPage(), pdf.addPage()];
  const ascii = PDFString.of("same"),
    unicode = PDFHexString.fromText("same"),
    legacy = PDFName.of("same");
  pdf.catalog.set(
    PDFName.of("Dests"),
    pdf.context.obj({ same: [pages[2].ref, "Fit"] }),
  );
  pdf.catalog.set(
    PDFName.of("Names"),
    pdf.context.obj({
      Dests: {
        Names: [ascii, [pages[0].ref, "Fit"], unicode, [pages[1].ref, "Fit"]],
      },
    }),
  );
  const links = [ascii, unicode, legacy].map((Dest) =>
    pdf.context.obj({ Subtype: "Link", Dest }),
  );
  for (const link of links) pages[2].node.addAnnot(pdf.context.register(link));
  expect(organizePDFPages(pdf, [2, 0]).disabledDestinations).toBe(1);
  expect(links[0].get(PDFName.of("Dest"))).toBe(ascii);
  expect(links[1].has(PDFName.of("Dest"))).toBe(false);
  expect(links[2].get(PDFName.of("Dest"))).toBe(legacy);
  const names = pdf.catalog
    .lookup(PDFName.of("Names"), PDFDict)
    .lookup(PDFName.of("Dests"), PDFDict)
    .lookup(PDFName.of("Names"), PDFArray);
  expect(names.size()).toBe(2);
  expect(names.get(0).toString()).toBe(ascii.toString());
  expect(names.lookup(1, PDFArray).get(0)).toBe(pages[0].ref);
  expect(
    pdf.catalog
      .lookup(PDFName.of("Dests"), PDFDict)
      .lookup(legacy, PDFArray)
      .get(0),
  ).toBe(pages[2].ref);
});
