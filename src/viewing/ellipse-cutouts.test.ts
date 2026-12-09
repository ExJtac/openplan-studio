import { expect, test } from "vitest";
import { PDFDocument, PDFHexString, PDFName } from "pdf-lib";
import { inspectAnnotations, setAnnotationMetadata } from "../annotation-data";
import {
  ellipseFromCorners,
  ellipseLargestSemiaxis,
  type EllipseCutout,
} from "../ellipse-geometry";
import { applyMarkupEdits, copyMarkups, pasteMarkups } from "../markup-editing";
import {
  areaBreakdown,
  calibrationForMarkup,
  cutoutMaterial,
  emptyProject,
  formatCurveBound,
  label,
  mapMarkupPoints,
  markupCSV,
  markupSchema,
  measurement,
  projectSchema,
  quantityCSV,
  quantitySummary,
  transformMarkupCoordinates,
  type Markup,
  type Scale,
} from "../model";
import {
  emptyToolLibrary,
  parseToolLibrary,
  placeTool,
  saveTool,
  toolProperties,
} from "../tool-library";

const corners = (x: number, y: number, width: number, height: number) => [
  { x, y },
  { x: x + width, y },
  { x: x + width, y: y + height },
  { x, y: y + height },
];
const circle = (x: number, y: number, radius = 1) =>
  ellipseFromCorners(
    { x: x - radius, y: y - radius },
    { x: x + radius, y: y + radius },
  );
const scale: Scale = {
  metersPerPoint: 0.2,
  metersPerPointY: 0.5,
  unit: "m",
  label: "Separate axes",
};
const mark: Markup = {
  id: "ellipse-floor",
  kind: "area",
  page: 0,
  points: corners(-2, -2, 4, 4),
  cutouts: [circle(0, 0)],
  color: "#ba2525",
  width: 2,
  text: "Ellipse floor",
  author: "Reviewer",
  status: "Open",
  layer: "General",
  created: "",
  depthMeters: 3,
  calibration: { kind: "page", scale },
};
const project = {
  ...emptyProject("curves.pdf"),
  scales: { 0: scale },
  markups: [mark],
};
const inscribed = 128 * Math.sin(Math.PI / 128);
const circleDeficit = Math.PI - inscribed;

test("inscribed ellipses disclose a one-sided bound for exact, clipped and overlapping analytic circles", () => {
  expect(markupSchema.parse(mark).cutouts).toEqual(mark.cutouts);
  const fixtures = [
    {
      markup: mark,
      trueNet: 16 - Math.PI,
      estimatedNet: 16 - inscribed,
      maxGap: circleDeficit,
    },
    {
      markup: { ...mark, points: corners(0, -2, 2, 4) },
      trueNet: 8 - Math.PI / 2,
      estimatedNet: 8 - inscribed / 2,
      maxGap: circleDeficit,
    },
    {
      markup: { ...mark, cutouts: [circle(0, 0), circle(1, 0)] },
      trueNet: 16 - (2 * Math.PI - (2 * Math.acos(0.5) - Math.sqrt(3) / 2)),
      maxGap: 2 * circleDeficit,
    },
    {
      markup: { ...mark, cutouts: [circle(0, 0), corners(-3, -3, 3, 6)] },
      trueNet: 8 - Math.PI / 2,
      estimatedNet: 8 - inscribed / 2,
      maxGap: circleDeficit,
    },
  ];
  for (const { markup, trueNet, estimatedNet, maxGap } of fixtures) {
    const area = areaBreakdown(markup)!;
    expect(area.net).toBeGreaterThan(trueNet * 0.1);
    if (estimatedNet !== undefined)
      expect(area.net).toBeCloseTo(estimatedNet * 0.1, 12);
    expect(area.areaCurveBounds?.below).toBeCloseTo(maxGap * 0.1, 12);
    expect(area.net - area.areaCurveBounds!.below).toBeLessThanOrEqual(
      trueNet * 0.1 + 1e-13,
    );
  }
  const volume = { ...mark, id: "ellipse-volume", kind: "volume" as const };
  expect(measurement(volume)).toMatchObject({
    unit: "m³",
    value: expect.closeTo((16 - inscribed) * 0.3, 12),
    curveBounds: { below: expect.closeTo(circleDeficit * 0.3, 12), above: 0 },
  });
  const exactSegment = {
    ...mark,
    kind: "length" as const,
    points: mark.points.slice(0, 2),
  };
  expect(label(exactSegment)).toBe("0.8 m");
  expect(measurement(exactSegment)?.curveBounds).toBeUndefined();
  const fullyCovered = { ...mark, cutouts: [circle(0, 0, 4)] };
  expect(cutoutMaterial(fullyCovered)).toMatchObject({
    ok: true,
    remaining: [],
  });
  expect(measurement(fullyCovered)).toMatchObject({
    value: 0,
    curveBounds: { below: 0, above: 0 },
  });
  expect(measurement({ ...fullyCovered, calibration: undefined })).toBeNull();
  const angle = Math.PI / 256;
  const rotatedSquare = corners(-0.5, -0.5, 1, 1).map(({ x, y }) => ({
    x: x * Math.cos(angle) - y * Math.sin(angle),
    y: x * Math.sin(angle) + y * Math.cos(angle),
  }));
  const nearCover = {
    ...mark,
    points: rotatedSquare,
    cutouts: [circle(0, 0, Math.SQRT1_2)],
  };
  const near = measurement(nearCover)!;
  expect(near.value).toBeGreaterThan(0);
  expect(near.curveBounds?.below).toBeCloseTo(near.value, 12);
});

