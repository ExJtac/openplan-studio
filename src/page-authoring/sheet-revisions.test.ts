import { test, expect } from "vitest";
import {
  PDFDocument,
  PDFArray,
  PDFDict,
  PDFName,
  PDFNumber,
  PDFString,
  degrees,
} from "pdf-lib";
import { cropFixture } from "../../tests/fixtures/crops";
import {
  emptyProject,
  measurement,
  projectSchema,
  createRevisionPageResolver,
} from "../model";
import { saveProject, loadProject } from "../project";
import { organizePDFPages } from "../page-export";
import {
  prepareSheetRevisions,
  applySheetRevisions,
  matchRevisionPages,
} from "./sheet-revisions";
import { revisionFrame } from "./revision-geometry";
import {
  captionGeometry,
  captionPoints,
} from "../viewing/measurement-captions";

async function fixture() {
  const { source, project } = await cropFixture();
  project.pageOrder = [1, 0];
  const pdf = await PDFDocument.create();
  const first = pdf.addPage([800, 600]);
  first.setMediaBox(-40, -60, 800, 600);
  first.setCropBox(20, 30, 700, 500);
  first.setRotation(degrees(270));
  first.node.set(PDFName.of("UserUnit"), PDFNumber.of(2));
  const second = pdf.addPage([600, 400]);
  second.drawText("REVISED DRAWING", { x: 100, y: 250 });
  for (const mark of project.markups.filter((m) => m.page === 0))
    mark.groupPath = [{ id: "existing-group", name: "Assembly" }];
  const base = { project, pdf: source, originals: {} };
  const input = { name: "revised.pdf", bytes: await pdf.save() };
  return {
    base,
    input,
    prepared: await prepareSheetRevisions(base, [input], [0, 1]),
  };
}
test("paired revisions retain originals, previous markups and history while transferring paper position and fixed quantities", async () => {
  const { base, input, prepared } = await fixture(),
    before = structuredClone(base.project);
  const result = await applySheetRevisions(prepared, {
    pairs: [{ previous: 0, revised: 4 }],
    copyMarkups: true,
    scales: "revised",
    alignment: "paper",
  });
  expect(base.project).toEqual(before);
  expect(result.snapshot.project.pageOrder).toEqual([1, 4]);
  expect(result.unused).toEqual([5]);
  expect(result.snapshot.project.markups.filter((m) => m.page < 4)).toEqual(
    base.project.markups,
  );
  const copied = result.snapshot.project.markups.filter((m) => m.page === 4);
  expect(copied).toHaveLength(2);
  expect(copied[0].id).not.toBe(base.project.markups[0].id);
  expect(copied[0].groupPath![0].id).not.toBe("existing-group");
  expect(copied[0].groupPath).toEqual(copied[1].groupPath);
  expect(measurement(copied[0])).toEqual(
    measurement(base.project.markups[0], base.project.scales[0]),
  );
  expect(result.snapshot.project.scales[4]).toBeUndefined();
  const pdf = await PDFDocument.load(result.snapshot.pdf);
  const from = revisionFrame(pdf.getPage(0), base.project, 0),
    to = revisionFrame(pdf.getPage(4), result.snapshot.project, 4);
  const position = (point: { x: number; y: number }, frame: typeof from) => [
    frame.transform[0] * point.x +
      frame.transform[2] * point.y +
      frame.transform[4],
    frame.transform[1] * point.x +
      frame.transform[3] * point.y +
      frame.transform[5],
  ];
  const expected = position(base.project.markups[0].points[0], from),
    actual = position(copied[0].points[0], to);
  expect(actual[0]).toBeCloseTo(expected[0]);
  expect(actual[1]).toBeCloseTo(expected[1]);
  expect(createRevisionPageResolver(result.snapshot.project)(0)).toBe(4);
  const fork = structuredClone(result.snapshot.project);
  fork.sheetRevisions.push({ ...fork.sheetRevisions[0], revised: 5 });
  expect(createRevisionPageResolver(fork)(0)).toBe(4);
  expect(projectSchema.parse(fork)).toEqual(fork);
  expect(
    createRevisionPageResolver({
      ...result.snapshot.project,
      pageOrder: [0, 1, 4],
    })(0),
  ).toBe(0);
  const archive = await saveProject(
    result.snapshot.project,
    result.snapshot.pdf,
    result.snapshot.originals,
  );
  const reopened = await loadProject(archive.buffer as ArrayBuffer);
  expect(reopened.project).toEqual(result.snapshot.project);
  expect(Object.values(reopened.originals)).toEqual([base.pdf, input.bytes]);
  const next = await prepareSheetRevisions(reopened, [input], [4]);
  const repeated = await applySheetRevisions(next, {
    pairs: [{ previous: 4, revised: 7 }],
    copyMarkups: true,
    scales: "previous",
    alignment: "paper",
  });
  expect(repeated.snapshot.project.pageOrder).toEqual([1, 7]);
  expect(createRevisionPageResolver(repeated.snapshot.project)(0)).toBe(7);
  expect(repeated.snapshot.project.sheetRevisions).toHaveLength(2);
  const restoredIntermediate = {
    ...repeated.snapshot.project,
    pageOrder: [1, 4, 7],
  };
  const resolve = createRevisionPageResolver(restoredIntermediate);
  expect(resolve(0)).toBe(7);
  expect(resolve(4)).toBe(4);
  const branched = {
    ...restoredIntermediate,
    sheetRevisions: [
      { ...restoredIntermediate.sheetRevisions[0], revised: 5 },
      ...restoredIntermediate.sheetRevisions,
    ],
    pageOrder: [1, 4, 5, 7],
  };
  expect(createRevisionPageResolver(branched)(0)).toBe(7);
});

