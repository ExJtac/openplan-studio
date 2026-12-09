import { expect, test } from "vitest";
import {
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  degrees,
} from "pdf-lib";
import { inspectAnnotations, setAnnotationMetadata } from "../annotation-data";
import { copyMarkups, duplicateMarkups, pasteMarkups } from "../markup-editing";
import {
  emptyProject,
  label,
  markupCSV,
  markupSchema,
  measurement,
  polylengthBreakdown,
  polylengthLabels,
  projectSchema,
  quantitySummary,
  quantityCSV,
  transformScale,
  type Markup,
  type Scale,
} from "../model";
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

const foot = 0.3048;
const rise = foot * 6;
const scale: Scale = {
  metersPerPoint: foot / 9,
  metersPerPointY: (foot * 2) / 9,
  unit: "ft",
  label: "Separate axes",
};
const mark: Markup = {
  id: "riser",
  page: 0,
  kind: "polyline",
  points: [
    { x: 40, y: 40 },
    { x: 67, y: 40 },
    { x: 67, y: 58 },
  ],
  color: "#d94841",
  width: 2,
  text: "Conduit through riser",
  author: "Reviewer",
  status: "Open",
  layer: "General",
  created: "",
  depthMeters: 5,
  riseDropMeters: rise,
  calibration: { kind: "page", scale },
};

test("rise/drop adds total vertical travel to calibrated polylength and feeds both report types", () => {
  const breakdown = polylengthBreakdown(mark)!;
  expect(breakdown.plan).toBeCloseTo(7);
  expect(breakdown.riseDrop).toBeCloseTo(6);
  expect(breakdown.total).toBeCloseTo(13);
  const { riseDropMeters: _rise, ...planOnly } = mark;
  expect(measurement(planOnly)?.value).toBeCloseTo(7);
  expect(
    measurement({ ...mark, kind: "length", points: mark.points.slice(0, 2) })
      ?.value,
  ).toBeCloseTo(3);
  expect(label(mark)).toBe("13 ft");
  expect(polylengthLabels(mark)).toEqual({
    plan: "7 ft",
    riseDrop: "6 ft",
    total: "13 ft",
    segments: ["3 ft", "4 ft"],
    curveBound: undefined,
  });
  const unresolved: Markup = {
    ...mark,
    id: "unresolved",
    calibration: { kind: "unresolved", reason: "crossing", regionIds: [] },
  };
  expect(measurement(unresolved, scale)).toBeNull();
  expect(polylengthLabels(unresolved, scale)).toEqual({
    plan: "Choose measurement scale",
    riseDrop: "1.8288 m",
    total: "Choose measurement scale",
    segments: ["Choose measurement scale", "Choose measurement scale"],
    curveBound: undefined,
  });
  const project = {
    ...emptyProject("conduit.pdf"),
    markups: [mark, unresolved],
  };
  const { totals, excluded } = quantitySummary(project);
  expect(totals.map((row) => row.kind)).toEqual(["polyline"]);
  expect(totals[0].value).toBeCloseTo(13);
  expect(excluded).toMatchObject([
    { id: "unresolved", issue: { kind: "calibration" } },
  ]);
  expect(
    Number(
      markupCSV(project).match(/"Conduit through riser","([^"]+)","ft"/)?.[1],
    ),
  ).toBeCloseTo(13);
  expect(
    Number(
      quantityCSV(project).match(/"polyline","General","([^"]+)","ft"/)?.[1],
    ),
  ).toBeCloseTo(13);
});