test("curve quantities are numeric in both CSVs and aggregate their before-rounding bounds", () => {
  const other = { ...mark, id: "other", cutouts: [circle(0, 0, 0.5)] };
  const data = { ...project, markups: [mark, other] };
  const [total] = quantitySummary(data).totals;
  expect(total.curveBounds?.below).toBeCloseTo(circleDeficit * 0.125, 12);
  expect(total.value).toBeCloseTo((32 - 1.25 * inscribed) * 0.1, 12);
  expect(label(mark)).toBe("≈1.29 m²");
  const rows = (text: string) =>
    text
      .trim()
      .split(/\r?\n/)
      .map((row) => row.split(",").map((cell) => cell.slice(1, -1)));
  for (const [csv, value, bound, column] of [
    [
      markupCSV(data),
      measurement(mark)!.value,
      measurement(mark)!.curveBounds?.below,
      3,
    ],
    [quantityCSV(data), total.value, total.curveBounds?.below, 2],
  ] as const) {
    const [headers, first] = rows(csv);
    expect(headers.slice(-2)).toEqual([
      "Curve bound below estimate before rounding (in Unit)",
      "Curve bound above estimate before rounding (in Unit)",
    ]);
    expect(Number(first[column])).toBe(value);
    expect(first.at(-3)).toBe("Approximate (ellipse cutout)");
    expect(Number(first.at(-2))).toBe(bound);
    expect(first.at(-1)).toBe("0");
  }
  const tiny = 0.0000123456;
  const display = formatCurveBound(tiny, "m²");
  expect(Number(display.split(" ")[0])).toBeGreaterThanOrEqual(tiny);
  expect(display).toBe("1.24E-5 m²");
});

test("strict calibration uses local remaining material, including conservatively at curve tangencies", () => {
  const region = (radius: number, id: string) => ({
    id,
    page: 0,
    name: id,
    bounds: {
      x: radius * Math.cos(Math.PI / 256),
      y: radius * Math.sin(Math.PI / 256),
      width: 1e-6,
      height: 1e-6,
    },
    scale,
  });
  expect(
    calibrationForMarkup(
      { ...project, scaleRegions: [region(0.99, "in-void")] },
      mark,
    ),
  ).toEqual(mark.calibration);
  const cap = region((1 + Math.cos(Math.PI / 256)) / 2, "cap");
  expect(
    calibrationForMarkup({ ...project, scaleRegions: [cap] }, mark),
  ).toEqual({
    kind: "unresolved",
    reason: "crossing",
    regionIds: ["cap"],
  });
  const offset = 2 ** 40;
  const move = ({ x, y }: { x: number; y: number }) => ({
    x: x + offset,
    y: y + offset,
  });
  const translated = { ...mark, ...mapMarkupPoints(mark, move) };
  const a = cutoutMaterial(mark);
  const b = cutoutMaterial(translated);
  if (!a?.ok || !b?.ok) throw new Error("Expected valid ellipse geometry.");
  expect(b.origin).toEqual(move(a.origin!));
  expect(b.remaining).toEqual(a.remaining);
  expect(measurement(translated)).toEqual(measurement(mark));
  const inside = {
    ...cap,
    bounds: { x: 0.4, y: 0.4, width: 0.125, height: 0.125 },
  };
  expect(
    calibrationForMarkup(
      {
        ...project,
        scaleRegions: [
          { ...inside, bounds: { ...inside.bounds, ...move(inside.bounds) } },
        ],
      },
      translated,
    ),
  ).toEqual(mark.calibration);
});