test("revision options distinguish raw coordinates, copied markups and transferred page/region scales", async () => {
  const { base, input } = await fixture();
  base.project.scaleRegions.push({
    id: "detail",
    name: "Detail",
    page: 0,
    bounds: { x: 100, y: 100, width: 200, height: 100 },
    scale: {
      metersPerPoint: 0.02,
      metersPerPointY: 0.03,
      unit: "m",
      label: "Detail",
    },
  });
  const prepared = await prepareSheetRevisions(base, [input], [0, 1]);
  const result = await applySheetRevisions(prepared, {
    pairs: [{ previous: 0, revised: 4 }],
    copyMarkups: false,
    scales: "previous",
    alignment: "coordinates",
  });
  expect(
    result.snapshot.project.markups.filter((m) => m.page === 4),
  ).toHaveLength(0);
  expect(result.snapshot.project.scales[4].metersPerPoint).toBe(
    base.project.scales[0].metersPerPoint,
  );
  expect(
    result.snapshot.project.scaleRegions.find((r) => r.page === 4),
  ).toMatchObject({
    bounds: base.project.scaleRegions[0].bounds,
    scale: base.project.scaleRegions[0].scale,
  });
  expect(result.snapshot.project.sheetRevisions[0]).toMatchObject({
    previous: 0,
    revised: 4,
    copiedMarkups: false,
    scales: "previous",
    alignment: "coordinates",
  });
  for (const pairs of [
    [],
    [{ previous: 2, revised: 4 }],
    [{ previous: 0, revised: 0 }],
    [
      { previous: 0, revised: 4 },
      { previous: 1, revised: 4 },
    ],
  ])
    await expect(
      applySheetRevisions(prepared, {
        pairs,
        copyMarkups: true,
        scales: "revised",
        alignment: "paper",
      }),
    ).rejects.toThrow();
});

test("paper-aligned revisions preserve custom caption geometry and report anchors outside the revised sheet", async () => {
  const { base, input } = await fixture();
  base.project.markups = base.project.markups.filter(
    (mark) => mark.kind === "length",
  );
  const original = base.project.markups.find((mark) => mark.page === 0)!;
  original.kind = "radius";
  original.captionPlacements = {
    total: { offset: { x: -250, y: 14 }, rotation: 25, alignment: "start" },
  };
  const prepared = await prepareSheetRevisions(base, [input], [0, 1]);
  const result = await applySheetRevisions(prepared, {
    pairs: [{ previous: 0, revised: 4 }],
    copyMarkups: true,
    scales: "revised",
    alignment: "paper",
  });
  const pdf = await PDFDocument.load(result.snapshot.pdf);
  const revised = result.snapshot.project.markups.find(
    (mark) => mark.page === 4,
  )!;
  expect(revised.kind).toBe("radius");
  expect(measurement(revised)!.value).toBeCloseTo(measurement(original)!.value);
  const [from, to] = [
    revisionFrame(pdf.getPage(0), base.project, 0),
    revisionFrame(pdf.getPage(4), result.snapshot.project, 4),
  ];
  const paper =
    (frame: typeof from) =>
    ({ x, y }: { x: number; y: number }) => {
      const [a, b, c, d, e, f] = frame.transform;
      return { x: a * x + c * y + e, y: b * x + d * y + f };
    };
  const appearance = (mark: typeof original, frame: typeof from) =>
    captionGeometry(
      captionPoints(mark, "total"),
      "total",
      mark.captionPlacements?.total,
      paper(frame),
    );
  const previous = appearance(original, from);
  const next = appearance(revised, to);
  expect(next.anchor.x).toBeCloseTo(previous.anchor.x, 10);
  expect(next.anchor.y).toBeCloseTo(previous.anchor.y, 10);
  expect(next.rotation).toBeCloseTo(previous.rotation, 10);
  expect(
    revised.points
      .map(paper(to))
      .every(({ x, y }) => x >= 0 && x <= to.width && y >= 0 && y <= to.height),
  ).toBe(true);
  expect(result.outside).toEqual([4]);
  expect(result.warnings.join(" ")).toContain(
    "caption anchors outside the visible paper",
  );
});

