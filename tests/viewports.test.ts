import { test, expect } from "vitest";
import {
  PDFDocument,
  PDFArray,
  PDFDict,
  PDFName,
  PDFHexString,
  PDFNumber,
} from "pdf-lib";
import { viewportFixture } from "./fixtures/viewports";
import {
  inspectAnnotations,
  setAnnotationMetadata,
} from "../src/annotation-data";
import {
  calibrationForMarkup,
  measurement,
  emptyProject,
  projectSchema,
  updateScaleRegion,
  type Markup,
} from "../src/model";
import { exportViewports, validateViewportSources } from "../src/pdf-viewports";
import { fingerprintPDFObject } from "../src/pdf-fingerprint";
import { readMeasure } from "../src/pdf-measure";
import { saveProject, loadProject } from "../src/project";
import { combinePDFs } from "../src/pdf-combine";
const mark = (points: [number, number][]): Markup => ({
  id: "dimension",
  page: 0,
  kind: "length",
  points: points.map(([x, y]) => ({ x, y })),
  color: "#d94841",
  width: 2,
  text: "Dimension",
  author: "Reviewer",
  status: "Open",
  layer: "General",
  created: "2026-11-28",
  depthMeters: 1,
});
test("native viewport order chooses the first point, preserves independent units, and reports unsupported scales", async () => {
  const { project, coverage } = await inspectAnnotations(
    await viewportFixture(),
    "native.pdf",
  );
  expect(project.scaleRegions).toHaveLength(4);
  expect(coverage.reasons.join(" ")).toContain("decimal ft units");
  expect(project.regionSelection).toEqual({ 0: "pdf", 1: "pdf" });
  expect(project.viewportSources[0].entries[2].reason).toMatch(/rectilinear/);
  expect(coverage.reasons.join(" ")).toContain("Geographic region");
  const m = mark([
    [200, 150],
    [100, 150],
  ]);
  m.calibration = calibrationForMarkup(project, m);
  expect(measurement(m)).toEqual({ value: 2, unit: "m" });
  m.points.reverse();
  m.calibration = calibrationForMarkup(project, m);
  expect(measurement(m)?.value).toBeCloseTo(10);
  expect(measurement(m)?.unit).toBe("ft");
  const vertical = mark([
    [100, 80],
    [100, 180],
  ]);
  vertical.calibration = calibrationForMarkup(project, vertical);
  expect(measurement(vertical)?.value).toBeCloseTo(20);
  const cross = mark([
    [100, 80],
    [500, 80],
  ]);
  cross.calibration = calibrationForMarkup(project, cross);
  expect(measurement(cross)?.value).toBeCloseTo(40);
  const unknown = mark([
    [450, 300],
    [460, 300],
  ]);
  unknown.calibration = calibrationForMarkup(project, unknown);
  expect(measurement(unknown)).toBeNull();
  expect(unknown.calibration).toMatchObject({
    kind: "unresolved",
    reason: "unsupported",
  });
  project.regionSelection[0] = "strict";
  expect(calibrationForMarkup(project, cross)).toMatchObject({
    kind: "unresolved",
    reason: "crossing",
  });
  const edited = updateScaleRegion(
    project,
    { ...project.scaleRegions[0], name: "Renamed" },
    false,
  );
  expect(edited.scaleRegions.map((r) => r.id)).toEqual(
    project.scaleRegions.map((r) => r.id),
  );
});
test("export and reopen retain native viewport formats, unknown objects, identities and page defaults", async () => {
  const source = await viewportFixture(),
    original = source.slice(),
    { project } = await inspectAnnotations(source, "native.pdf");
  project.scales[0] = {
    metersPerPoint: 0.01,
    unit: "m",
    label: "Page default",
  };
  project.regionSelection[0] = "strict";
  project.scaleRegions[0].name = "Renamed detail";
  project.scaleRegions[0].bounds.x = 60;
  const pdf = await PDFDocument.load(source),
    originalArray = pdf.getPage(0).node.lookup(PDFName.of("VP"), PDFArray);
  const retainedHash = await fingerprintPDFObject(
    originalArray.get(2),
    pdf.context,
  );
  const warnings = await exportViewports(pdf, source, project, [0, 1]);
  expect(warnings.join(" ")).toContain("first measurement point");
  const array = pdf.getPage(0).node.lookup(PDFName.of("VP"), PDFArray);
  expect(array.size()).toBe(4);
  expect(await fingerprintPDFObject(array.get(3), pdf.context)).toBe(
    retainedHash,
  );
  const x = array
    .lookup(1, PDFDict)
    .lookup(PDFName.of("Measure"), PDFDict)
    .lookup(PDFName.of("X"), PDFArray)
    .lookup(0, PDFDict);
  expect(x.lookup(PDFName.of("F"), PDFName).asString()).toBe("/F");
  const output = await pdf.save(),
    reopened = (await inspectAnnotations(output, "roundtrip.pdf")).project;
  expect(reopened.scaleRegions).toEqual(project.scaleRegions);
  expect(reopened.scales).toEqual(project.scales);
  expect(reopened.regionSelection).toEqual(project.regionSelection);
  expect(source).toEqual(original);
  const archive = await loadProject(
    (await saveProject(reopened, output)).buffer as ArrayBuffer,
  );
  expect(archive.project).toEqual(reopened);
  expect(archive.pdf).toEqual(output);
  const changed = await PDFDocument.load(output);
  changed
    .getPage(0)
    .node.lookup(PDFName.of("VP"), PDFArray)
    .lookup(1, PDFDict)
    .set(PDFName.of("Name"), PDFHexString.fromText("External change"));
  await expect(
    validateViewportSources(changed, await changed.save(), reopened),
  ).rejects.toThrow(/identity/);
  const external = await inspectAnnotations(
    await changed.save(),
    "external.pdf",
  );
  expect(external.project.regionSelection[0]).toBe("pdf");
  expect(external.project.scaleRegions.map((r) => r.name)).toContain(
    "External change",
  );
  expect(external.project.scaleRegions[0].name).toBe("Page default");
  expect(external.coverage.reasons.join(" ")).toContain("metadata was ignored");
});
test("source viewport bindings cannot claim unsupported entries, and migration rejects hidden new semantics", async () => {
  const source = await viewportFixture(),
    { project } = await inspectAnnotations(source, "native.pdf"),
    pdf = await PDFDocument.load(source);
  const bad = structuredClone(project);
  bad.viewportSources[0].entries[2].regionId = project.scaleRegions[0].id;
  await expect(validateViewportSources(pdf, source, bad)).rejects.toThrow(
    /identity/,
  );
  expect(projectSchema.safeParse({ ...project, version: 6 }).success).toBe(
    false,
  );
  expect(
    projectSchema.parse({
      ...emptyProject("old"),
      version: 6,
      viewportSources: undefined,
      regionSelection: undefined,
    }),
  ).toMatchObject({ version: 7, viewportSources: {}, regionSelection: {} });
});
test("measure parsing checks dimensional conversion factors and supports compound and alternate area units", async () => {
  const pdf = await PDFDocument.create();
  const fmt = (U: string, C: number) => ({ U: PDFHexString.fromText(U), C });
  const m = pdf.context.obj({
    R: PDFHexString.fromText("Civil"),
    X: [fmt("mi", 0.001), fmt("ft", 5280)],
    D: [fmt("ft", 5280)],
    A: [fmt("acres", 640)],
  });
  expect(readMeasure(m).scale).toMatchObject({
    metersPerPoint: 1.609344,
    unit: "ft",
  });
  expect(readMeasure(m).notes.length).toBeGreaterThan(0);
  m.set(PDFName.of("Y"), pdf.context.obj([fmt("m", 1)]));
  expect(() => readMeasure(m)).toThrow(/factors/);
  m.set(PDFName.of("CYX"), PDFNumber.of(1 / 1609.344));
  expect(readMeasure(m).scale.metersPerPointY).toBe(1);
  m.set(PDFName.of("D"), pdf.context.obj([fmt("m", 1)]));
  expect(() => readMeasure(m)).toThrow(/inconsistent/);
});
test("combining and reordering rebind viewport sources and prevent region identity collisions", async () => {
  const source = await viewportFixture(),
    { project } = await inspectAnnotations(source, "source.pdf");
  const m = mark([
    [100, 80],
    [200, 80],
  ]);
  m.calibration = calibrationForMarkup(project, m);
  project.markups = [m];
  const working = await PDFDocument.load(source);
  await exportViewports(working, source, project, [0, 1]);
  const annotation = working.context.obj({
    Type: "Annot",
    Subtype: "Line",
    L: [100, 80, 200, 80],
    Rect: [100, 80, 200, 80],
  });
  await setAnnotationMetadata(annotation, working.context, m);
  working.getPage(0).node.addAnnot(working.context.register(annotation));
  const exported = await working.save();
  const combined = (
    await combinePDFs(
      {
        project: (await inspectAnnotations(exported, "base.pdf")).project,
        pdf: exported,
        originals: {},
      },
      [{ name: "donor.pdf", bytes: exported }],
      0,
    )
  ).snapshot;
  expect(combined.project.scaleRegions).toHaveLength(8);
  expect(combined.project.markups.at(-1)?.calibration).toMatchObject({
    kind: "region",
    id: combined.project.scaleRegions.find(
      (r) => r.page === 2 && r.name === "Architectural detail",
    )!.id,
  });
  expect(new Set(combined.project.scaleRegions.map((r) => r.id)).size).toBe(8);
  expect(combined.project.regionSelection).toEqual({
    0: "pdf",
    1: "pdf",
    2: "pdf",
    3: "pdf",
  });
  const independentlyOpened = (
    await inspectAnnotations(combined.pdf, "combined.pdf")
  ).project;
  for (const m of independentlyOpened.markups)
    expect(m.calibration).toMatchObject({
      kind: "region",
      id: independentlyOpened.scaleRegions.find(
        (r) => r.page === m.page && r.name === "Architectural detail",
      )!.id,
    });
  combined.project.pageOrder = [3, 0];
  const reopened = await loadProject(
    (await saveProject(combined.project, combined.pdf, combined.originals))
      .buffer as ArrayBuffer,
  );
  expect(reopened.project.viewportSources).toEqual(
    combined.project.viewportSources,
  );
  const pdf = await PDFDocument.load(combined.pdf);
  await exportViewports(pdf, combined.pdf, combined.project, [3, 0]);
  expect(pdf.getPage(3).node.lookup(PDFName.of("VP"), PDFArray).size()).toBe(3);
});

