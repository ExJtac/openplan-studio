import { expect, test } from "vitest";
import {
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  degrees,
} from "pdf-lib";
import { inspectAnnotations, setAnnotationMetadata } from "../annotation-data";
import {
  alignMarkups,
  applyMarkupEdits,
  copyMarkups,
  duplicateMarkups,
  pasteMarkups,
} from "../markup-editing";
import {
  areaBreakdown,
  calibrationForMarkup,
  emptyProject,
  markupScale,
  markupSchema,
  measurement,
  projectSchema,
  quantitySummary,
  transformScale,
  type Markup,
  type Point,
  type Scale,
} from "../model";
import { convertNativeAnnotations } from "../native-import";
import {
  applySheetRevisions,
  prepareSheetRevisions,
} from "../page-authoring/sheet-revisions";
import { revisionFrame } from "../page-authoring/revision-geometry";
import { polygonCutoutIssue } from "../polygon-geometry";
import {
  emptyToolLibrary,
  parseToolLibrary,
  placeTool,
  saveTool,
  toolProperties,
} from "../tool-library";

const foot = 0.3048;
const scale: Scale = {
  metersPerPoint: foot / 2,
  metersPerPointY: foot,
  unit: "ft",
  label: "Separate axes",
};
function rectangle(x: number, y: number, width: number, height: number) {
  return [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
  ];
}
const outer = rectangle(10, 10, 20, 15);
const opening = rectangle(13, 13, 4, 3);
const other = rectangle(21, 19, 4, 2);
const mark: Markup = {
  id: "floor",
  page: 0,
  kind: "area",
  points: outer,
  cutouts: [opening, other],
  color: "#d94841",
  width: 2,
  text: "Floor slab",
  author: "Reviewer",
  status: "Open",
  layer: "General",
  created: "",
  depthMeters: 2.5 * foot,
  calibration: { kind: "page", scale },
};
const base = {
  ...emptyProject("floor.pdf"),
  markups: [mark],
  scales: { 0: scale },
};
function cutoutOffsets(markup: Markup, matrix: number[]) {
  const [a, b, c, d] = matrix;
  const paperScale = transformScale(markupScale(markup)!, matrix);
  const origin = markup.points[0];
  return markup.cutouts!.flatMap((ring) =>
    ring.flatMap((point) => {
      const x = point.x - origin.x,
        y = point.y - origin.y;
      return [
        (a * x + c * y) * paperScale.metersPerPoint,
        (b * x + d * y) *
          (paperScale.metersPerPointY ?? paperScale.metersPerPoint),
      ];
    }),
  );
}
function expectRelativeCutouts(
  source: Markup,
  from: number[],
  target: Markup,
  to: number[],
) {
  const expected = cutoutOffsets(source, from);
  const actual = cutoutOffsets(target, to);
  expect(actual).toHaveLength(expected.length);
  for (const [index, value] of actual.entries())
    expect(value).toBeCloseTo(expected[index], 9);
}

test("Area and Volume deduct the same interior geometry under separate X/Y scales", () => {
  const volume: Markup = { ...mark, id: "volume", kind: "volume" };
  const breakdown = areaBreakdown(mark)!;
  expect(breakdown.gross).toBeCloseTo(150);
  expect(breakdown.deduction).toBeCloseTo(10);
  expect(breakdown.net).toBeCloseTo(140);
  expect(breakdown.cutouts[0]).toBeCloseTo(6);
  expect(breakdown.cutouts[1]).toBeCloseTo(4);
  expect(measurement(mark)?.value).toBeCloseTo(140);
  expect(measurement(volume)?.value).toBeCloseTo(350);
  expect(measurement({ ...volume, depthMeters: foot })?.value).toBeCloseTo(140);
  expect(
    measurement({ ...mark, cutouts: [[...opening].reverse(), other] })?.value,
  ).toBeCloseTo(140);
  const unresolved: Markup = {
    ...volume,
    calibration: { kind: "unresolved", reason: "crossing", regionIds: [] },
  };
  expect(measurement(unresolved, scale)).toBeNull();
  const summary = quantitySummary({ ...base, markups: [mark, volume] });
  expect(summary.totals.map((row) => row.kind)).toEqual(["area", "volume"]);
  expect(summary.totals[0].value).toBeCloseTo(140);
  expect(summary.totals[1].value).toBeCloseTo(350);
});