test("current project, clipboard and library formats preserve rise/drop and reject legacy fields including zero", () => {
  for (const value of [-1, NaN, Infinity, "6"])
    expect(
      markupSchema.safeParse({ ...mark, riseDropMeters: value }).success,
    ).toBe(false);
  expect(
    markupSchema.safeParse({ ...mark, kind: "area", riseDropMeters: 0 })
      .success,
  ).toBe(false);
  const project = { ...emptyProject("conduit.pdf"), markups: [mark] };
  expect(projectSchema.parse(project).markups).toEqual([mark]);
  const { riseDropMeters: _rise, ...planOnly } = mark;
  expect(
    projectSchema.parse({ ...project, version: 12, markups: [planOnly] })
      .markups,
  ).toEqual([planOnly]);
  expect(
    projectSchema.safeParse({
      ...project,
      version: 12,
      markups: [{ ...mark, riseDropMeters: 0 }],
    }).success,
  ).toBe(false);
  const from = {
    transform: [1.5, 0, 0, -1.5, -20, 380],
    width: 600,
    height: 500,
  };
  const to = { transform: [0, 2, 2, 0, -60, -30], width: 500, height: 800 };
  const data = JSON.parse(copyMarkups(project, [mark], from));
  expect(data.version).toBe(17);
  const clipboard = pasteMarkups(JSON.stringify(data), to, 1).markups;
  expect(() =>
    pasteMarkups(
      JSON.stringify({
        ...data,
        version: 4,
        markups: [{ ...data.markups[0], riseDropMeters: 0 }],
      }),
      to,
      1,
    ),
  ).toThrow(/unsupported/);
  const tool = saveTool("Riser conduit", project, [mark], from);
  expect(tool.mode).toBe("properties");
  expect(toolProperties(tool)).not.toHaveProperty("riseDropMeters");
  expect(tool.markups[0].riseDropMeters).toBe(rise);
  const library = emptyToolLibrary();
  expect(library.version).toBe(16);
  library.sets[0] = {
    ...library.sets[0],
    baseline: transformScale(scale, from.transform),
    scaleEnabled: true,
    tools: [{ ...tool, mode: "drawing" }],
  };
  const v3 = structuredClone(library);
  v3.sets[0].tools[0].markups[0].riseDropMeters = 0;
  expect(() => parseToolLibrary(JSON.stringify({ ...v3, version: 3 }))).toThrow(
    /supported/,
  );
  const [set] = parseToolLibrary(JSON.stringify(library)).sets;
  const destination = {
    ...project,
    scales: { 1: { ...scale, metersPerPoint: 0.083, metersPerPointY: 0.013 } },
  };
  const placed = placeTool(
    set.tools[0],
    set,
    destination,
    to,
    1,
    { x: 200, y: 200 },
    { kind: "page" },
  );
  for (const copied of [
    ...clipboard,
    ...placed,
    ...duplicateMarkups(project, [mark], from),
  ]) {
    expect(copied.id).not.toBe(mark.id);
    expect(copied.riseDropMeters).toBe(rise);
    expect(measurement(copied)?.value).toBeCloseTo(13, 8);
  }
});

test("paper-aligned sheet revision preserves the physical scalar and recalibrated paper geometry", async () => {
  const original = await PDFDocument.create();
  original.addPage([360, 300]).setCropBox(15, 20, 310, 260);
  const newer = await PDFDocument.create();
  const page = newer.addPage([500, 400]);
  page.setCropBox(30, 35, 450, 340);
  page.setRotation(degrees(90));
  page.node.set(PDFName.of("UserUnit"), PDFNumber.of(2));
  const project = { ...emptyProject("conduit.pdf"), markups: [mark] };
  const base = { project, pdf: await original.save(), originals: {} };
  const prepared = await prepareSheetRevisions(
    base,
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
  expect(copy.points).not.toEqual(mark.points);
  expect(copy.riseDropMeters).toBe(rise);
  expect(measurement(copy)?.value).toBeCloseTo(13);
  expect(result.snapshot.originals).toMatchObject({
    [result.snapshot.project.sourceDocuments![0].id]: base.pdf,
  });
});

test("bound PDF metadata migrates old plan-only polylines but keeps rejected or stale rise data source-backed", async () => {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([200, 200]);
  const dict = pdf.context.obj({
    Type: "Annot",
    Subtype: "PolyLine",
    Rect: [40, 40, 67, 58],
    Vertices: mark.points.flatMap(({ x, y }) => [x, y]),
  });
  page.node.addAnnot(pdf.context.register(dict));
  await setAnnotationMetadata(dict, pdf.context, mark);
  const key = PDFName.of("OpenPlan");
  const original = dict.lookup(key, PDFHexString);
  const data = JSON.parse(original.decodeText());
  expect(data.version).toBe(18);
  expect(
    (await inspectAnnotations(await pdf.save(), "riser.pdf")).project.markups,
  ).toEqual([mark]);
  dict.set(
    key,
    PDFHexString.fromText(
      JSON.stringify({
        ...data,
        version: 5,
        markup: { ...mark, riseDropMeters: 0 },
      }),
    ),
  );
  const rejected = await inspectAnnotations(await pdf.save(), "invalid-v5.pdf");
  expect(rejected.project.markups).toHaveLength(0);
  expect(rejected.coverage.preserved).toBe(1);
  const { riseDropMeters: _rise, ...planOnly } = mark;
  dict.set(
    key,
    PDFHexString.fromText(
      JSON.stringify({ ...data, version: 5, markup: planOnly }),
    ),
  );
  expect(
    (await inspectAnnotations(await pdf.save(), "v5.pdf")).project.markups,
  ).toEqual([planOnly]);
  dict.set(key, original);
  dict.set(PDFName.of("CA"), PDFNumber.of(0.5));
  const stale = await inspectAnnotations(
    await pdf.save(),
    "externally-edited.pdf",
  );
  expect(stale.project.markups).toHaveLength(0);
  expect(stale.coverage.reasons.join(" ")).toContain("externally modified");
});
