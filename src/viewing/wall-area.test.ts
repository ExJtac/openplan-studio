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
  copyMarkups,
  applyMarkupEdits,
  duplicateMarkups,
  pasteMarkups,
} from "../markup-editing";
import {
  calibrationForMarkup,
  emptyProject,
  label,
  markupCSV,
  markupSchema,
  measurement,
  projectSchema,
  quantityCSV,
  quantitySummary,
  transformScale,
  wallAreaBreakdown,
  wallAreaLabels,
  type Markup,
  type Scale,
} from "../model";
import { convertNativeAnnotations } from "../native-import";
import {
  applySheetRevisions,
  prepareSheetRevisions,
} from "../page-authoring/sheet-revisions";
import {
  emptyToolLibrary,
  parseToolLibrary,
  placeTool,
  saveTool,
  toolProperties,
} from "../tool-library";
import { segmentCaptionCount } from "./measurement-captions";

const scale: Scale = {
  metersPerPoint: 0.25,
  metersPerPointY: 0.5,
  unit: "m",
  label: "Independent axes",
};
const points = [
  { x: 0, y: 0 },
  { x: 12, y: 0 },
  { x: 12, y: 8 },
];
const wall = {
  heightMeters: 2.5,
  closed: false,
  openings: [
    { id: "door", name: "Doors", widthMeters: 1, heightMeters: 2, count: 2 },
    {
      id: "window",
      name: "Windows",
      widthMeters: 0.5,
      heightMeters: 1,
      count: 3,
    },
  ],
};
const mark: Markup = {
  id: "wall",
  page: 0,
  kind: "wall-area",
  points,
  wall,
  color: "#d94841",
  width: 2,
  text: "West walls",
  author: "Reviewer",
  status: "Open",
  layer: "General",
  created: "",
  depthMeters: 900,
  calibration: { kind: "page", scale },
};
const project = {
  ...emptyProject("wall.pdf"),
  markups: [mark],
  scales: { 0: scale },
};

test("open and closed wall runs use both axes, retain planar segments, and treat exact full deductions as valid zero", () => {
  const parts = wallAreaBreakdown(mark)!;
  expect(parts).toMatchObject({
    runMeters: 7,
    heightMeters: 2.5,
    grossMetersSquared: 17.5,
    deductionMetersSquared: 5.5,
    netMetersSquared: 12,
  });
  expect(wallAreaLabels(mark)).toMatchObject({
    gross: "17.5 m²",
    deduction: "5.5 m²",
    net: "12 m²",
    openings: ["Doors: 1 m × 2 m × 2", "Windows: 0.5 m × 1 m × 3"],
  });
  expect(label(mark)).toBe("12 m²");
  expect(segmentCaptionCount(mark)).toBe(2);
  expect(
    measurement({ ...mark, kind: "length", points: points.slice(1) }),
  ).toEqual({ value: 4, unit: "m" });

  const placement = {
    offset: { x: 0, y: 0 },
    rotation: 12,
    alignment: "middle" as const,
  };
  const closed: Markup = {
    ...mark,
    wall: { ...wall, closed: true },
    captionPlacements: {
      total: placement,
      segments: { 0: placement, 2: placement },
    },
  };
  expect(segmentCaptionCount(closed)).toBe(3);
  expect(wallAreaBreakdown(closed)).toMatchObject({
    runMeters: 12,
    grossMetersSquared: 30,
    netMetersSquared: 24.5,
  });
  const reopened = applyMarkupEdits(
    { ...project, markups: [closed] },
    new Map([[mark.id, { wall }]]),
  ).markups[0];
  expect(reopened.captionPlacements).toEqual({
    total: placement,
    segments: { 0: placement },
  });
  expect(segmentCaptionCount(reopened)).toBe(2);
  const full: Markup = {
    ...mark,
    wall: {
      ...wall,
      openings: [
        { ...wall.openings[0], widthMeters: 7, heightMeters: 2.5, count: 1 },
      ],
    },
  };
  expect(measurement(full)).toEqual({ value: 0, unit: "m²" });
  const { wall: _unneeded, ...old } = mark;
  expect(measurement({ ...old, kind: "perimeter" })).toEqual({
    value: 12,
    unit: "m",
  });
});

