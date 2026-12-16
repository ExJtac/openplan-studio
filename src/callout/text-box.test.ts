import { PDFDict, PDFDocument, PDFHexString, PDFName } from "pdf-lib";
import { expect, test } from "vitest";
import { inspectAnnotations, setAnnotationMetadata } from "../annotation-data";
import { copyMarkups, pasteMarkups } from "../markup-editing";
import {
  emptyProject,
  calibrationForMarkup,
  markupGeometryPoints,
  markupSchema,
  measurement,
  projectSchema,
  type Markup,
  type Point,
} from "../model";
import {
  emptyToolLibrary,
  parseToolLibrary,
  placeTool,
  saveTool,
} from "../tool-library";
import { projectSnapTargets } from "../viewing/markup-snapping";
import {
  moveBoxedTextHandle,
  resolveBoxedText,
  textBoxPaperFrame,
} from "./geometry";

const point = (x: number, y: number) => ({ x, y });
const style = { fontSize: 12, alignment: "right" } as const;
const text = "⌀48 ±0.2 mm\r\n\r\nSlope 3°\r\n";
const legacy: Markup = {
  id: "point-note",
  kind: "text",
  page: 0,
  points: [point(10, 80)],
  color: "#b53a29",
  width: 2,
  text: "Legacy point Text",
  author: "Reviewer",
  status: "Open",
  layer: "General",
  created: "",
  depthMeters: 0,
};
const textBox: Markup = {
  ...legacy,
  id: "box-note",
  kind: "text-box",
  points: [point(40, 100), point(160, 100), point(40, 24)],
  text,
  textBox: style,
};
const callout: Markup = {
  ...legacy,
  id: "leader-note",
  kind: "callout",
  points: [point(15, 44), ...textBox.points],
  text,
  callout: style,
};
const scale = {
  metersPerPoint: 0.25,
  metersPerPointY: 0.5,
  unit: "m" as const,
  label: "Fixture",
};

test("Text box owns four real painted edges and keeps three ordered controls through transfer", () => {
  const geometry = resolveBoxedText("text-box", textBox.points);
  if (!geometry.ok) throw new Error(geometry.message);
  expect(geometry.leader).toBeUndefined();
  expect(markupGeometryPoints(textBox)).toEqual([
    point(40, 100),
    point(160, 100),
    point(160, 24),
    point(40, 24),
  ]);
  const targets = projectSnapTargets([textBox], (p) => p, 300, 300);
  expect(targets).toHaveLength(8);
  expect(
    targets
      .filter((target) => target.kind === "endpoint")
      .map((target) => target.point),
  ).toEqual(geometry.box.corners);
  expect(
    targets
      .filter((target) => target.kind === "midpoint")
      .map((target) => target.point),
  ).toEqual([point(100, 100), point(160, 62), point(100, 24), point(40, 62)]);
  expect(
    projectSnapTargets([{ ...textBox, width: 0 }], (p) => p, 300, 300),
  ).toEqual([]);
  expect(moveBoxedTextHandle(geometry, "corner", point(180, 14))).toEqual([
    point(40, 100),
    point(180, 100),
    point(40, 14),
  ]);
  expect(
    markupSchema.safeParse({ ...textBox, points: callout.points }).success,
  ).toBe(false);
  expect(
    markupSchema.safeParse({
      ...textBox,
      points: [point(40, 100), point(160, 100), point(41, 24)],
    }).success,
  ).toBe(false);
  expect(markupSchema.safeParse({ ...textBox, callout: style }).success).toBe(
    false,
  );
  expect(
    markupSchema.safeParse({ ...textBox, textBox: undefined }).success,
  ).toBe(false);

  const project = {
    ...emptyProject("boxes.pdf"),
    markups: [textBox],
    scaleRegions: [
      {
        id: "clip",
        name: "Detail",
        page: 0,
        bounds: { x: 80, y: 54, width: 10, height: 10 },
        scale,
      },
    ],
  };
  expect(calibrationForMarkup(project, textBox)).toMatchObject({
    kind: "unresolved",
    reason: "crossing",
  });
  expect(
    calibrationForMarkup(project, { ...textBox, points: [point(82, 57)] }),
  ).toMatchObject({ kind: "region", id: "clip" });
  expect(measurement(textBox, scale)).toBeNull();
  expect(projectSchema.parse(project).version).toBe(24);
  expect(projectSchema.safeParse({ ...project, version: 20 }).success).toBe(
    false,
  );
  expect(
    projectSchema.parse({ ...project, version: 20, markups: [callout, legacy] })
      .markups,
  ).toEqual([callout, legacy]);

  const from = { transform: [0, 2, 2, 0, -20, 20], width: 400, height: 400 };
  const to = {
    transform: [-1.5, 0, 0, 1.5, 300, -20],
    width: 330,
    height: 320,
  };
  const copied = JSON.parse(copyMarkups(project, [textBox], from));
  expect(copied.version).toBe(16);
  expect(() =>
    pasteMarkups(JSON.stringify({ ...copied, version: 12 }), to, 1),
  ).toThrow(/unsupported/);
  const oldClip = JSON.parse(copyMarkups(project, [callout, legacy], from));
  expect(
    pasteMarkups(
      JSON.stringify({ ...oldClip, version: 12 }),
      to,
      1,
    ).markups.map((mark) => mark.kind),
  ).toEqual(["callout", "text"]);
  const [pasted] = pasteMarkups(JSON.stringify(copied), to, 1).markups;
  expect(pasted).toMatchObject({ page: 1, text, textBox: style });
  expect(pasted).not.toHaveProperty("callout");
  const paperPoint = ({ x, y }: Point) => point(-1.5 * x + 300, 1.5 * y - 20);
  const targetGeometry = resolveBoxedText("text-box", pasted.points);
  if (!targetGeometry.ok) throw new Error(targetGeometry.message);
  const pastedFrame = textBoxPaperFrame(targetGeometry.box, paperPoint);
  expect(pastedFrame.width).toBeCloseTo(240, 10);
  expect(pastedFrame.height).toBeCloseTo(152, 10);
  expect(pastedFrame.matrix).toEqual([0, 1, -1, 0, 241, 40]);

  const library = emptyToolLibrary();
  const set = library.sets[0];
  const tool = saveTool("Boxed note", project, [textBox], from);
  expect(tool.mode).toBe("drawing");
  set.tools = [tool];
  expect(library.version).toBe(15);
  expect(() =>
    parseToolLibrary(JSON.stringify({ ...library, version: 11 })),
  ).toThrow(/supported/);
  const oldTool = saveTool("Prior notes", project, [callout, legacy], from);
  expect(
    parseToolLibrary(
      JSON.stringify({
        ...library,
        version: 11,
        sets: [{ ...set, tools: [oldTool] }],
      }),
    ).sets[0].tools[0].markups.map((mark) => mark.kind),
  ).toEqual(["callout", "text"]);
  set.baseline = { ...scale, metersPerPointY: 0.75 };
  set.scaleEnabled = true;
  const [placed] = placeTool(
    tool,
    set,
    { ...project, scales: { 1: scale } },
    to,
    1,
    point(60, 86),
    { kind: "page" },
  );
  expect(placed).toMatchObject({ kind: "text-box", text, textBox: style });
  expect(placed.points).toHaveLength(3);
  expect(placed.calibration).toBeUndefined();
  const placedFrame = resolveBoxedText("text-box", placed.points);
  if (!placedFrame.ok) throw new Error(placedFrame.message);
  const scaledFrame = textBoxPaperFrame(placedFrame.box, paperPoint);
  expect(scaledFrame.width).toBeCloseTo(540, 10);
  expect(scaledFrame.height).toBeCloseTo(228, 10);
});

