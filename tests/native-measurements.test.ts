import { test, expect } from "vitest";
import { PDFDocument, PDFDict, PDFName, PDFArray } from "pdf-lib";
import { nativeMeasurementFixture } from "./fixtures/native-measurements";
import { convertNativeAnnotations } from "../src/native-import";
import { inspectAnnotations } from "../src/annotation-data";
import { measurement, ratioScale, updatePageScales } from "../src/model";
import { loadProject, saveProject } from "../src/project";
import { prepareRenderingSource } from "../src/rendering-source";

test("native dimensions retain PDF-space factors across rotation/UserUnit and leave ambiguous polygons untouched", async () => {
  const source = await nativeMeasurementFixture();
  const imported = await inspectAnnotations(source, "survey.pdf");
  imported.project.scales[0] = ratioScale(500, "m");
  const result = await convertNativeAnnotations(source, imported.project);
  expect(result.converted).toBe(8);
  expect(result.coverage.preserved).toBe(4);
  for (const page of [0, 1]) {
    const marks = result.project.markups.filter((m) => m.page === page);
    expect(marks.map((m) => m.kind)).toEqual([
      "length",
      "polyline",
      "perimeter",
      "length",
    ]);
    expect(marks[0].points).toEqual([
      { x: 70, y: 300 },
      { x: 100, y: 340 },
    ]);
    expect(marks[0]).toMatchObject({
      text: "Survey diagonal",
      author: "Surveyor",
      width: 1.5 * (page + 1),
      calibration: { kind: "imported" },
    });
    expect(measurement(marks[0])?.value).toBeCloseTo(Math.sqrt(73), 10);
    expect(measurement(marks[0])?.unit).toBe("ft");
    expect(measurement(marks[1])).toEqual({ value: 8, unit: "m" });
    expect(measurement(marks[2])).toEqual({ value: 15, unit: "m" });
    expect(marks[2].points).toHaveLength(4);
    expect(marks[2].fillOpacity).toBe(0);
    expect(measurement(marks[3], imported.project.scales[0])).toBeNull();
  }
  expect(result.coverage.reasons.join(" ")).toMatch(
    /explicit area or perimeter/,
  );
  expect(result.coverage.reasons.join(" ")).toMatch(/decimal ft/);
  expect(result.coverage.reasons.join(" ")).toMatch(/leader lines/);
  expect(result.coverage.reasons.join(" ")).toMatch(/uncalibrated/);
  const changed = updatePageScales(
    result.project,
    { 0: ratioScale(1000, "mm"), 1: ratioScale(1000, "mm") },
    true,
  );
  expect(changed.markups).toEqual(result.project.markups);
});

test("explicit polygon choices preserve source bytes, calibration and ownership through project archives", async () => {
  const source = await nativeMeasurementFixture(),
    snapshot = source.slice();
  const { project } = await inspectAnnotations(source, "survey.pdf");
  const area = await convertNativeAnnotations(source, project, {
    polygonMeasurement: "area",
  });
  const perimeter = await convertNativeAnnotations(source, project, {
    polygonMeasurement: "perimeter",
  });
  expect(area.converted).toBe(10);
  expect(area.coverage.preserved).toBe(2);
  expect(area.project.markups[3].fillOpacity).toBe(0);
  expect(measurement(area.project.markups[3])).toEqual({
    value: 12.5,
    unit: "m²",
  });
  expect(measurement(perimeter.project.markups[3])).toEqual({
    value: 15,
    unit: "m",
  });
  const reopened = await loadProject(
    (await saveProject(area.project, source)).buffer as ArrayBuffer,
  );
  expect(reopened.project.markups).toEqual(area.project.markups);
  expect(reopened.pdf).toEqual(snapshot);
  expect(source).toEqual(snapshot);
  expect(
    (await prepareRenderingSource(source, reopened.project)).nativeCount,
  ).toBe(2);
  expect(
    (
      await convertNativeAnnotations(source, reopened.project, {
        polygonMeasurement: "area",
      })
    ).converted,
  ).toBe(0);
  const deleted = { ...reopened.project, markups: [] };
  expect((await prepareRenderingSource(source, deleted)).nativeCount).toBe(2);
});

