import { expect, test } from "vitest";
import { PDFDocument, PDFHexString, PDFName } from "pdf-lib";
import { inspectAnnotations, setAnnotationMetadata } from "../annotation-data";
import { copyMarkups, duplicateMarkups, pasteMarkups } from "../markup-editing";
import {
  emptyProject,
  markupArc,
  markupCSV,
  markupGeometryPoints,
  markupSchema,
  measurement,
  projectSchema,
  quantitySummary,
  transformMarkupCoordinates,
  type Markup,
  type Point,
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
import {
  arcSvgCommands,
  arcTouchesBox,
  fitArcThroughPoint,
} from "./arc-segment";
import { projectSnapTargets } from "./markup-snapping";
import { visibleCaptionTargets } from "./measurement-captions";

const point = (x: number, y: number): Point => ({ x, y });
const start = point(-1, 0),
  through = point(0.6, 0.8),
  end = point(1, 0);
const curve = fitArcThroughPoint(start, through, end)!;
const arc: Markup = {
  id: "arc",
  kind: "arc",
  page: 0,
  points: [start, end],
  segmentArcs: { 0: curve },
  color: "#ba2525",
  width: 2,
  opacity: 0.65,
  text: "Clearance sweep",
  author: "Reviewer",
  status: "Open",
  layer: "General",
  created: "",
  depthMeters: 0,
};
const scale: Scale = {
  metersPerPoint: 1,
  metersPerPointY: 0.5,
  unit: "m",
  label: "Inspection scale",
};
const project = {
  ...emptyProject("arc.pdf"),
  markups: [arc],
  scales: { 0: scale },
};
const curvedLength: Markup = {
  ...arc,
  kind: "polyline",
  calibration: { kind: "page", scale },
};

test("a dedicated Arc owns two endpoints and one analytic segment, independent of takeoff", () => {
  const parsed = markupSchema.parse(arc);
  expect(parsed.points).toEqual([start, end]);
  expect(parsed.segmentArcs?.[0].midpoint).not.toEqual(through);
  expect(curve.midpoint.x).toBeCloseTo(0, 13);
  expect(curve.midpoint.y).toBeCloseTo(1, 13);
  expect(curve.halfSweep).toBeCloseTo(Math.PI / 2, 13);
  const resolved = markupArc(parsed, 0)!;
  expect(
    arcTouchesBox(resolved, {
      x: 0.5999,
      y: 0.7999,
      width: 0.0002,
      height: 0.0002,
    }),
  ).toBe(true);
  expect(
    arcTouchesBox(resolved, { x: -0.01, y: -0.01, width: 0.02, height: 0.02 }),
  ).toBe(false);
  expect(Math.max(...markupGeometryPoints(arc).map(({ y }) => y))).toBeCloseTo(
    1,
    13,
  );
  expect(arcSvgCommands(resolved, (p) => p)).toMatch(/^A .* A /);
  expect(
    visibleCaptionTargets({ ...arc, showSegments: true, showCaption: true }),
  ).toEqual([]);
  expect(measurement(parsed, scale)).toBeNull();
  expect(quantitySummary(project)).toEqual({ totals: [], excluded: [] });
  expect(markupCSV(project)).toContain('"arc","Clearance sweep","",""');

  for (const candidate of [
    { ...arc, points: [start, through, end] },
    { ...arc, points: [start, start] },
    { ...arc, segmentArcs: undefined },
    { ...arc, segmentArcs: { 0: curve, 1: curve } },
    { ...arc, segmentArcs: { 0: { ...curve, midpoint: point(0, 0) } } },
    { ...arc, riseDropMeters: 1 },
  ])
    expect(markupSchema.safeParse(candidate).success).toBe(false);
  const targets = projectSnapTargets(
    [parsed],
    ({ x, y }) => point(x + 10, y + 10),
    20,
    20,
  );
  expect(targets.map(({ kind, point }) => ({ kind, point }))).toEqual([
    { kind: "endpoint", point: start },
    { kind: "endpoint", point: end },
    { kind: "midpoint", point: curve.midpoint },
  ]);
});

test("Arc transfers preserve the curve without calibration and old containers still read curved Polylength", async () => {
  const matrix = [0, -2, 3, 0, 50, 26];
  const transformed = transformMarkupCoordinates(arc, matrix);
  expect(transformed.points).toEqual([point(50, 28), point(50, 24)]);
  expect(transformed.segmentArcs?.[0].midpoint.x).toBeCloseTo(53, 13);
  expect(transformed.segmentArcs?.[0].midpoint.y).toBeCloseTo(26, 13);
  expect(transformed.segmentArcs?.[0].halfSweep).toBe(curve.halfSweep);
  expect(transformed.calibration).toBeUndefined();
  expect(projectSchema.parse(project).version).toBe(25);
  expect(projectSchema.safeParse({ ...project, version: 18 }).success).toBe(
    false,
  );
  expect(
    projectSchema.parse({ ...project, version: 18, markups: [curvedLength] })
      .markups,
  ).toEqual([curvedLength]);

  const from = {
    transform: [1.5, 0, 0, -1.5, 20, 380],
    width: 600,
    height: 500,
  };
  const to = { transform: [0, 2, 2, 0, 64, 30], width: 500, height: 800 };
  const clipboard = JSON.parse(copyMarkups(project, [arc], from));
  expect(clipboard.version).toBe(17);
  const earlierClipboard = { ...clipboard, version: 10 };
  expect(() => pasteMarkups(JSON.stringify(earlierClipboard), to, 1)).toThrow(
    /invalid/,
  );
  expect(
    pasteMarkups(
      JSON.stringify({
        ...JSON.parse(copyMarkups(project, [curvedLength], from)),
        version: 10,
      }),
      to,
      1,
    ).markups[0].kind,
  ).toBe("polyline");
  const pasted = pasteMarkups(JSON.stringify(clipboard), to, 1).markups[0];
  const d = markupArc(pasted, 0)!;
  expect(d.midpoint.x - d.from.x).toBeCloseTo(-0.75, 12);
  expect(d.midpoint.y - d.from.y).toBeCloseTo(0.75, 12);
  expect(pasted.calibration).toBeUndefined();
  const [duplicate] = duplicateMarkups(project, [arc], from);
  expect(duplicate.segmentArcs?.[0].halfSweep).toBe(curve.halfSweep);
  expect(duplicate.segmentArcs?.[0].midpoint.x).not.toBe(curve.midpoint.x);

  const library = emptyToolLibrary();
  const [set] = library.sets;
  const saved = saveTool("Arc preset", project, [arc], from);
  expect(toolProperties(saved)).not.toHaveProperty("segmentArcs");
  set.tools.push({ ...saved, mode: "drawing" });
  expect(library.version).toBe(16);
  expect(() =>
    parseToolLibrary(JSON.stringify({ ...library, version: 9 })),
  ).toThrow(/supported/);
  expect(
    parseToolLibrary(JSON.stringify(library)).sets[0].tools[0].markups[0],
  ).toMatchObject({
    kind: "arc",
    segmentArcs: saved.markups[0].segmentArcs,
  });
  expect(
    parseToolLibrary(
      JSON.stringify({
        ...library,
        version: 9,
        sets: [
          {
            ...set,
            tools: [saveTool("Length", project, [curvedLength], from)],
          },
        ],
      }),
    ).sets[0].tools[0].markups[0].kind,
  ).toBe("polyline");
  set.baseline = scale;
  set.scaleEnabled = true;
  const [placed] = placeTool(
    set.tools[0],
    set,
    { ...project, scales: { 1: scale } },
    to,
    1,
    point(25, 20),
    { kind: "auto" },
  );
  expect(placed.calibration).toBeUndefined();
  expect(placed.segmentArcs?.[0].halfSweep).toBe(curve.halfSweep);
  expect(markupArc(placed, 0)).not.toBeNull();

  const previousSheet = await PDFDocument.create();
  previousSheet.addPage([400, 300]);
  const revisedSheet = await PDFDocument.create();
  revisedSheet.addPage([300, 300]);
  const nearEdge = transformMarkupCoordinates(arc, [0, 20, 20, 0, 299, 120]);
  const former = { ...project, markups: [nearEdge] };
  const revision = await prepareSheetRevisions(
    { project: former, pdf: await previousSheet.save(), originals: {} },
    [{ name: "narrower.pdf", bytes: await revisedSheet.save() }],
    [0],
  );
  const replaced = await applySheetRevisions(revision, {
    pairs: [{ previous: 0, revised: 1 }],
    copyMarkups: true,
    scales: "revised",
    alignment: "paper",
  });
  const [original, carried] = replaced.snapshot.project.markups;
  expect(original).toEqual(nearEdge);
  expect(carried).toMatchObject({
    page: 1,
    points: [point(299, 100), point(299, 140)],
    segmentArcs: nearEdge.segmentArcs,
  });
  expect(carried.calibration).toBeUndefined();
  // The endpoints are inside the new sheet. Only the curve bulges past it.
  expect(replaced.outside).toEqual([1]);
});

test("bound Arc is calibration-neutral while a version-11 curved Polylength still opens", async () => {
  const pdf = await PDFDocument.create();
  const first = pdf.addPage([200, 200]);
  const second = pdf.addPage([200, 200]);
  const add = async (page: typeof first, markup: Markup, subtype: string) => {
    const dict = pdf.context.obj({
      Type: "Annot",
      Subtype: subtype,
      Rect: [0, 0, 40, 40],
    });
    page.node.addAnnot(pdf.context.register(dict));
    await setAnnotationMetadata(dict, pdf.context, markup, scale);
    return dict;
  };
  const current = await add(first, arc, "Stamp");
  const length: Markup = {
    ...curvedLength,
    id: "length",
    kind: "length",
    segmentArcs: undefined,
  };
  await add(first, length, "Line");
  const later = await add(
    second,
    { ...arc, id: "arc-second-page", page: 1 },
    "Stamp",
  );
  const key = PDFName.of("OpenPlan");
  const read = (dict: typeof current) =>
    JSON.parse(dict.lookup(key, PDFHexString).decodeText());
  const metadata = read(current);
  expect(metadata).toMatchObject({
    version: 18,
    markup: { kind: "arc", calibration: { kind: "imported", scale: null } },
  });
  const imported = await inspectAnnotations(await pdf.save(), "arcs.pdf");
  expect(imported.coverage.editable).toBe(3);
  expect(imported.coverage.reasons).not.toEqual(
    expect.arrayContaining([
      expect.stringMatching(/shared page scale was not inferred/),
    ]),
  );
  expect(imported.project.scales).toEqual({ 0: scale });
  expect(
    imported.project.markups.find((m) => m.id === length.id)?.calibration,
  ).toEqual(length.calibration);

  for (const version of [1, 4, 8, 10, 11]) {
    current.set(
      key,
      PDFHexString.fromText(JSON.stringify({ ...metadata, version })),
    );
    const historical = await inspectAnnotations(await pdf.save(), "arcs.pdf");
    expect(historical.coverage.preserved).toBe(1);
    expect(historical.project.markups.some((m) => m.id === "arc")).toBe(false);
  }
  await setAnnotationMetadata(later, pdf.context, {
    ...curvedLength,
    id: "old-curved",
    page: 1,
  });
  later.set(
    key,
    PDFHexString.fromText(JSON.stringify({ ...read(later), version: 11 })),
  );
  const old = await inspectAnnotations(await pdf.save(), "arcs.pdf");
  expect(
    old.project.markups.find((m) => m.id === "old-curved")?.segmentArcs,
  ).toEqual(curvedLength.segmentArcs);
});