test("affine transfers preserve the analytic basis and reject invalid or older-version claims", async () => {
  const ellipse: EllipseCutout = {
    kind: "ellipse",
    center: { x: 0, y: 0 },
    axisA: { x: 1, y: 0 },
    axisB: { x: 1, y: 1 },
  };
  expect(ellipseLargestSemiaxis(ellipse)).toBeCloseTo(
    (1 + Math.sqrt(5)) / 2,
    12,
  );
  const source = { ...mark, cutouts: [ellipse] };
  const current = { ...project, markups: [source] };
  const matrix = [0, 2, 3, 0, 36, 15];
  const transformed = transformMarkupCoordinates(source, matrix);
  expect(transformed.cutouts).toEqual([
    {
      kind: "ellipse",
      center: { x: 36, y: 15 },
      axisA: { x: 36, y: 17 },
      axisB: { x: 39, y: 17 },
    },
  ]);
  const equivalent = (copy: Markup) => {
    expect(measurement(copy)?.value).toBeCloseTo(
      measurement(source)!.value,
      12,
    );
    expect(measurement(copy)?.curveBounds?.below).toBeCloseTo(
      measurement(source)!.curveBounds!.below,
      12,
    );
  };
  equivalent(transformed);
  expect(projectSchema.parse(current).markups).toEqual([source]);
  expect(projectSchema.safeParse({ ...current, version: 16 }).success).toBe(
    false,
  );
  expect(
    projectSchema.parse({
      ...current,
      version: 16,
      markups: [
        {
          ...source,
          kind: "ellipse",
          points: [source.points[0], source.points[2]],
          cutouts: undefined,
        },
      ],
    }).markups[0].kind,
  ).toBe("ellipse");
  expect(() =>
    applyMarkupEdits(
      current,
      new Map([
        [source.id, { cutouts: [{ ...ellipse, axisB: { x: 2, y: 0 } }] }],
      ]),
    ),
  ).toThrow(/independent radius directions/);
  expect(current.markups[0].cutouts).toEqual([ellipse]);
  const from = {
    transform: [1.5, 0, 0, -1.5, 20, 380],
    width: 600,
    height: 500,
  };
  const to = { transform: [0, 2, 2, 0, 64, 30], width: 500, height: 800 };
  const clipboard = copyMarkups(current, [source], from);
  expect(JSON.parse(clipboard).version).toBe(16);
  expect(() =>
    pasteMarkups(
      JSON.stringify({ ...JSON.parse(clipboard), version: 8 }),
      to,
      1,
    ),
  ).toThrow(/invalid/);
  const pasted = pasteMarkups(clipboard, to, 1).markups[0];
  equivalent(pasted);
  const pastedEllipse = pasted.cutouts![0] as EllipseCutout;
  for (const [actual, original] of [
    [pastedEllipse.axisA, ellipse.axisA],
    [pastedEllipse.axisB, ellipse.axisB],
  ]) {
    expect(actual.x - pastedEllipse.center.x).toBeCloseTo(
      -(original.y - ellipse.center.y) * 0.75,
      10,
    );
    expect(actual.y - pastedEllipse.center.y).toBeCloseTo(
      (original.x - ellipse.center.x) * 0.75,
      10,
    );
  }
  const library = emptyToolLibrary();
  const [set] = library.sets;
  const saved = saveTool("Skewed ellipse", current, [source], from);
  expect(toolProperties(saved)).not.toHaveProperty("cutouts");
  set.tools.push({ ...saved, mode: "drawing" });
  expect(
    parseToolLibrary(JSON.stringify(library)).sets[0].tools[0].markups[0]
      .cutouts,
  ).toEqual([
    {
      kind: "ellipse",
      center: { x: 20, y: 380 },
      axisA: { x: 21.5, y: 380 },
      axisB: { x: 21.5, y: 378.5 },
    },
  ]);
  expect(() =>
    parseToolLibrary(JSON.stringify({ ...library, version: 7 })),
  ).toThrow(/supported/);
  const [placed] = placeTool(
    set.tools[0],
    set,
    current,
    to,
    1,
    { x: 3, y: 4 },
    { kind: "auto" },
  );
  equivalent(placed);

  const pdf = await PDFDocument.create();
  const page = pdf.addPage([200, 200]);
  const dict = pdf.context.obj({
    Type: "Annot",
    Subtype: "Stamp",
    Rect: [0, 0, 40, 40],
  });
  page.node.addAnnot(pdf.context.register(dict));
  await setAnnotationMetadata(dict, pdf.context, source);
  const key = PDFName.of("OpenPlan");
  const metadata = JSON.parse(dict.lookup(key, PDFHexString).decodeText());
  expect(metadata.version).toBe(17);
  expect(
    (await inspectAnnotations(await pdf.save(), "curves.pdf")).project.markups,
  ).toEqual([source]);
  dict.set(
    key,
    PDFHexString.fromText(JSON.stringify({ ...metadata, version: 9 })),
  );
  const older = await inspectAnnotations(await pdf.save(), "older-curves.pdf");
  expect(older.project.markups).toHaveLength(0);
  expect(older.coverage.preserved).toBe(1);
});