test("label matching leaves ambiguous or missing labels unassigned and revision metadata rejects forward/cyclic identities", () => {
  expect(
    matchRevisionPages(
      [0, 1, 2],
      [3, 4, 5],
      ["A1", "A2", "A3", "A3", "A1", "A2"],
      "labels",
    ),
  ).toEqual([
    { previous: 0, revised: 4 },
    { previous: 1, revised: 5 },
    { previous: 2, revised: 3 },
  ]);
  expect(
    matchRevisionPages([0, 1], [2, 3], ["A1", "A1", "A1", "A2"], "labels"),
  ).toEqual([]);
  expect(
    matchRevisionPages([0, 1], [2, 3], ["A1", "A2", "A1", "A1"], "labels"),
  ).toEqual([]);
  expect(matchRevisionPages([1, 0], [3], [], "order")).toEqual([
    { previous: 1, revised: 3 },
  ]);
  const old = { ...emptyProject("v10"), version: 10 };
  expect(projectSchema.parse(old).version).toBe(17);
  const revision = {
    previous: 1,
    revised: 0,
    created: "now",
    copiedMarkups: true,
    alignment: "paper",
    scales: "revised",
  };
  expect(
    projectSchema.safeParse({
      ...emptyProject("bad"),
      sheetRevisions: [revision],
    }).success,
  ).toBe(false);
  expect(
    projectSchema.safeParse({
      ...old,
      sheetRevisions: [{ ...revision, previous: 0, revised: 1 }],
    }).success,
  ).toBe(false);
});

test("export redirects old direct and named destinations to an included revision without breaking its page identity", async () => {
  const pdf = await PDFDocument.create(),
    pages = [pdf.addPage(), pdf.addPage(), pdf.addPage()];
  const direct = pdf.context.obj({
    Subtype: "Link",
    Rect: [0, 0, 20, 20],
    Dest: [pages[0].ref, "XYZ", 20, 40, 2],
  });
  const named = pdf.context.obj({
    Subtype: "Link",
    Rect: [30, 0, 50, 20],
    A: { S: "GoTo", D: PDFString.of("old") },
  });
  pages[1].node.addAnnot(pdf.context.register(direct));
  pages[1].node.addAnnot(pdf.context.register(named));
  pdf.catalog.set(
    PDFName.of("Names"),
    pdf.context.obj({
      Dests: {
        Names: [PDFString.of("old"), [pages[0].ref, "FitR", 0, 0, 100, 100]],
      },
    }),
  );
  expect(organizePDFPages(pdf, [1, 2], null, new Map([[0, 2]]))).toEqual({
    disabledDestinations: 0,
    unresolvedDestinations: 0,
  });
  const destination = direct.lookup(PDFName.of("Dest"), PDFArray);
  expect(destination.asArray()).toEqual([pages[2].ref, PDFName.of("Fit")]);
  const names = pdf.catalog
    .lookup(PDFName.of("Names"), PDFDict)
    .lookup(PDFName.of("Dests"), PDFDict)
    .lookup(PDFName.of("Names"), PDFArray);
  expect(names.lookup(1, PDFArray).asArray()).toEqual(destination.asArray());
  expect(pdf.getPage(1).ref).toBe(pages[2].ref);
});