test("cutouts reject contact, containment, concave escape and malformed rings without changing valid markup", () => {
  const concave: Point[] = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 7, y: 10 },
    { x: 7, y: 3 },
    { x: 3, y: 3 },
    { x: 3, y: 10 },
    { x: 0, y: 10 },
  ];
  expect(polygonCutoutIssue(concave, [rectangle(1, 5, 8, 1)])).toMatch(
    /strictly inside/,
  );
  const outside = rectangle(9, 13, 3, 3);
  const touchesOuterEdge = rectangle(10, 13, 3, 3);
  for (const ring of [outside, touchesOuterEdge, rectangle(50, 50, 1, 1)]) {
    expect(polygonCutoutIssue(outer, [ring])).toMatch(/strictly inside/);
  }
  for (const ring of [
    rectangle(17, 13, 2, 2),
    rectangle(16, 15, 2, 2),
    rectangle(14, 14, 1, 1),
  ]) {
    expect(polygonCutoutIssue(outer, [opening, ring])).toMatch(/stay separate/);
  }
  const bow = [opening[0], opening[2], opening[1], opening[3]];
  expect(polygonCutoutIssue(outer, [bow])).toMatch(/crossed or retraced/);
  expect(polygonCutoutIssue(outer, [[...opening, opening[0]]])).toMatch(
    /crossed or retraced/,
  );
  expect(polygonCutoutIssue(bow, [opening])).toMatch(
    /outline must be a simple polygon/,
  );
  expect(
    markupSchema.safeParse({
      ...mark,
      kind: "rectangle",
      points: outer.slice(0, 2),
    }).success,
  ).toBe(false);
  expect(
    markupSchema.safeParse({ ...mark, cutouts: undefined, points: bow })
      .success,
  ).toBe(true);
  expect(() =>
    applyMarkupEdits(
      base,
      new Map([[mark.id, { points: rectangle(14, 10, 16, 15) }]]),
    ),
  ).toThrow(/strictly inside/);
  expect(measurement(base.markups[0])?.value).toBeCloseTo(140);
});

test("strict auto calibration sees measured material and every boundary but ignores a region wholly in a cutout", () => {
  const region = (id: string, x: number, y: number) => ({
    id,
    page: 0,
    name: id,
    scale: { ...scale, metersPerPoint: foot },
    bounds: { x, y, width: 1, height: 1 },
  });
  const voidRegion = region("inside opening", 14, 14);
  const touch = region("touching edge", 13, 14);
  const fill = region("on slab", 11, 14);
  for (const candidate of [touch, fill]) {
    expect(
      calibrationForMarkup(
        { ...base, scaleRegions: [voidRegion, candidate] },
        mark,
      ),
    ).toEqual({
      kind: "unresolved",
      reason: "crossing",
      regionIds: [candidate.id],
    });
  }
  const inVoid = { ...base, scaleRegions: [voidRegion] };
  expect(calibrationForMarkup(inVoid, mark)).toEqual({ kind: "page", scale });
  const enlarged = { ...scale, metersPerPoint: foot };
  const project = { ...inVoid, scales: { 0: enlarged } };
  const edited = applyMarkupEdits(
    project,
    new Map([[mark.id, { cutouts: [opening] }]]),
  ).markups[0];
  expect(measurement(edited)?.value).toBeCloseTo(144);
  const recalculated = {
    ...edited,
    calibration: calibrationForMarkup(project, edited),
  };
  expect(measurement(recalculated)?.value).toBeCloseTo(288);
  const explicit = { ...project, regionSelection: { 0: "pdf" as const } };
  expect(calibrationForMarkup(explicit, mark)).toEqual({
    kind: "page",
    scale: enlarged,
  });
});

