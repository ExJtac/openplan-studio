import { expect, test } from "vitest";
import { PDFDocument, PDFHexString, PDFName } from "pdf-lib";
import { inspectAnnotations, setAnnotationMetadata } from "../annotation-data";
import { applyMarkupEdits, copyMarkups, pasteMarkups } from "../markup-editing";
import {
  calibrationForMarkup,
  emptyProject,
  label,
  markupArc,
  markupCSV,
  markupGeometryPoints,
  markupSchema,
  measurement,
  polylengthBreakdown,
  polylengthLabels,
  projectSchema,
  quantityCSV,
  quantitySummary,
  transformMarkupCoordinates,
  transformScale,
  type Markup,
  type Point,
  type Scale,
} from "../model";
import {
  emptyToolLibrary,
  parseToolLibrary,
  placeTool,
  saveTool,
  toolProperties,
} from "../tool-library";
import {
  arcExtrema,
  arcLength,
  arcSvgCommands,
  fitArcThroughPoint,
  resolveArc,
} from "./arc-segment";
import {
  captionViewportGeometry,
  visibleCustomCaptionAnchors,
} from "./measurement-captions";

const point = (x: number, y: number) => ({ x, y });
const from = point(-1, 0),
  to = point(1, 0);
const semicircle = fitArcThroughPoint(from, point(0, 1), to)!;
const scale: Scale = {
  metersPerPoint: 2,
  metersPerPointY: 1,
  unit: "m",
  label: "Separate axes",
};
const mark: Markup = {
  id: "run",
  page: 0,
  kind: "polyline",
  points: [from, to, point(1, 3)],
  segmentArcs: { 0: semicircle },
  riseDropMeters: 2,
  color: "#ac3125",
  width: 2,
  text: "Pipe run",
  author: "Reviewer",
  status: "Open",
  layer: "General",
  created: "",
  depthMeters: 0,
  calibration: { kind: "page", scale },
  showSegments: true,
};
const project = {
  ...emptyProject("curves.pdf"),
  markups: [mark],
  scales: { 0: scale },
};

test("fits true minor, semicircle and major arcs and brackets independent physical lengths", () => {
  expect(semicircle.halfSweep).toBe(Math.PI / 2);
  expect(semicircle.midpoint.y).toBeCloseTo(1, 14);
  expect(fitArcThroughPoint(from, point(0, 0), to)).toBeNull();
  expect(fitArcThroughPoint(from, to, to)).toBeNull();
  const fit = (a: Point, b: Point, c: Point) =>
    resolveArc(a, c, fitArcThroughPoint(a, b, c)!)!;
  const quarter = fit(
    point(1, 0),
    point(Math.SQRT1_2, Math.SQRT1_2),
    point(0, 1),
  );
  const major = fit(from, point(0, 2), to);
  const skew = resolveArc(point(-1, -3), point(1, 3), {
    midpoint: point(2, 1),
    halfSweep: Math.PI / 2,
  })!;
  const tiny = fit(
    point(2 ** 30 - 1, 2 ** 30),
    point(2 ** 30, 2 ** 30 + 0.00001),
    point(2 ** 30 + 1, 2 ** 30),
  );
  const cases = [
    [quarter, 1, 1, Math.PI / 2],
    [quarter, 2, 1, 2.422112055136919],
    [major, 1, 1, 5 * Math.atan(2)],
    [skew, 1, 1, 8.251856186516417],
    [tiny, 1, 1, 2],
  ] as const;
  for (const [curve, sx, sy, expected] of cases) {
    const length = arcLength(curve, sx, sy)!;
    expect(length.meters - length.error).toBeLessThanOrEqual(expected + 1e-8);
    expect(length.meters + length.error).toBeGreaterThanOrEqual(
      expected - 1e-12,
    );
    expect(length.error).toBeLessThanOrEqual(Math.max(1e-5, expected * 1e-6));
  }
  expect(major.halfSweep).toBeGreaterThan(Math.PI / 2);
  expect(arcExtrema(major).some((p) => p.y > 1.99)).toBe(true);
  expect(arcSvgCommands(major, (p) => p)).toMatch(/^A [^,]+ 0 0 [^A]+A /);
  expect(arcSvgCommands(major, ({ x, y }) => ({ x: -x, y }))).toMatch(
    /^A [^,]+ 0 1 [^A]+A /,
  );

  // The controls and ellipse basis can be finite even when the interior
  // extremum cannot be represented in PDF coordinates.
  const h = Math.PI - Math.asin(0.25);
  expect(
    resolveArc(point(-3.5e307, 0), point(3.5e307, 0), {
      midpoint: point(6e307 * (1 - Math.cos(h)), 1e307 * (1 - Math.cos(h))),
      halfSweep: h,
    }),
  ).toBeNull();
});