test("each exclusion has its own status in labels, reports, and summary after recalibration", () => {
  const missing = {
    ...mark,
    id: "scale",
    calibration: { kind: "page" as const, scale: null },
  };
  const height = {
    ...mark,
    id: "height",
    wall: { ...wall, heightMeters: null },
  };
  const tooBig = { ...mark, id: "opening", wall: { ...wall, heightMeters: 1 } };
  const over = {
    ...mark,
    id: "over",
    calibration: {
      kind: "page" as const,
      scale: { ...scale, metersPerPoint: 0.05, metersPerPointY: 0.1 },
    },
  };
  const outOfRange = {
    ...mark,
    id: "range",
    wall: { ...wall, heightMeters: 1e308 },
  };
  const failures = [missing, height, tooBig, over, outOfRange];
  expect(failures.map((m) => measurement(m))).toEqual([
    null,
    null,
    null,
    null,
    null,
  ]);
  expect(failures.map((m) => label(m))).toEqual([
    "Set page scale",
    "Set wall height",
    "An opening exceeds the wall dimensions",
    "Openings exceed gross wall area",
    "Wall area is out of range",
  ]);
  expect(wallAreaBreakdown(over)).toMatchObject({
    heightMeters: 2.5,
    grossMetersSquared: 3.5000000000000004,
    deductionMetersSquared: 5.5,
    netMetersSquared: null,
  });
  const changed = { ...project, markups: [mark, ...failures] };
  const summary = quantitySummary(changed);
  expect(summary.totals[0].value).toBe(12);
  expect(summary.excluded.map(({ id, issue }) => [id, issue.kind])).toEqual([
    ["scale", "calibration"],
    ["height", "wall-height"],
    ["opening", "wall-opening-size"],
    ["over", "wall-deduction"],
    ["range", "wall-range"],
  ]);
  for (const result of [markupCSV(changed), quantityCSV(changed)]) {
    expect(result).toContain("Openings exceed gross wall area");
    expect(result).toContain("Wall height has not been set");
    expect(result).toContain('Opening ""Doors"" exceeds');
    expect(result).not.toContain("Infinity");
  }
  expect(
    projectSchema.parse(changed).markups.find((m) => m.id === "over")?.wall,
  ).toEqual(wall);
});

test("strict scale selection counts the explicit closing edge but excludes space inside the closed wall", () => {
  const closed = { ...mark, wall: { ...wall, closed: true } };
  const region = (id: string, x: number, y: number) => ({
    id,
    page: 0,
    name: id,
    scale,
    bounds: { x, y, width: 1, height: 1 },
  });
  const inside = region("inside", 8, 2);
  const closingEdge = region("closure", 6, 4);
  expect(
    calibrationForMarkup({ ...project, scaleRegions: [inside] }, closed),
  ).toEqual({ kind: "page", scale });
  const regions = { ...project, scaleRegions: [inside, closingEdge] };
  expect(calibrationForMarkup(regions, mark)).toEqual({ kind: "page", scale });
  expect(calibrationForMarkup(regions, closed)).toEqual({
    kind: "unresolved",
    reason: "crossing",
    regionIds: ["closure"],
  });
});