test("transfers move all rings, preserve quantities, and prevent legacy format claims", () => {
  const from = {
    transform: [1.5, 0, 0, -1.5, -20, 380],
    width: 600,
    height: 500,
  };
  const to = { transform: [0, 2, 2, 0, -60, -30], width: 500, height: 800 };
  expect(projectSchema.parse(base).markups).toEqual([mark]);
  expect(projectSchema.safeParse({ ...base, version: 13 }).success).toBe(false);
  const { cutouts: _cutouts, ...unmodified } = mark;
  expect(
    projectSchema.parse({ ...base, version: 13, markups: [unmodified] })
      .version,
  ).toBe(14);
  const payload = JSON.parse(copyMarkups(base, [mark], from));
  expect(payload.version).toBe(6);
  expect(() =>
    pasteMarkups(JSON.stringify({ ...payload, version: 5 }), to, 1),
  ).toThrow(/invalid/);
  const transferred = pasteMarkups(JSON.stringify(payload), to, 1)[0];
  const duplicate = duplicateMarkups(base, [mark], from)[0];
  const tool = saveTool("Floor slab", base, [mark], from);
  expect(toolProperties(tool)).not.toHaveProperty("cutouts");
  const library = emptyToolLibrary();
  expect(library.version).toBe(5);
  library.sets[0].baseline = transformScale(scale, from.transform);
  library.sets[0].scaleEnabled = true;
  library.sets[0].tools = [{ ...tool, mode: "drawing" }];
  expect(() =>
    parseToolLibrary(JSON.stringify({ ...library, version: 4 })),
  ).toThrow(/supported/);
  const [set] = parseToolLibrary(JSON.stringify(library)).sets;
  const destination = {
    ...base,
    scales: { 1: { ...scale, metersPerPointY: foot * 3 } },
  };
  const placed = placeTool(
    set.tools[0],
    set,
    destination,
    to,
    1,
    { x: 200, y: 200 },
    { kind: "page" },
  )[0];
  const paired = { ...base, markups: [mark, duplicate] };
  const [, aligned] = alignMarkups(
    paired,
    paired.markups,
    from,
    "left",
  ).markups;
  for (const copy of [transferred, duplicate, placed, aligned]) {
    expect(copy.cutouts).toHaveLength(2);
    expect(copy.cutouts).not.toEqual(mark.cutouts);
    expect(measurement(copy)?.value).toBeCloseTo(140, 8);
  }
  for (const copy of [transferred, placed])
    expectRelativeCutouts(mark, from.transform, copy, to.transform);
  for (const copy of [duplicate, aligned])
    expectRelativeCutouts(mark, from.transform, copy, from.transform);
  expect(aligned.cutouts?.[0][0].x).toBeCloseTo(opening[0].x);
});

test("revision transfers keep inner and outer rings together across crop, rotation and UserUnit", async () => {
  const original = await PDFDocument.create();
  original.addPage([360, 300]).setCropBox(15, 20, 310, 260);
  const newer = await PDFDocument.create();
  const page = newer.addPage([500, 400]);
  page.setCropBox(30, 35, 450, 340);
  page.setRotation(degrees(90));
  page.node.set(PDFName.of("UserUnit"), PDFNumber.of(2));
  const snapshot = { project: base, pdf: await original.save(), originals: {} };
  const prepared = await prepareSheetRevisions(
    snapshot,
    [{ name: "revision.pdf", bytes: await newer.save() }],
    [0],
  );
  const result = await applySheetRevisions(prepared, {
    pairs: [{ previous: 0, revised: 1 }],
    copyMarkups: true,
    scales: "revised",
    alignment: "paper",
  });
  const copy = result.snapshot.project.markups.find((m) => m.page === 1)!;
  expect(copy.cutouts).not.toEqual(mark.cutouts);
  expect(copy.cutouts).toHaveLength(2);
  expect(measurement(copy)?.value).toBeCloseTo(140);
  const revised = await PDFDocument.load(result.snapshot.pdf);
  expectRelativeCutouts(
    mark,
    revisionFrame(original.getPage(0), base, 0).transform,
    copy,
    revisionFrame(revised.getPage(1), result.snapshot.project, 1).transform,
  );
  expect(
    result.snapshot.originals[result.snapshot.project.sourceDocuments![0].id],
  ).toEqual(snapshot.pdf);
});

test("bound cutout stamps reopen with exact rings and unsupported foreign stamps remain source-backed", async () => {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([200, 200]);
  const dict = pdf.context.obj({
    Type: "Annot",
    Subtype: "Stamp",
    Rect: [10, 10, 30, 25],
  });
  page.node.addAnnot(pdf.context.register(dict));
  await setAnnotationMetadata(dict, pdf.context, mark);
  const key = PDFName.of("OpenPlan");
  const data = JSON.parse(dict.lookup(key, PDFHexString).decodeText());
  expect(data.version).toBe(7);
  expect(
    (await inspectAnnotations(await pdf.save(), "floor.pdf")).project.markups,
  ).toEqual([mark]);
  dict.set(key, PDFHexString.fromText(JSON.stringify({ ...data, version: 6 })));
  const legacy = await inspectAnnotations(await pdf.save(), "older.pdf");
  expect(legacy.project.markups).toHaveLength(0);
  expect(legacy.coverage.preserved).toBe(1);
  dict.delete(key);
  const unbound = await convertNativeAnnotations(
    await pdf.save(),
    emptyProject("unbound.pdf"),
  );
  expect(unbound.converted).toBe(0);
  expect(unbound.coverage.preserved).toBe(1);
});
