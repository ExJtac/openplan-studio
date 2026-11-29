import { expect, test } from "vitest";
import { PDFDocument, PDFName, PDFNumber, PDFString } from "pdf-lib";
import { readBookmarks } from "../src/bookmarks";
import { bookmarkPDF } from "./fixtures/bookmarks";
test("bookmark hierarchy retains direct and distinct named destination identities", async () => {
  const { pdf } = await bookmarkPDF();
  const reopened = await PDFDocument.load(await pdf.save());
  const result = readBookmarks(reopened);
  expect(result.warnings).toEqual([]);
  expect(
    result.entries.map((e) => [e.title, e.parent, e.depth, e.target]),
  ).toEqual([
    ["Drawing set", null, 0, { kind: "group" }],
    ["Direct detail", 0, 1, { kind: "page", page: 2, view: { kind: "Fit" } }],
    [
      "Legacy destination",
      0,
      1,
      { kind: "page", page: 1, view: { kind: "Fit" } },
    ],
    [
      "ASCII destination",
      0,
      1,
      { kind: "page", page: 0, view: { kind: "Fit" } },
    ],
    [
      "Unicode destination",
      0,
      1,
      { kind: "page", page: 2, view: { kind: "Fit" } },
    ],
    [
      "External reference",
      0,
      1,
      { kind: "unavailable", reason: "External or unsupported action" },
    ],
    [
      "Missing destination",
      0,
      1,
      { kind: "unavailable", reason: "Unresolved local destination" },
    ],
  ]);
});
test("malformed names and cyclic outline branches retain usable direct bookmarks with coverage warnings", async () => {
  const { pdf, children, refs } = await bookmarkPDF();
  children.at(-1)!.set(PDFName.of("Next"), refs[0]);
  pdf.catalog.set(
    PDFName.of("Names"),
    pdf.context.obj({ Dests: { Names: [PDFString.of("incomplete")] } }),
  );
  const result = readBookmarks(pdf);
  expect(result.entries).toHaveLength(7);
  expect(result.entries[1].target).toEqual({
    kind: "page",
    page: 2,
    view: { kind: "Fit" },
  });
  expect(result.entries[3].target.kind).toBe("unavailable");
  expect(result.warnings).toHaveLength(2);
});
test("malformed, ambiguous, remote and additional actions never execute or silently redirect", async () => {
  const { pdf, children } = await bookmarkPDF();
  children[0].set(
    PDFName.of("A"),
    pdf.context.obj({ S: "GoTo", D: [pdf.getPage(0).ref, "Fit"] }),
  );
  children[1].delete(PDFName.of("Dest"));
  children[1].set(PDFName.of("A"), PDFNumber.of(7));
  children[2].delete(PDFName.of("Dest"));
  children[2].set(PDFName.of("A"), pdf.context.obj({ S: "GoTo" }));
  children[3].set(
    PDFName.of("A"),
    pdf.context.obj({
      S: "GoTo",
      D: [1, "Fit"],
      Next: { S: "JavaScript", JS: PDFString.of("app.alert('no')") },
    }),
  );
  children[4].set(
    PDFName.of("A"),
    pdf.context.obj({
      S: "GoToR",
      F: PDFString.of("remote.pdf"),
      D: [0, "Fit"],
    }),
  );
  children[5].set(PDFName.of("Dest"), pdf.context.obj([9, "Fit"]));
  const result = readBookmarks(pdf);
  expect(result.entries.slice(1).map((e) => e.target.kind)).toEqual([
    "unavailable",
    "unavailable",
    "unavailable",
    "page",
    "unavailable",
    "unavailable",
  ]);
  expect(result.entries[4].target).toEqual({
    kind: "page",
    page: 1,
    view: { kind: "Fit" },
  });
  expect(result.warnings).toHaveLength(1);
  pdf.catalog.set(PDFName.of("Outlines"), PDFNumber.of(5));
  expect(readBookmarks(pdf).warnings).toHaveLength(1);
  pdf.catalog.delete(PDFName.of("Outlines"));
  expect(readBookmarks(pdf)).toEqual({ entries: [], warnings: [] });
});
