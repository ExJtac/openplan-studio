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
  cutoutMaterial,
  label,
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
  return markup.cutouts!.flatMap((cutout) =>
    (Array.isArray(cutout)
      ? cutout
      : [cutout.center, cutout.axisA, cutout.axisB]
    ).flatMap((point) => {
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
  expect(breakdown.clippedFootprints[0]).toBeCloseTo(6);
  expect(breakdown.clippedFootprints[1]).toBeCloseTo(4);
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

test("Boolean cutters keep independent inputs and deduct their clipped union once", () => {
  const square = rectangle(0, 0, 10, 10);
  const testCases: {
    cutters: Point[][];
    net: number;
    shells: number;
    footprints: number[];
  }[] = [
    {
      cutters: [rectangle(1, 1, 5, 5), rectangle(4, 4, 5, 5)],
      net: 54,
      shells: 1,
      footprints: [25, 25],
    },
    {
      cutters: [rectangle(1, 1, 4, 4), rectangle(5, 1, 4, 4)],
      net: 68,
      shells: 1,
      footprints: [16, 16],
    },
    {
      cutters: [rectangle(1, 1, 4, 4), rectangle(5, 5, 4, 4)],
      net: 68,
      shells: 1,
      footprints: [16, 16],
    },
    { cutters: [rectangle(-2, 2, 5, 6)], net: 82, shells: 1, footprints: [18] },
    {
      cutters: [rectangle(4, -1, 2, 12)],
      net: 80,
      shells: 2,
      footprints: [20],
    },
    {
      cutters: [rectangle(-1, -1, 12, 12)],
      net: 0,
      shells: 0,
      footprints: [100],
    },
    {
      cutters: [
        rectangle(2, 2, 4, 4),
        rectangle(2, 2, 4, 4),
        rectangle(3, 3, 2, 2),
      ],
      net: 84,
      shells: 1,
      footprints: [16, 16, 4],
    },
    {
      cutters: [rectangle(10, 0, 2, 10), rectangle(15, 15, 2, 2)],
      net: 100,
      shells: 1,
      footprints: [0, 0],
    },
  ];
  for (const { cutters, net, shells, footprints } of testCases) {
    const parsed = markupSchema.parse({
      ...mark,
      points: square,
      cutouts: cutters,
    });
    const material = cutoutMaterial(parsed);
    expect(material).toMatchObject({
      ok: true,
      grossArea: 100,
      netArea: net,
      clippedFootprints: footprints,
    });
    expect(material?.ok && material.remaining).toHaveLength(shells);
    expect(cutoutMaterial(parsed)).toBe(material);
    expect(parsed.cutouts).toEqual(cutters);
    expect(measurement(parsed)?.value).toBeCloseTo(net * 0.5, 8);
    for (const version of [14, 15]) {
      expect(
        projectSchema.safeParse({ ...base, version, markups: [parsed] })
          .success,
      ).toBe(false);
    }
  }
  const separateCutters = {
    ...mark,
    kind: "volume" as const,
    points: square,
    cutouts: [rectangle(-2, 2, 8, 6), rectangle(4, 4, 8, 2)],
    depthMeters: 3,
    calibration: {
      kind: "page" as const,
      scale: {
        unit: "m" as const,
        label: "metric X/Y",
        metersPerPoint: 0.2,
        metersPerPointY: 0.5,
      },
    },
  };
  const net = areaBreakdown(separateCutters)!;
  expect(net.gross).toBeCloseTo(10);
  expect(net.deduction).toBeCloseTo(4.4);
  expect(net.net).toBeCloseTo(5.6);
  expect(net.netVolume).toBeCloseTo(16.8);
  expect(cutoutMaterial(separateCutters)).toMatchObject({
    ok: true,
    clippedFootprints: [36, 12],
  });
});

test("concave crossings clip while malformed rings and self-crossed outline edits reject atomically", () => {
  const concave = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 7, y: 10 },
    { x: 7, y: 3 },
    { x: 3, y: 3 },
    { x: 3, y: 10 },
    { x: 0, y: 10 },
  ];
  const current = {
    ...mark,
    points: concave,
    cutouts: [rectangle(1, 5, 8, 1)],
  };
  expect(cutoutMaterial(markupSchema.parse(current))).toMatchObject({
    ok: true,
    grossArea: 72,
    netArea: 68,
  });
  expect(
    projectSchema.safeParse({ ...base, version: 15, markups: [current] })
      .success,
  ).toBe(false);
  const bow = [opening[0], opening[2], opening[1], opening[3]];
  const invalid = { ...mark, cutouts: [bow] };
  expect(cutoutMaterial(invalid)).toMatchObject({
    ok: false,
    message: expect.stringMatching(/crossed or retraced/),
  });
  expect(label(invalid)).toBe("Invalid cutout geometry");
  expect(markupSchema.safeParse(invalid).success).toBe(false);
  expect(
    markupSchema.safeParse({ ...mark, cutouts: [[...opening, opening[0]]] })
      .success,
  ).toBe(false);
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
    applyMarkupEdits(base, new Map([[mark.id, { points: bow }]])),
  ).toThrow(/simple polygon/);
  expect(measurement(base.markups[0])?.value).toBeCloseTo(140);
  const clipped = applyMarkupEdits(
    base,
    new Map([[mark.id, { points: rectangle(14, 10, 16, 15) }]]),
  ).markups[0];
  expect(clipped.cutouts).toEqual(mark.cutouts);
  expect(measurement(clipped)?.value).toBeCloseTo(111.5);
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

test("strict scale fitting uses the new shell and void boundaries, with page fallback for empty material", () => {
  const sideRemoved = {
    ...mark,
    points: rectangle(0, 0, 10, 10),
    cutouts: [rectangle(-2, -2, 7, 14)],
  };
  const removed = {
    id: "removed",
    page: 0,
    name: "Removed",
    scale,
    bounds: { x: 0, y: 0, width: 4, height: 10 },
  };
  const remaining = {
    id: "remaining",
    page: 0,
    name: "Remaining",
    scale: { ...scale, metersPerPoint: foot },
    bounds: { x: 5, y: 0, width: 5, height: 10 },
  };
  const regions = { ...base, scaleRegions: [removed, remaining] };
  expect(calibrationForMarkup(regions, sideRemoved)).toEqual({
    kind: "region",
    id: remaining.id,
    name: remaining.name,
    scale: remaining.scale,
  });
  const touchesNewEdge = {
    ...removed,
    bounds: { ...removed.bounds, width: 5 },
  };
  expect(
    calibrationForMarkup(
      { ...base, scaleRegions: [touchesNewEdge] },
      sideRemoved,
    ),
  ).toEqual({
    kind: "unresolved",
    reason: "crossing",
    regionIds: ["removed"],
  });
  expect(
    calibrationForMarkup(
      { ...regions, regionSelection: { 0: "pdf" } },
      sideRemoved,
    ),
  ).toEqual({
    kind: "region",
    id: removed.id,
    name: removed.name,
    scale,
  });
  const empty = { ...sideRemoved, cutouts: [rectangle(-2, -2, 14, 14)] };
  expect(calibrationForMarkup(regions, empty)).toEqual({ kind: "page", scale });
});

test("current cutout transfers preserve advanced cutters while legacy envelopes accept earlier strict rings only", () => {
  const advanced = {
    ...mark,
    cutouts: [rectangle(7, 12, 8, 8), rectangle(13, 15, 10, 7)],
  };
  const current = { ...base, markups: [advanced] };
  const from = {
    transform: [1.5, 0, 0, -1.5, -20, 380],
    width: 600,
    height: 500,
  };
  const to = { transform: [0, 2, 2, 0, -60, -30], width: 500, height: 800 };
  const payload = JSON.parse(copyMarkups(current, [advanced], from));
  const strictClipboard = JSON.parse(copyMarkups(base, [mark], from));
  for (const version of [6, 7]) {
    expect(() =>
      pasteMarkups(JSON.stringify({ ...payload, version }), to, 1),
    ).toThrow(/invalid/);
    expect(
      pasteMarkups(JSON.stringify({ ...strictClipboard, version }), to, 1)
        .markups[0].cutouts,
    ).toHaveLength(2);
  }
  const pasted = pasteMarkups(JSON.stringify(payload), to, 1).markups[0];
  expectRelativeCutouts(advanced, from.transform, pasted, to.transform);
  const library = emptyToolLibrary();
  const [set] = library.sets;
  set.tools = [
    { ...saveTool("Advanced", current, [advanced], from), mode: "drawing" },
  ];
  for (const version of [5, 6]) {
    expect(() =>
      parseToolLibrary(JSON.stringify({ ...library, version })),
    ).toThrow(/supported/);
    const strict = structuredClone(library);
    strict.sets[0].tools = [saveTool("Strict", base, [mark], from)];
    expect(
      parseToolLibrary(JSON.stringify({ ...strict, version })).sets[0].tools[0]
        .markups[0].cutouts,
    ).toHaveLength(2);
  }
  set.baseline = transformScale(scale, from.transform);
  set.scaleEnabled = true;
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
    { kind: "auto" },
  )[0];
  expectRelativeCutouts(advanced, from.transform, placed, to.transform);
  expect(measurement(placed)?.value).toBeCloseTo(
    measurement(advanced)!.value,
    8,
  );
  const empty = { ...advanced, cutouts: [rectangle(0, 0, 50, 40)] };
  const emptyTool = {
    ...saveTool("No material", current, [empty], from),
    mode: "drawing" as const,
  };
  const zone = {
    id: "anchor",
    page: 1,
    name: "Anchor region",
    bounds: { x: 198, y: 198, width: 4, height: 4 },
    scale,
  };
  const emptyPlaced = placeTool(
    emptyTool,
    set,
    { ...destination, scaleRegions: [zone] },
    to,
    1,
    { x: 200, y: 200 },
    { kind: "auto" },
  )[0];
  expect(measurement(emptyPlaced)?.value).toBe(0);
  expect(cutoutMaterial(emptyPlaced)).toMatchObject({
    ok: true,
    remaining: [],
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
  ).toBe(24);
  const payload = JSON.parse(copyMarkups(base, [mark], from));
  expect(payload.version).toBe(16);
  expect(() =>
    pasteMarkups(JSON.stringify({ ...payload, version: 5 }), to, 1),
  ).toThrow(/invalid/);
  const transferred = pasteMarkups(JSON.stringify(payload), to, 1).markups[0];
  const duplicate = duplicateMarkups(base, [mark], from)[0];
  const tool = saveTool("Floor slab", base, [mark], from);
  expect(toolProperties(tool)).not.toHaveProperty("cutouts");
  const library = emptyToolLibrary();
  expect(library.version).toBe(15);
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
  const alignedCutter = aligned.cutouts?.[0];
  if (!Array.isArray(alignedCutter))
    throw new Error("Expected a polygon cutter.");
  expect(alignedCutter[0].x).toBeCloseTo(opening[0].x);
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
  expect(data.version).toBe(17);
  expect(
    (await inspectAnnotations(await pdf.save(), "floor.pdf")).project.markups,
  ).toEqual([mark]);
  dict.set(key, PDFHexString.fromText(JSON.stringify({ ...data, version: 6 })));
  const legacy = await inspectAnnotations(await pdf.save(), "older.pdf");
  expect(legacy.project.markups).toHaveLength(0);
  expect(legacy.coverage.preserved).toBe(1);
  for (const version of [7, 8]) {
    dict.set(key, PDFHexString.fromText(JSON.stringify({ ...data, version })));
    expect(
      (await inspectAnnotations(await pdf.save(), "strict.pdf")).project
        .markups,
    ).toEqual([mark]);
  }
  const advanced = { ...mark, cutouts: [rectangle(7, 12, 8, 8)] };
  await setAnnotationMetadata(dict, pdf.context, advanced);
  const current = JSON.parse(dict.lookup(key, PDFHexString).decodeText());
  expect(
    (await inspectAnnotations(await pdf.save(), "current.pdf")).project.markups,
  ).toEqual([advanced]);
  for (const version of [7, 8]) {
    dict.set(
      key,
      PDFHexString.fromText(JSON.stringify({ ...current, version })),
    );
    const rejected = await inspectAnnotations(
      await pdf.save(),
      "legacy-claim.pdf",
    );
    expect(rejected.project.markups).toHaveLength(0);
    expect(rejected.coverage.preserved).toBe(1);
  }
  dict.delete(key);
  const unbound = await convertNativeAnnotations(
    await pdf.save(),
    emptyProject("unbound.pdf"),
  );
  expect(unbound.converted).toBe(0);
  expect(unbound.coverage.preserved).toBe(1);
});