test("bound Text box metadata is scale-neutral and rejects older claims without changing v35 Callout or point Text", async () => {
  const pdf = await PDFDocument.create();
  const sheet = pdf.addPage([260, 200]);
  const add = async (mark: Markup, subtype: string) => {
    const dict = pdf.context.obj({
      Type: "Annot",
      Subtype: subtype,
      Rect: [10, 20, 170, 120],
    }) as PDFDict;
    await setAnnotationMetadata(dict, pdf.context, mark, scale);
    sheet.node.addAnnot(pdf.context.register(dict));
    return dict;
  };
  const line = {
    ...legacy,
    id: "length",
    kind: "length" as const,
    points: [point(10, 5), point(100, 5)],
  };
  await add(line, "Line");
  const box = await add(textBox, "Stamp"),
    leader = await add(callout, "Stamp"),
    oldText = await add(legacy, "FreeText");
  const key = PDFName.of("OpenPlan");
  const read = (dict: PDFDict) =>
    JSON.parse(dict.lookup(key, PDFHexString).decodeText());
  const data = read(box);
  expect(data).toMatchObject({
    version: 17,
    markup: {
      kind: "text-box",
      text,
      textBox: style,
      calibration: { kind: "imported", scale: null },
    },
  });
  const current = await inspectAnnotations(await pdf.save(), "boxes.pdf");
  expect(current.project.scales).toEqual({ 0: scale });
  expect(current.project.markups.map((m) => m.kind)).toEqual([
    "length",
    "text-box",
    "callout",
    "text",
  ]);
  for (const dict of [box, leader, oldText])
    dict.set(
      key,
      PDFHexString.fromText(JSON.stringify({ ...read(dict), version: 13 })),
    );
  const older = await inspectAnnotations(await pdf.save(), "boxes.pdf");
  expect(older.coverage).toMatchObject({ editable: 3, preserved: 1 });
  expect(older.project.markups.map((m) => m.kind)).toEqual([
    "length",
    "callout",
    "text",
  ]);
});
