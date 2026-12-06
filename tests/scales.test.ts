import { test, expect } from "vitest";
import { PDFDocument, PDFName, PDFHexString } from "pdf-lib";
import {
  emptyProject,
  measurement,
  calibrationForMarkup,
  axisRatioScale,
  calibrateAxis,
  updatePageScales,
  updateScaleRegion,
  projectSchema,
  quantityCSV,
  quantitySummary,
  validateProjectPages,
  type Markup,
  type Scale,
  type ScaleRegion,
} from "../src/model";
import {
  inspectAnnotations,
  annotationFingerprint,
  setAnnotationMetadata,
} from "../src/annotation-data";
import { saveProject, loadProject } from "../src/project";
import { combinePDFs } from "../src/pdf-combine";
const scale: Scale = {
  metersPerPoint: 0.1,
  metersPerPointY: 0.2,
  unit: "m",
  label: "X/Y",
};
const mark = (
  kind: Markup["kind"],
  points: [number, number][],
  id: string = kind,
): Markup => ({
  id,
  kind,
  page: 0,
  points: points.map(([x, y]) => ({ x, y })),
  color: "#d94841",
  width: 2,
  text: id,
  author: "Reviewer",
  status: "Open",
  layer: "General",
  created: "2026-11-28",
  depthMeters: 3,
});
const region: ScaleRegion = {
  id: "detail",
  name: "Detail A",
  page: 0,
  bounds: { x: 20, y: 20, width: 40, height: 40 },
  scale,
};
test("independent axes drive distances, areas, physical depth and angles without origin cancellation", () => {
  for (const offset of [0, 1e9]) {
    const p: [number, number][] = [
      [0, 0],
      [100, 0],
      [100, 50],
      [0, 50],
    ].map(([x, y]) => [x + offset, y + offset]);
    expect(measurement(mark("area", p), scale)).toEqual({
      value: 100,
      unit: "m²",
    });
    expect(measurement(mark("perimeter", p), scale)).toEqual({
      value: 40,
      unit: "m",
    });
    expect(measurement(mark("volume", p), scale)).toEqual({
      value: 300,
      unit: "m³",
    });
    expect(measurement(mark("polyline", p.slice(0, 3)), scale)?.value).toBe(20);
    expect(measurement(mark("length", [p[0], p[2]]), scale)?.value).toBeCloseTo(
      Math.sqrt(200),
    );
    expect(
      measurement(mark("angle", [p[1], p[0], p[2]]), scale)?.value,
    ).toBeCloseTo(45);
  }
  expect(
    measurement(
      mark("volume", [
        [0, 0],
        [100, 0],
        [100, 50],
        [0, 50],
      ]),
      { ...scale, unit: "mm" },
    )?.value,
  ).toBeCloseTo(300e9);
});
test("display axes map once into PDF coordinates across every rotation and UserUnit", () => {
  for (const rotation of [0, 90, 180, 270]) {
    const swapped = rotation % 180 !== 0;
    const result = axisRatioScale(72, 144, "m", 2, rotation);
    expect(result.metersPerPoint).toBeCloseTo(swapped ? 0.1016 : 0.0508);
    expect(result.metersPerPointY).toBeCloseTo(swapped ? 0.0508 : 0.1016);
    const calibrated = calibrateAxis(
      result,
      { x: 0, y: 0 },
      { x: 10, y: 20 },
      5,
      "m",
      "horizontal",
      rotation,
    );
    expect(calibrated[swapped ? "metersPerPointY" : "metersPerPoint"]).toBe(
      swapped ? 0.25 : 0.5,
    );
    expect(calibrated[swapped ? "metersPerPoint" : "metersPerPointY"]).toBe(
      result[swapped ? "metersPerPoint" : "metersPerPointY"],
    );
    const vertical = calibrateAxis(
      calibrated,
      { x: 0, y: 0 },
      { x: 10, y: 20 },
      3,
      "m",
      "vertical",
      rotation,
    );
    expect(vertical[swapped ? "metersPerPoint" : "metersPerPointY"]).toBe(
      swapped ? 0.3 : 0.15,
    );
  }
  expect(() =>
    calibrateAxis(
      scale,
      { x: 0, y: 0 },
      { x: 0, y: 20 },
      1,
      "m",
      "horizontal",
      0,
    ),
  ).toThrow(/separated/);
});
test("automatic regions examine actual geometry and flag crossing, overlap and enclosing polygons", () => {
  const p = emptyProject("regions.pdf");
  p.scales[0] = { ...scale, metersPerPoint: 1 };
  p.scaleRegions = [region];
  expect(
    calibrationForMarkup(
      p,
      mark("length", [
        [25, 25],
        [55, 55],
      ]),
    ),
  ).toMatchObject({ kind: "region", id: "detail" });
  // Bounding boxes overlap, but the line never enters the region.
  expect(
    calibrationForMarkup(
      p,
      mark("length", [
        [0, 50],
        [50, 100],
      ]),
    ),
  ).toMatchObject({ kind: "page" });
  for (const m of [
    mark("length", [
      [0, 40],
      [100, 40],
    ]),
    mark("area", [
      [0, 0],
      [100, 0],
      [100, 100],
      [0, 100],
    ]),
    mark("polyline", [
      [0, 0],
      [80, 0],
      [40, 80],
    ]),
  ])
    expect(calibrationForMarkup(p, m)).toMatchObject({
      kind: "unresolved",
      reason: "crossing",
    });
  p.scaleRegions.push({
    ...region,
    id: "overlap",
    bounds: { x: 40, y: 40, width: 60, height: 60 },
  });
  const crossing = mark("length", [
    [25, 25],
    [55, 55],
  ]);
  crossing.calibration = calibrationForMarkup(p, crossing);
  expect(crossing.calibration).toMatchObject({
    kind: "unresolved",
    reason: "overlap",
  });
  expect(measurement(crossing, p.scales[0])).toBeNull();
  expect(
    quantitySummary({ ...p, markups: [crossing] }).excluded.map(({ id }) => id),
  ).toEqual([crossing.id]);
  expect(quantityCSV({ ...p, markups: [crossing] })).toContain(
    "Measurement touches multiple scale regions",
  );
  expect(
    calibrationForMarkup(p, crossing, { kind: "region", id: "detail" }),
  ).toMatchObject({ kind: "region", id: "detail" });
  expect(
    calibrationForMarkup(p, crossing, { kind: "region", id: "removed" }),
  ).toMatchObject({ kind: "unresolved", reason: "missing" });
  expect(calibrationForMarkup(p, { ...crossing, page: 1 })).toEqual({
    kind: "page",
    scale: null,
  });
});
test("scale edits freeze legacy and new measurements unless explicit recalculation is requested", () => {
  const p = emptyProject("fixed.pdf");
  p.scales[0] = scale;
  const m = mark("length", [
    [25, 25],
    [55, 25],
  ]);
  p.markups = [m];
  let next = updatePageScales(p, { 0: { ...scale, metersPerPoint: 1 } }, false);
  expect(measurement(next.markups[0], next.scales[0])?.value).toBe(3);
  next = updatePageScales(next, { 0: { ...scale, metersPerPoint: 2 } }, true);
  expect(measurement(next.markups[0], next.scales[0])?.value).toBe(60);
  next = updateScaleRegion(next, region, false);
  expect(measurement(next.markups[0], next.scales[0])?.value).toBe(60);
  next = updateScaleRegion(next, region, true);
  expect(measurement(next.markups[0], next.scales[0])?.value).toBe(3);
  next = updatePageScales(next, { 0: { ...scale, metersPerPoint: 10 } }, true);
  expect(measurement(next.markups[0], next.scales[0])?.value).toBe(3);
  next = updateScaleRegion(
    next,
    { ...region, scale: { ...scale, metersPerPoint: 0.5 } },
    true,
  );
  expect(measurement(next.markups[0], next.scales[0])?.value).toBe(15);
  next.scaleRegions = [];
  expect(measurement(next.markups[0], next.scales[0])?.value).toBe(15);
  expect(p.markups[0].calibration).toBeUndefined();
});
test("project archives retain source-scoped regions and calibration snapshots through insertion and reordering", async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage([200, 200]);
  const bytes = await pdf.save();
  const p = emptyProject("source.pdf");
  p.scaleRegions = [region];
  p.scales[0] = scale;
  const m = mark("length", [
    [25, 25],
    [55, 25],
  ]);
  m.calibration = calibrationForMarkup(p, m);
  p.markups = [m];
  const combined = (
    await combinePDFs(
      { project: p, pdf: bytes, originals: {} },
      [{ name: "incoming.pdf", bytes }],
      0,
    )
  ).snapshot;
  combined.project.pageOrder = [1, 0];
  const saved = await saveProject(
    combined.project,
    combined.pdf,
    combined.originals,
  );
  const reopened = await loadProject(saved.buffer as ArrayBuffer);
  expect(reopened.project.scaleRegions).toEqual([region]);
  expect(reopened.project.markups[0]).toEqual(m);
  expect(reopened.project.pageOrder).toEqual([1, 0]);
  expect(() =>
    validateProjectPages({ ...p, scaleRegions: [{ ...region, page: 1 }] }, 1),
  ).toThrow();
  expect(
    projectSchema.safeParse({ ...p, scaleRegions: [region, region] }).success,
  ).toBe(false);
  expect(projectSchema.safeParse({ ...p, version: 5 }).success).toBe(false);
  const legacy = {
    ...emptyProject("old.pdf"),
    version: 5,
    scaleRegions: undefined,
  };
  expect(projectSchema.parse(legacy)).toMatchObject({
    version: 16,
    scaleRegions: [],
  });
});
test("old and current PDF metadata retain different annotation calibrations on the same page", async () => {
  const pdf = await PDFDocument.create(),
    p = pdf.addPage([200, 200]);
  const old = mark(
    "length",
    [
      [0, 0],
      [10, 0],
    ],
    "old",
  );
  const native = pdf.context.obj({
    Type: "Annot",
    Subtype: "Line",
    Rect: [0, 0, 10, 10],
    L: [0, 0, 10, 0],
  });
  const oldScale = { metersPerPoint: 0.3, unit: "m" as const, label: "Legacy" };
  native.set(
    PDFName.of("OpenPlan"),
    PDFHexString.fromText(
      JSON.stringify({
        format: "openplan-annotation",
        version: 1,
        markup: old,
        scale: oldScale,
        fingerprint: await annotationFingerprint(native, pdf.context),
      }),
    ),
  );
  p.node.addAnnot(pdf.context.register(native));
  const current = {
    ...mark(
      "length",
      [
        [25, 25],
        [55, 25],
      ],
      "current",
    ),
    calibration: {
      kind: "region" as const,
      id: region.id,
      name: region.name,
      scale,
    },
  };
  const dict = pdf.context.obj({
    Type: "Annot",
    Subtype: "Line",
    Rect: [25, 25, 55, 25],
    L: [25, 25, 55, 25],
  });
  await setAnnotationMetadata(dict, pdf.context, current);
  p.node.addAnnot(pdf.context.register(dict));
  const r = await inspectAnnotations(await pdf.save(), "mixed.pdf");
  expect(r.coverage.editable).toBe(2);
  expect(r.coverage.preserved).toBe(0);
  expect(r.project.scales[0]).toBeUndefined();
  expect(r.project.scaleRegions).toEqual([]);
  expect(r.project.markups[1]).toEqual(current);
  expect(r.project.markups.map((m) => measurement(m)?.value)).toEqual([3, 3]);
  expect(r.coverage.reasons.join(" ")).toContain("retained per markup");
});