test("wall schema and versioned transfers preserve the dimensions without leaking them into appearance presets", async () => {
  for (const invalid of [
    { ...mark, wall: undefined },
    { ...mark, kind: "perimeter" },
    { ...mark, wall: { ...wall, heightMeters: 0 } },
    {
      ...mark,
      wall: { ...wall, openings: [{ ...wall.openings[0], count: 1.5 }] },
    },
    {
      ...mark,
      wall: { ...wall, openings: [wall.openings[0], wall.openings[0]] },
    },
    {
      ...mark,
      points: [points[0], points[1], points[0]],
      wall: { ...wall, closed: true },
    },
  ])
    expect(markupSchema.safeParse(invalid).success).toBe(false);
  expect(projectSchema.safeParse({ ...project, version: 14 }).success).toBe(
    false,
  );
  expect(projectSchema.parse(project).version).toBe(25);
  const from = {
    transform: [1.5, 0, 0, -1.5, -20, 380],
    width: 600,
    height: 500,
  };
  const to = { transform: [0, 2, 2, 0, -60, -30], width: 500, height: 800 };
  const clipboard = JSON.parse(copyMarkups(project, [mark], from));
  expect(clipboard.version).toBe(17);
  expect(() =>
    pasteMarkups(JSON.stringify({ ...clipboard, version: 6 }), to, 1),
  ).toThrow(/invalid/);
  const pasted = pasteMarkups(JSON.stringify(clipboard), to, 1).markups[0];
  const duplicated = duplicateMarkups(project, [mark], from)[0];
  const tool = saveTool("West walls", project, [mark], from);
  expect(toolProperties(tool)).not.toHaveProperty("wall");
  const library = emptyToolLibrary();
  expect(library.version).toBe(16);
  library.sets[0].baseline = transformScale(scale, from.transform);
  library.sets[0].scaleEnabled = true;
  library.sets[0].tools = [{ ...tool, mode: "drawing" }];
  expect(() =>
    parseToolLibrary(JSON.stringify({ ...library, version: 5 })),
  ).toThrow(/supported/);
  const [set] = parseToolLibrary(JSON.stringify(library)).sets;
  const destination = {
    ...project,
    scales: { 1: { ...scale, metersPerPointY: 0.8 } },
  };
  const scaled = placeTool(
    set.tools[0],
    set,
    destination,
    to,
    1,
    { x: 200, y: 200 },
    { kind: "page" },
  )[0];

  const original = await PDFDocument.create();
  original.addPage([360, 300]).setCropBox(15, 20, 310, 260);
  const newer = await PDFDocument.create();
  const sheet = newer.addPage([500, 400]);
  sheet.setCropBox(30, 35, 450, 340);
  sheet.setRotation(degrees(90));
  sheet.node.set(PDFName.of("UserUnit"), PDFNumber.of(2));
  const saved = { project, pdf: await original.save(), originals: {} };
  const prepared = await prepareSheetRevisions(
    saved,
    [{ name: "revision.pdf", bytes: await newer.save() }],
    [0],
  );
  const result = await applySheetRevisions(prepared, {
    pairs: [{ previous: 0, revised: 1 }],
    copyMarkups: true,
    scales: "revised",
    alignment: "paper",
  });
  const revision = result.snapshot.project.markups.find((m) => m.page === 1)!;
  for (const transferred of [pasted, duplicated, scaled, revision]) {
    expect(transferred.wall).toEqual(wall);
    expect(transferred.points).not.toEqual(points);
    expect(measurement(transferred)?.value).toBeCloseTo(12, 8);
  }
});

test("bound wall stamps keep exact schedules and legacy or unbound stamps remain source-backed", async () => {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([200, 200]);
  const dict = pdf.context.obj({
    Type: "Annot",
    Subtype: "Stamp",
    Rect: [10, 10, 60, 50],
  });
  page.node.addAnnot(pdf.context.register(dict));
  await setAnnotationMetadata(dict, pdf.context, mark);
  const key = PDFName.of("OpenPlan");
  const data = JSON.parse(dict.lookup(key, PDFHexString).decodeText());
  expect(data.version).toBe(18);
  expect(
    (await inspectAnnotations(await pdf.save(), "wall.pdf")).project.markups,
  ).toEqual([mark]);
  dict.set(key, PDFHexString.fromText(JSON.stringify({ ...data, version: 7 })));
  const legacy = await inspectAnnotations(await pdf.save(), "legacy.pdf");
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
