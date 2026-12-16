import { test, expect } from "vitest";
import { PDFDocument, PDFName, PDFDict, PDFHexString } from "pdf-lib";
import {
  textQuads,
  nativeTextQuads,
  textMarkupKinds,
} from "../src/text-markup";
import {
  emptyProject,
  markupSchema,
  projectSchema,
  transformMarkupCoordinates,
  type Markup,
} from "../src/model";
import {
  copyMarkups,
  pasteMarkups,
  captureMarkups,
  applyMarkupEdits,
} from "../src/markup-editing";
import {
  emptyToolLibrary,
  saveTool,
  parseToolLibrary,
  savedToolSchema,
} from "../src/tool-library";
import {
  inspectAnnotations,
  setAnnotationMetadata,
} from "../src/annotation-data";
import { convertNativeAnnotations } from "../src/native-import";
const points = [
  { x: 20, y: 90 },
  { x: 120, y: 90 },
  { x: 20, y: 70 },
  { x: 120, y: 70 },
];
function mark(): Markup {
  return {
    id: "text",
    page: 0,
    kind: "underline",
    points,
    color: "#cc4422",
    width: 2,
    text: "Selected text",
    author: "Reviewer",
    status: "Open",
    layer: "Review",
    created: "",
    depthMeters: 0,
  };
}
test("text quadrilaterals validate complete oriented geometry and preserve it through edits and coordinate transforms", () => {
  const m = mark();
  const angle = Math.PI / 5;
  const rotated = {
    ...m,
    points: points.map((p) => ({
      x: p.x * Math.cos(angle) - p.y * Math.sin(angle),
      y: p.x * Math.sin(angle) + p.y * Math.cos(angle),
    })),
  };
  expect(markupSchema.parse(rotated)).toEqual(rotated);
  const moved = transformMarkupCoordinates(rotated, [0, 2, 2, 0, 50, -40]);
  expect(moved.points).toHaveLength(4);
  expect(textQuads(moved.points)).toHaveLength(1);
  const p = { ...emptyProject("text.pdf"), markups: [rotated] };
  expect(
    applyMarkupEdits(p, new Map([[rotated.id, { points: moved.points }]]))
      .markups[0].points,
  ).toEqual(moved.points);
  for (const invalid of [
    points.slice(0, 3),
    [points[0], points[0], points[2], points[3]],
    [points[0], points[3], points[2], points[1]],
    [...points, { x: 0, y: 0 }],
  ])
    expect(markupSchema.safeParse({ ...m, points: invalid }).success).toBe(
      false,
    );
});
test("native text quads normalize Z-order and perimeter order without changing reading orientation", () => {
  expect(nativeTextQuads(points)).toEqual(points);
  expect(nativeTextQuads([points[2], points[3], points[1], points[0]])).toEqual(
    points,
  );
  expect(nativeTextQuads([points[0], points[1], points[3], points[2]])).toEqual(
    points,
  );
  const skewed = points.map((p) => ({ x: p.x + p.y * 0.4, y: p.y }));
  expect(nativeTextQuads(skewed)).toEqual(skewed);
  expect(() =>
    nativeTextQuads([points[0], points[1], points[1], points[0]]),
  ).toThrow(/degenerate/);
});
test("format 9 projects preserve text annotations and reject them under legacy format numbers", () => {
  const project = { ...emptyProject("text.pdf"), markups: [mark()] };
  expect(projectSchema.parse(project).markups).toEqual(project.markups);
  for (const version of [1, 2, 3, 4, 5, 6, 7, 8])
    expect(projectSchema.safeParse({ ...project, version }).success).toBe(
      false,
    );
  expect(
    projectSchema.parse({ ...emptyProject("old.pdf"), version: 8 }).version,
  ).toBe(25);
});
test("current and legacy text-aware clipboard and drawing tools preserve all text fragments", () => {
  const m = {
    ...mark(),
    points: [...points, ...points.map((p) => ({ x: p.x + 20, y: p.y - 40 }))],
  };
  const project = { ...emptyProject("text.pdf"), markups: [m] };
  const frame = { transform: [0, 2, 2, 0, -40, -20], width: 600, height: 800 };
  const captured = captureMarkups(project, [m], frame)[0];
  const payload = copyMarkups(project, [m], frame);
  expect(JSON.parse(payload).version).toBe(17);
  expect(
    pasteMarkups(
      JSON.stringify({ ...JSON.parse(payload), version: 3 }),
      frame,
      1,
    ).markups[0].kind,
  ).toBe(m.kind);
  const pasted = pasteMarkups(
    payload,
    { transform: [1, 0, 0, -1, 0, 400], width: 600, height: 400 },
    1,
  ).markups[0];
  const result = captureMarkups({ ...project, markups: [pasted] }, [pasted], {
    transform: [1, 0, 0, -1, 0, 400],
    width: 600,
    height: 400,
  })[0];
  expect(pasted.id).not.toBe(m.id);
  for (let i = 1; i < 8; i++) {
    expect(result.points[i].x - result.points[0].x).toBeCloseTo(
      captured.points[i].x - captured.points[0].x,
    );
    expect(result.points[i].y - result.points[0].y).toBeCloseTo(
      captured.points[i].y - captured.points[0].y,
    );
  }
  for (const version of [1, 2])
    expect(() =>
      pasteMarkups(
        JSON.stringify({ ...JSON.parse(payload), version }),
        frame,
        0,
      ),
    ).toThrow(/unsupported/);
  const tool = saveTool("Selected text", project, [m], frame);
  expect(tool.mode).toBe("drawing");
  expect(
    savedToolSchema.safeParse({ ...tool, mode: "properties" }).success,
  ).toBe(false);
  const library = emptyToolLibrary();
  library.sets[0].tools = [tool];
  expect(parseToolLibrary(JSON.stringify(library))).toEqual(library);
  expect(parseToolLibrary(JSON.stringify({ ...library, version: 2 }))).toEqual(
    library,
  );
  expect(() =>
    parseToolLibrary(JSON.stringify({ ...library, version: 1 })),
  ).toThrow(/supported/);
  expect(
    parseToolLibrary(JSON.stringify({ ...emptyToolLibrary(), version: 1 }))
      .version,
  ).toBe(16);
});
test("current and legacy metadata preserve text annotations starting with version 4", async () => {
  const pdf = await PDFDocument.create(),
    page = pdf.addPage([200, 200]);
  const annotation = pdf.context.obj({
    Type: "Annot",
    Subtype: "Underline",
    Rect: [10, 60, 130, 100],
    QuadPoints: points.flatMap((p) => [p.x, p.y]),
  });
  await setAnnotationMetadata(annotation, pdf.context, mark());
  page.node.addAnnot(pdf.context.register(annotation));
  expect(
    (await inspectAnnotations(await pdf.save(), "text.pdf")).project.markups[0]
      .points,
  ).toEqual(points);
  const data = JSON.parse(
    annotation.lookup(PDFName.of("OpenPlan"), PDFHexString).decodeText(),
  );
  expect(data.version).toBe(18);
  for (const version of [4, 5, 6, 7, 8, 9]) {
    annotation.set(
      PDFName.of("OpenPlan"),
      PDFHexString.fromText(JSON.stringify({ ...data, version })),
    );
    expect(
      (await inspectAnnotations(await pdf.save(), `v${version}.pdf`)).coverage
        .editable,
    ).toBe(1);
  }
  data.version = 3;
  annotation.set(
    PDFName.of("OpenPlan"),
    PDFHexString.fromText(JSON.stringify(data)),
  );
  const legacy = await inspectAnnotations(await pdf.save(), "legacy.pdf");
  expect(legacy.project.markups).toHaveLength(0);
  expect(legacy.coverage.preserved).toBe(1);
});
test("native text annotations convert with opacity and oriented quads; malformed and out-of-rectangle geometry stays source-backed", async () => {
  const pdf = await PDFDocument.create(),
    page = pdf.addPage([200, 200]);
  for (const subtype of ["Highlight", "Underline", "StrikeOut", "Squiggly"])
    page.node.addAnnot(
      pdf.context.register(
        pdf.context.obj({
          Type: "Annot",
          Subtype: subtype,
          Rect: [10, 60, 130, 100],
          QuadPoints: points.flatMap((p) => [p.x, p.y]),
          C: [1, 0.8, 0],
          CA: 0.4,
          Contents: PDFHexString.fromText("Review text"),
        }),
      ),
    );
  for (const geometry of [
    [20, 90, 120, 90, 20, 70],
    points.flatMap((p) => [p.x + 200, p.y]),
  ])
    page.node.addAnnot(
      pdf.context.register(
        pdf.context.obj({
          Type: "Annot",
          Subtype: "Highlight",
          Rect: [10, 60, 130, 100],
          QuadPoints: geometry,
        }),
      ),
    );
  const bytes = await pdf.save(),
    original = bytes.slice();
  const converted = await convertNativeAnnotations(
    bytes,
    emptyProject("foreign.pdf"),
  );
  expect(converted.converted).toBe(4);
  expect(converted.project.markups.map((m) => m.kind)).toEqual([
    ...textMarkupKinds,
  ]);
  expect(
    converted.project.markups.every(
      (m) => m.opacity === 0.4 && m.text === "Review text",
    ),
  ).toBe(true);
  expect(converted.project.markups[0].fillOpacity).toBe(1);
  expect(converted.project.annotationSources).toHaveLength(4);
  expect(converted.coverage.preserved).toBe(2);
  expect(bytes).toEqual(original);
  const reread = await PDFDocument.load(bytes);
  expect(reread.getPage(0).node.Annots()?.size()).toBe(6);
  expect(
    reread.context
      .lookup(reread.getPage(0).node.Annots()!.get(0), PDFDict)
      .has(PDFName.of("QuadPoints")),
  ).toBe(true);
});