test("malformed viewport coverage remains unknown and source-backed without guessing a scale", async () => {
  const source = await viewportFixture(),
    pdf = await PDFDocument.load(source);
  const array = pdf.getPage(0).node.lookup(PDFName.of("VP"), PDFArray);
  array.push(
    pdf.context.obj({
      Name: PDFHexString.fromText("Missing bounds"),
      Measure: { Subtype: "GEO" },
    }),
  );
  pdf
    .getPage(1)
    .node.set(PDFName.of("VP"), PDFHexString.fromText("Malformed collection"));
  const bytes = await pdf.save(),
    { project } = await inspectAnnotations(bytes, "malformed.pdf");
  const m = mark([
    [100, 80],
    [200, 80],
  ]);
  expect(calibrationForMarkup(project, m)).toMatchObject({
    kind: "unresolved",
    reason: "unsupported",
  });
  expect(
    calibrationForMarkup(project, m, {
      kind: "region",
      id: project.scaleRegions[0].id,
    }),
  ).toMatchObject({ kind: "region" });
  expect(project.viewportSources[1].array).toBe(false);
  const archive = await loadProject(
    (await saveProject(project, bytes)).buffer as ArrayBuffer,
  );
  expect(archive.pdf).toEqual(bytes);
  await expect(
    exportViewports(await PDFDocument.load(bytes), bytes, project, [1]),
  ).rejects.toThrow(/malformed viewport collection/);
  const exported = await PDFDocument.load(bytes);
  await exportViewports(exported, bytes, project, [0]);
  expect(
    exported.getPage(0).node.lookup(PDFName.of("VP"), PDFArray).size(),
  ).toBe(4);
});
