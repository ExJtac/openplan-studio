import { PDFDocument, PDFHexString, PDFName, PDFNumber } from "pdf-lib";
import { expect, test } from "vitest";
import { inspectAnnotations, setAnnotationMetadata } from "../annotation-data";
import { copyMarkups, pasteMarkups } from "../markup-editing";
import {
  calibrationForMarkup,
  dimensionLabel,
  emptyProject,
  markupSchema,
  measurement,
  projectSchema,
  quantitySummary,
  type Markup,
  type Scale,
} from "../model";
import {
  emptyToolLibrary,
  parseToolLibrary,
  placeTool,
  saveTool,
} from "../tool-library";

const scale: Scale = {
  metersPerPoint: 0.025,
  metersPerPointY: 0.1,
  unit: "m",
  label: "Directional calibration",
  decimalPlaces: 3,
};
const radius: Markup = {
  id: "radius-fixture",
  kind: "radius",
  page: 0,
  points: [
    { x: 50, y: 100 },
    { x: 80, y: 120 },
  ],
  layer: "Measurements",
  color: "#d94841",
  width: 2,
  depthMeters: 0,
  created: "",
  text: "",
  author: "Reviewer",
  status: "Open",
  calibration: { kind: "page", scale },
  captionPlacements: {
    total: { offset: { x: -10, y: 20 }, rotation: 25, alignment: "start" },
  },
};
const diameter: Markup = {
  ...radius,
  id: "diameter-fixture",
  kind: "diameter",
  points: [{ x: 20, y: 80 }, radius.points[1]],
};

test("radial dimensions use the marked direction for their quantity and regional calibration", () => {
  const project = emptyProject("radial.pdf");
  project.markups = [radius, diameter];
  const expected = Math.hypot(30 * 0.025, 20 * 0.1);
  expect(measurement(radius)?.value).toBeCloseTo(expected, 10);
  expect(measurement(diameter)?.value).toBeCloseTo(expected * 2, 10);
  expect(dimensionLabel(radius)).toBe("R 2.136 m");
  expect(dimensionLabel(diameter)).toBe("⌀ 4.272 m");
  expect(quantitySummary(project).totals.map(({ kind }) => kind)).toEqual([
    "radius",
    "diameter",
  ]);
  project.scaleRegions.push({
    id: "region",
    name: "Local",
    page: 0,
    bounds: { x: 45, y: 95, width: 40, height: 40 },
    scale,
  });
  expect(calibrationForMarkup(project, radius)).toMatchObject({
    kind: "region",
    id: "region",
  });
  const crossed = calibrationForMarkup(project, diameter);
  expect(crossed).toMatchObject({ kind: "unresolved", reason: "crossing" });
  expect(measurement({ ...diameter, calibration: crossed })).toBeNull();
  expect(
    markupSchema.safeParse({
      ...radius,
      points: [radius.points[0], radius.points[0]],
    }).success,
  ).toBe(false);
  expect(
    markupSchema.safeParse({
      ...diameter,
      points: [...diameter.points, radius.points[0]],
    }).success,
  ).toBe(false);
});

test("updated project, clipboard and tool-library formats preserve radial kinds and their transferred dimensions", () => {
  const project = {
    ...emptyProject("radial.pdf"),
    markups: [radius, diameter],
  };
  expect(projectSchema.parse(project).markups).toEqual(project.markups);
  expect(projectSchema.safeParse({ ...project, version: 11 }).success).toBe(
    false,
  );
  expect(projectSchema.parse({ ...project, version: 12 }).markups).toEqual(
    project.markups,
  );
  const old = {
    ...project,
    version: 11,
    markups: [{ ...radius, kind: "length" }],
  };
  expect(projectSchema.parse(old)).toMatchObject({
    version: 23,
    markups: old.markups,
  });
  const source = {
    transform: [1.5, 0, 0, -1.5, -20, 380],
    width: 600,
    height: 500,
  };
  const target = { transform: [0, 2, 2, 0, -60, -30], width: 500, height: 800 };
  const clipboard = JSON.parse(copyMarkups(project, project.markups, source));
  expect(clipboard.version).toBe(15);
  expect(
    pasteMarkups(
      JSON.stringify({ ...clipboard, version: 4 }),
      target,
      1,
    ).markups.map((m) => m.kind),
  ).toEqual(["radius", "diameter"]);
  expect(() =>
    pasteMarkups(JSON.stringify({ ...clipboard, version: 3 }), target, 1),
  ).toThrow(/unsupported/);
  const pasted = pasteMarkups(JSON.stringify(clipboard), target, 1).markups;
  const library = emptyToolLibrary();
  library.sets[0].tools.push(
    saveTool("Directional pair", project, project.markups, source),
  );
  expect(library.version).toBe(14);
  expect(parseToolLibrary(JSON.stringify({ ...library, version: 3 }))).toEqual(
    library,
  );
  expect(() =>
    parseToolLibrary(JSON.stringify({ ...library, version: 2 })),
  ).toThrow(/supported/);
  const [set] = parseToolLibrary(JSON.stringify(library)).sets;
  const placed = placeTool(
    set.tools[0],
    set,
    project,
    target,
    1,
    { x: 170, y: 140 },
    { kind: "auto" },
  );
  for (const copies of [pasted, placed]) {
    for (const [index, mark] of copies.entries()) {
      expect(mark.kind).toBe(project.markups[index].kind);
      expect(mark.id).not.toBe(project.markups[index].id);
      expect(measurement(mark)?.value).toBeCloseTo(
        measurement(project.markups[index])!.value,
        10,
      );
      expect(mark.captionPlacements?.total?.offset).toEqual({
        x: -15,
        y: -7.5,
      });
      expect(mark.captionPlacements?.total?.rotation).toBeCloseTo(115);
    }
  }
});

test("bound PDF metadata restores radial kinds and preserves stale or incompatible data as native annotations", async () => {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([200, 200]);
  const dict = pdf.context.obj({
    Type: "Annot",
    Subtype: "Line",
    IT: "LineDimension",
    Rect: [45, 95, 85, 125],
    L: radius.points.flatMap(({ x, y }) => [x, y]),
  });
  await setAnnotationMetadata(dict, pdf.context, radius);
  page.node.addAnnot(pdf.context.register(dict));
  const reopened = await inspectAnnotations(await pdf.save(), "radius.pdf");
  expect(reopened.project.markups).toEqual([radius]);
  const metadataKey = PDFName.of("OpenPlan");
  const originalMetadata = dict.lookup(metadataKey, PDFHexString);
  const metadata = JSON.parse(originalMetadata.decodeText());
  expect(metadata.version).toBe(16);
  dict.set(
    metadataKey,
    PDFHexString.fromText(JSON.stringify({ ...metadata, version: 5 })),
  );
  expect(
    (await inspectAnnotations(await pdf.save(), "v5.pdf")).project.markups,
  ).toEqual([radius]);
  dict.set(
    metadataKey,
    PDFHexString.fromText(JSON.stringify({ ...metadata, version: 4 })),
  );
  const legacy = await inspectAnnotations(await pdf.save(), "legacy.pdf");
  expect(legacy.project.markups).toHaveLength(0);
  expect(legacy.coverage.preserved).toBe(1);
  dict.set(metadataKey, originalMetadata);
  dict.set(PDFName.of("CA"), PDFNumber.of(0.5));
  const stale = await inspectAnnotations(
    await pdf.save(),
    "externally-edited.pdf",
  );
  expect(stale.project.markups).toHaveLength(0);
  expect(stale.coverage.preserved).toBe(1);
  expect(stale.coverage.reasons.join(" ")).toContain("externally modified");
});