test("uses curved length for one stable segment and totals, preserving bounds and rise/drop", () => {
  const exact = 2 * 2.422112055136919;
  const parts = polylengthBreakdown(mark)!;
  const [curve, straight] = parts.segments;
  expect(curve.curveBounds?.below).toBeGreaterThan(0);
  expect(curve.curveBounds?.below).toBe(curve.curveBounds?.above);
  expect(Math.abs(curve.value - exact)).toBeLessThanOrEqual(
    curve.curveBounds!.above,
  );
  expect(straight).toEqual({ value: 3, unit: "m" });
  expect(parts.plan).toBeCloseTo(exact + 3, 4);
  expect(parts.riseDrop).toBe(2);
  expect(parts.total).toBe(parts.plan + 2);
  expect(label(mark)).toBe("≈9.84 m");
  expect(polylengthLabels(mark).segments).toEqual(["≈4.84 m", "3 m"]);
  const sum = quantitySummary({
    ...project,
    markups: [mark, { ...mark, id: "other" }],
  }).totals[0];
  expect(sum.curveBounds).toEqual({
    below: 2 * curve.curveBounds!.below,
    above: 2 * curve.curveBounds!.above,
  });
  expect(sum.value).toBe(parts.total * 2);
  for (const csv of [markupCSV(project), quantityCSV(project)]) {
    expect(csv).toContain(
      '"Curve bound below estimate before rounding (in Unit)","Curve bound above estimate before rounding (in Unit)"',
    );
    expect(csv).toContain(
      `"Approximate (curved Polylength)","${curve.curveBounds!.below}","${curve.curveBounds!.above}"`,
    );
  }
  const noScale = {
    ...mark,
    calibration: {
      kind: "unresolved" as const,
      reason: "crossing" as const,
      regionIds: [],
    },
  };
  expect(measurement(noScale, scale)).toBeNull();
  expect(polylengthLabels(noScale).riseDrop).toBe("2 m");
  const outOfRange: Markup = {
    ...mark,
    calibration: {
      kind: "page",
      scale: { ...scale, metersPerPoint: Number.MAX_VALUE },
    },
  };
  expect(measurement(outOfRange)).toBeNull();
  expect(polylengthLabels(outOfRange).plan).toBe("Arc length unavailable");
});

test("strict scale considers the actual closed-interval curve, including tangency and containment", () => {
  const run = { ...mark, points: [from, to] };
  const region = (
    id: string,
    x: number,
    y: number,
    width: number,
    height: number,
  ) => ({
    id,
    page: 0,
    name: id,
    bounds: { x, y, width, height },
    scale,
  });
  const tangent = region("touches bow", -0.05, 1, 0.1, 0.1);
  expect(
    calibrationForMarkup({ ...project, scaleRegions: [tangent] }, run),
  ).toEqual({
    kind: "unresolved",
    reason: "crossing",
    regionIds: [tangent.id],
  });
  const empty = region("inside arc but off path", -0.1, 0.15, 0.2, 0.2);
  expect(
    calibrationForMarkup({ ...project, scaleRegions: [empty] }, run),
  ).toEqual(run.calibration);
  const missesBow = region("endpoints only", -1.1, -0.1, 2.2, 0.9);
  expect(
    calibrationForMarkup({ ...project, scaleRegions: [missesBow] }, run),
  ).toMatchObject({ kind: "unresolved" });
  const covered = region("contains full arc", -1.1, -0.1, 2.2, 1.2);
  expect(
    calibrationForMarkup({ ...project, scaleRegions: [empty, covered] }, run),
  ).toMatchObject({ kind: "region", id: covered.id });
  expect(
    calibrationForMarkup(
      { ...project, scaleRegions: [missesBow], regionSelection: { 0: "pdf" } },
      run,
    ),
  ).toMatchObject({ kind: "region", id: missesBow.id });
  expect(Math.max(...markupGeometryPoints(run).map((p) => p.y))).toBeCloseTo(1);
});

