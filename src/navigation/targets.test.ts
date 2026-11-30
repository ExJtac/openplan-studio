import { expect, it } from "vitest";
import { PDFDocument, PDFName, PDFNull, PDFNumber, PDFString } from "pdf-lib";
import { createTargetReader, readPageLinks } from "./targets";
import { navigationFixture } from "./navigation-fixture";
it("preserves destination form, null coordinates, zero zoom, and indirect numeric operands through PDF serialization", async () => {
  const { pdf, items } = await navigationFixture();
  items[0].set(
    PDFName.of("Dest"),
    pdf.context.obj([
      pdf.getPage(1).ref,
      "XYZ",
      pdf.context.register(PDFNumber.of(250)),
      PDFNull,
      0,
    ]),
  );
  const reopened = await PDFDocument.load(await pdf.save()),
    warnings = new Set<string>(),
    read = createTargetReader(reopened, warnings);
  const root = reopened.catalog.lookup(PDFName.of("Outlines"));
  expect(root).toBeDefined();
  const target = read(
    reopened.context.obj({
      Dest: [
        reopened.getPage(1).ref,
        "XYZ",
        reopened.context.register(PDFNumber.of(250)),
        null,
        0,
      ],
    }),
  );
  expect(target).toEqual({
    kind: "page",
    page: 1,
    view: { kind: "XYZ", left: 250, top: null, zoom: null },
  });
  for (const [kind, values] of [
    ["Fit", []],
    ["FitB", []],
    ["FitH", [null]],
    ["FitBH", [400]],
    ["FitV", [null]],
    ["FitBV", [100]],
    ["FitR", [100, 200, 500, 600]],
  ] as const)
    expect(
      read(
        reopened.context.obj({
          Dest: [reopened.getPage(1).ref, kind, ...values],
        }),
      ),
    ).toMatchObject({ kind: "page", page: 1, view: { kind } });
  expect(warnings.size).toBe(0);
});
it("retains resolved sheet identity when view operands are invalid, and rejects conflicting or remote navigation", async () => {
  const { pdf } = await navigationFixture(),
    warnings = new Set<string>(),
    read = createTargetReader(pdf, warnings),
    ref = pdf.getPage(1).ref;
  for (const dest of [
    [ref, "XYZ", 10, 20, -1],
    [ref, "FitR", 10, 20, 10, 50],
    [ref, "FitH"],
    [ref, "Fit", 30],
    [ref, "Unknown"],
  ])
    expect(read(pdf.context.obj({ Dest: dest }))).toMatchObject({
      kind: "page",
      page: 1,
      view: null,
      warning: expect.stringContaining("malformed or unsupported"),
    });
  expect(
    read(
      pdf.context.obj({
        Dest: [ref, "Fit"],
        A: { S: "GoTo", D: [ref, "Fit"] },
      }),
    ),
  ).toMatchObject({ kind: "unavailable" });
  expect(
    read(
      pdf.context.obj({
        A: { S: "GoToR", D: [0, "Fit"], F: PDFString.of("other.pdf") },
      }),
    ),
  ).toMatchObject({ kind: "unavailable" });
  expect(
    read(
      pdf.context.obj({
        A: {
          S: "GoTo",
          D: [ref, "Fit"],
          Next: { S: "JavaScript", JS: PDFString.of("alert(1)") },
        },
      }),
    ),
  ).toMatchObject({ kind: "page", page: 1 });
  expect([...warnings]).toContain(
    "Additional PDF actions are not executed; only the primary destination is followed.",
  );
});
it("link inventory honors hidden flags, valid quadrilateral hotspots and malformed neighbors without altering source", async () => {
  const { pdf } = await navigationFixture();
  const base = {
    Type: "Annot",
    Subtype: "Link",
    Rect: [0, 0, 200, 100],
    Dest: [pdf.getPage(1).ref, "Fit"],
  };
  pdf.getPage(0).node.set(
    PDFName.of("Annots"),
    pdf.context.obj([
      { ...base, QuadPoints: [10, 10, 80, 10, 80, 40, 10, 40] },
      { ...base, QuadPoints: [0, 0, 300, 0, 300, 100, 0, 100] },
      { ...base, F: 2 },
      { ...base, F: 32 },
      { ...base, Rect: [0, "bad", 10, 20] },
      { ...base, Contents: PDFString.of("Last valid link") },
      { ...base, F: 8 },
      {
        ...base,
        OC: pdf.context.register(
          pdf.context.obj({ Type: "OCG", Name: PDFString.of("Hidden links") }),
        ),
      },
    ]),
  );
  const bytes = await pdf.save(),
    reopened = await PDFDocument.load(bytes),
    result = readPageLinks(reopened, 0);
  expect(result.links.map((l) => l.id)).toEqual([0, 1, 5]);
  expect(result.links[0].regions[0]).toHaveLength(4);
  expect(Math.max(...result.links[0].regions[0].map((p) => p.x))).toBe(80);
  expect(Math.max(...result.links[1].regions[0].map((p) => p.x))).toBe(200);
  expect(result.links[2].label).toBe("Last valid link");
  expect(result.warnings).toHaveLength(4);
  expect(readPageLinks(reopened, 0)).toEqual(result);
});

it("URI parsing accepts absolute web PDF fragments but never executes action chains or guesses relative bases", async () => {
  const { pdf } = await navigationFixture(),
    warnings = new Set<string>(),
    read = createTargetReader(pdf, warnings);
  expect(
    read(
      pdf.context.obj({
        A: {
          S: "URI",
          URI: PDFString.of("https://example.com/plans.pdf#page=4"),
          Next: { S: "JavaScript", JS: PDFString.of("no") },
        },
      }),
    ),
  ).toEqual({ kind: "uri", url: "https://example.com/plans.pdf#page=4" });
  expect(warnings.size).toBe(1);
  for (const uri of [
    "javascript:alert(1)",
    "file:///tmp/a.pdf",
    "../other.pdf",
    "https://name:password@example.com/",
    "https:\\example.com",
  ])
    expect(
      read(pdf.context.obj({ A: { S: "URI", URI: PDFString.of(uri) } })).kind,
    ).toBe("unavailable");
});