test("batch scales preserve displayed physical ratios while mapping each sheet's axes and UserUnit", async () => {
  const { scaleForPage, scaleRatios } = await import("../src/model");
  const source = { userUnit: 1.5, rotation: 90 };
  const original = axisRatioScale(
    48,
    96,
    "ft",
    source.userUnit,
    source.rotation,
  );
  for (const rotation of [0, 90, 180, 270])
    for (const userUnit of [0.5, 1, 2]) {
      const target = { userUnit, rotation };
      const transferred = scaleForPage(original, source, target);
      const ratios = scaleRatios(transferred, userUnit, rotation);
      expect(ratios.horizontal).toBeCloseTo(48);
      expect(ratios.vertical).toBeCloseTo(96);
      const horizontal =
        rotation % 180 === 0
          ? [
              [0, 0],
              [72 / userUnit, 0],
            ]
          : [
              [0, 0],
              [0, 72 / userUnit],
            ];
      expect(
        measurement(
          mark("length", horizontal as [number, number][]),
          transferred,
        )?.value,
      ).toBeCloseTo(4);
    }
  const p = emptyProject("batch.pdf");
  p.scales = { 0: scale, 1: scale, 2: scale };
  p.markups = [0, 1, 2].map((page) => ({
    ...mark("length", [
      [0, 0],
      [10, 0],
    ]),
    id: `page-${page}`,
    page,
  }));
  p.markups.push({
    ...p.markups[0],
    id: "region",
    calibration: { kind: "region", id: region.id, name: region.name, scale },
  });
  const next = updatePageScales(
    p,
    { 0: { ...scale, metersPerPoint: 1 }, 2: { ...scale, metersPerPoint: 2 } },
    true,
  );
  expect(
    next.markups.map((m) => measurement(m, next.scales[m.page])?.value),
  ).toEqual([10, 1, 20, 1]);
  expect(p.markups.map((m) => measurement(m, p.scales[m.page])?.value)).toEqual(
    [1, 1, 1, 1],
  );
  const frozen = updatePageScales(
    p,
    { 0: { ...scale, metersPerPoint: 1 }, 2: { ...scale, metersPerPoint: 2 } },
    false,
  );
  expect(
    frozen.markups.map((m) => measurement(m, frozen.scales[m.page])?.value),
  ).toEqual([1, 1, 1, 1]);
});