test("validation, capsule bounds, captions, and paper transfers preserve the arc owner", async () => {
  expect(projectSchema.parse(project).markups).toEqual([mark]);
  for (const version of [16, 17])
    expect(projectSchema.safeParse({ ...project, version }).success).toBe(
      false,
    );
  expect(
    markupSchema.safeParse({ ...mark, segmentArcs: { 2: semicircle } }).success,
  ).toBe(false);
  expect(
    markupSchema.safeParse({ ...mark, kind: "path", riseDropMeters: undefined })
      .success,
  ).toBe(false);
  expect(() =>
    applyMarkupEdits(
      project,
      new Map([
        [
          mark.id,
          {
            segmentArcs: { 0: { ...semicircle, midpoint: point(0, 0) } },
          },
        ],
      ]),
    ),
  ).toThrow(/midpoint off their line/);
  const legacyLink = {
    ...project,
    markups: [{ ...mark, calibration: undefined, segmentArcs: undefined }],
  };
  const edited = applyMarkupEdits(
    legacyLink,
    new Map([[mark.id, { segmentArcs: mark.segmentArcs }]]),
  ).markups[0];
  expect(edited.calibration).toEqual(mark.calibration);
  const decorated = {
    ...mark,
    captionPlacements: {
      segments: {
        0: {
          offset: point(0.5, 0.5),
          rotation: 0,
          alignment: "start" as const,
        },
      },
    },
  };
  expect(visibleCustomCaptionAnchors(decorated)[0]).toMatchObject({
    x: 0.5,
    y: expect.closeTo(1.5, 12),
  });
  const matrix = [0, 3, 2, 0, 40, -20];
  const transformed = transformMarkupCoordinates(decorated, matrix);
  expect(transformed.segmentArcs?.[0].halfSweep).toBe(semicircle.halfSweep);
  expect(transformed.segmentArcs?.[0].midpoint).toEqual(point(42, -20));
  expect(visibleCustomCaptionAnchors(transformed)).toEqual([point(43, -18.5)]);
  expect(measurement(transformed)?.value).toBeCloseTo(
    measurement(mark)!.value,
    10,
  );
  expect(
    captionViewportGeometry(decorated, 0, {
      convertToViewportPoint: (x: number, y: number) => [x, y],
    } as never).anchor,
  ).toEqual(visibleCustomCaptionAnchors(decorated)[0]);

  const fromFrame = {
    transform: [1.5, 0, 0, -1.5, 20, 380],
    width: 600,
    height: 500,
  };
  const toFrame = { transform: [0, 2, 2, 0, 64, 30], width: 500, height: 800 };
  const clipboard = JSON.parse(copyMarkups(project, [mark], fromFrame));
  expect(clipboard.version).toBe(15);
  expect(() =>
    pasteMarkups(JSON.stringify({ ...clipboard, version: 9 }), toFrame, 1),
  ).toThrow(/invalid/);
  const [copy] = pasteMarkups(JSON.stringify(clipboard), toFrame, 1).markups;
  const arc = markupArc(copy, 0)!;
  expect(arc.midpoint.x - arc.from.x).toBeCloseTo(-0.75, 12);
  expect(arc.midpoint.y - arc.from.y).toBeCloseTo(0.75, 12);
  expect(measurement(copy)?.value).toBeCloseTo(measurement(mark)!.value, 10);
  const library = emptyToolLibrary();
  const [set] = library.sets;
  const tool = saveTool("Curved run", project, [mark], fromFrame);
  expect(toolProperties(tool)).not.toHaveProperty("segmentArcs");
  set.tools.push({ ...tool, mode: "drawing" });
  set.baseline = transformScale(scale, fromFrame.transform);
  set.scaleEnabled = true;
  expect(library.version).toBe(14);
  expect(() =>
    parseToolLibrary(JSON.stringify({ ...library, version: 8 })),
  ).toThrow(/supported/);
  const [placed] = placeTool(
    set.tools[0],
    set,
    { ...project, scales: { 1: scale } },
    toFrame,
    1,
    point(25, 20),
    { kind: "auto" },
  );
  expect(measurement(placed)?.value).toBeCloseTo(measurement(mark)!.value, 10);

  const pdf = await PDFDocument.create();
  const page = pdf.addPage([200, 200]);
  const dict = pdf.context.obj({
    Type: "Annot",
    Subtype: "Stamp",
    Rect: [0, 0, 40, 40],
  });
  page.node.addAnnot(pdf.context.register(dict));
  await setAnnotationMetadata(dict, pdf.context, mark);
  const key = PDFName.of("OpenPlan");
  const metadata = JSON.parse(dict.lookup(key, PDFHexString).decodeText());
  expect(metadata.version).toBe(16);
  expect(
    (await inspectAnnotations(await pdf.save(), "curves.pdf")).project.markups,
  ).toEqual([mark]);
  dict.set(
    key,
    PDFHexString.fromText(JSON.stringify({ ...metadata, version: 10 })),
  );
  const old = await inspectAnnotations(await pdf.save(), "old.pdf");
  expect(old.project.markups).toHaveLength(0);
  expect(old.coverage.preserved).toBe(1);
});