test("invalid native measurement factors, intents and associated data remain source-backed while sibling controls convert", async () => {
  const source = await nativeMeasurementFixture();
  for (const variant of [
    "factor",
    "cyx",
    "measure",
    "intent",
    "3d",
    "leader",
    "endings",
    "caption",
    "layer",
    "flags",
    "reply",
    "richtext",
    "fractionalFlags",
  ]) {
    const pdf = await PDFDocument.load(source);
    const dict = pdf.getPage(0).node.Annots()!.lookup(0, PDFDict);
    const measure = dict.lookup(PDFName.of("Measure"), PDFDict);
    if (variant === "factor")
      measure
        .lookup(PDFName.of("X"), PDFArray)
        .lookup(0, PDFDict)
        .set(PDFName.of("C"), pdf.context.obj(-1));
    if (variant === "cyx") measure.delete(PDFName.of("CYX"));
    if (variant === "measure")
      dict.set(PDFName.of("Measure"), PDFName.of("Malformed"));
    if (variant === "intent")
      dict.set(PDFName.of("IT"), PDFName.of("PolyLineDimension"));
    if (variant === "3d")
      dict.set(PDFName.of("ExData"), pdf.context.obj({ Type: "Markup3D" }));
    if (variant === "leader") dict.set(PDFName.of("LLE"), pdf.context.obj(-1));
    if (variant === "endings")
      dict.set(PDFName.of("LE"), pdf.context.obj(["None", "Invented"]));
    if (variant === "caption") dict.set(PDFName.of("CO"), pdf.context.obj([1]));
    if (variant === "layer")
      dict.set(PDFName.of("OC"), pdf.context.obj({ Type: "OCG" }));
    if (variant === "flags") dict.set(PDFName.of("F"), pdf.context.obj(128));
    if (variant === "richtext") dict.set(PDFName.of("RC"), pdf.context.obj({}));
    if (variant === "fractionalFlags")
      dict.set(PDFName.of("F"), pdf.context.obj(4.5));
    if (variant === "reply")
      dict.set(PDFName.of("IRT"), pdf.getPage(0).node.Annots()!.get(1));
    const bytes = await pdf.save(),
      { project } = await inspectAnnotations(bytes, "invalid.pdf");
    const result = await convertNativeAnnotations(bytes, project, {
      polygonMeasurement: "area",
    });
    expect(
      result.project.markups.some(
        (m) => m.page === 0 && m.text === "Survey diagonal",
      ),
      variant,
    ).toBe(false);
    expect(
      result.project.markups.some(
        (m) => m.page === 1 && m.text === "Survey diagonal",
      ),
      variant,
    ).toBe(true);
    expect(
      (await prepareRenderingSource(bytes, result.project)).nativeCount,
      variant,
    ).toBe(variant === "reply" ? 4 : 3);
    expect(result.coverage.reasons.length, variant).toBeGreaterThan(0);
  }
});

test("polygon conversion preserves cutouts, crossings and degenerate boundaries instead of producing a misleading area", async () => {
  const source = await nativeMeasurementFixture();
  for (const vertices of [
    [0, 0, 100, 100, 0, 100, 100, 0],
    [
      0, 0, 100, 0, 100, 100, 0, 100, 0, 0, 20, 20, 20, 80, 80, 80, 80, 20, 20,
      20,
    ],
    [0, 0, 100, 0, 200, 0],
    [0, 0, 100, 0, 100, 0, 100, 100, 0, 100],
  ]) {
    const pdf = await PDFDocument.load(source);
    pdf
      .getPage(0)
      .node.Annots()!
      .lookup(3, PDFDict)
      .set(PDFName.of("Vertices"), pdf.context.obj(vertices));
    const bytes = await pdf.save(),
      { project } = await inspectAnnotations(bytes, "complex-area.pdf");
    const result = await convertNativeAnnotations(bytes, project, {
      polygonMeasurement: "area",
    });
    expect(result.converted).toBe(9);
    expect(result.coverage.preserved).toBe(3);
    expect(result.coverage.reasons.join(" ")).toContain(
      "cutouts are not converted",
    );
    expect(
      result.project.markups
        .filter((m) => m.kind === "area")
        .map((m) => m.page),
    ).toEqual([1]);
  }
});