test("preset storage validates its boundary and round-trips physical ratios independently of source sheets", async () => {
  const {
    readScalePresets,
    writeScalePresets,
    presetFromScale,
    builtinScalePresets,
  } = await import("../src/scale-presets");
  let stored: string | null = null;
  const storage = {
    getItem: () => stored,
    setItem: (_key: string, value: string) => {
      stored = value;
    },
  };
  expect(readScalePresets(storage)).toEqual([]);
  const preset = presetFromScale(
    " Custom detail ",
    axisRatioScale(48, 96, "ft", 2, 90),
    2,
    90,
  );
  expect(preset.name).toBe("Custom detail");
  expect(preset.horizontal).toBeCloseTo(48);
  expect(preset.vertical).toBeCloseTo(96);
  writeScalePresets(storage, [preset]);
  expect(readScalePresets(storage)).toEqual([preset]);
  expect(builtinScalePresets.find((p) => p.id === "arch-48")).toMatchObject({
    horizontal: 48,
    vertical: 48,
    unit: "ft",
  });
  const original = stored;
  expect(() => writeScalePresets(storage, [preset, preset])).toThrow();
  expect(stored).toBe(original);
  for (const bad of [
    "{",
    JSON.stringify({ version: 2, presets: [] }),
    JSON.stringify({ version: 1, presets: [{ ...preset, vertical: 0 }] }),
  ]) {
    stored = bad;
    expect(() => readScalePresets(storage)).toThrow();
    expect(stored).toBe(bad);
  }
  expect(() =>
    writeScalePresets(
      {
        setItem: () => {
          throw new Error("Storage unavailable");
        },
      },
      [preset],
    ),
  ).toThrow("Storage unavailable");
});
