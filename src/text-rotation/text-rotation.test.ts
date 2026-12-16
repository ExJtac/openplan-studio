import { PDFDocument, PDFHexString, PDFName } from "pdf-lib";
import { expect, test } from "vitest";
import { inspectAnnotations, setAnnotationMetadata } from "../annotation-data";
import { copyMarkups, pasteMarkups, type Frame } from "../markup-editing";
import { transformMarkups } from "../markup-transform/transform";
import {
  emptyProject,
  mapMarkupPoints,
  markupSchema,
  projectSchema,
  type Markup,
  type Point,
  type Project,
} from "../model";
import { emptyToolLibrary, parseToolLibrary, saveTool } from "../tool-library";
import {
  hasTextAngle,
  mapTextAngle,
  normalizeTextAngle,
  textViewTurn,
  turnedTextAngle,
  uprightTextAngle,
} from "./geometry";

const p = (x: number, y: number) => ({ x, y });
const common = {
  page: 0,
  color: "#99332c",
  width: 2,
  text: "",
  author: "Reviewer",
  status: "Open",
  layer: "General",
  created: "",
  depthMeters: 0,
} as const;
const note: Markup = {
  ...common,
  id: "note",
  kind: "text",
  text: "Verify in field",
  points: [p(120, 250)],
};
const rectangle: Markup = {
  ...common,
  id: "rectangle",
  kind: "rectangle",
  points: [p(300, 100), p(360, 140)],
};
// A 600 × 400 sheet shown upright, then with each quarter turn of the page.
const frames: Record<number, Frame> = {
  0: { transform: [1, 0, 0, -1, 0, 400], width: 600, height: 400 },
  90: { transform: [0, 1, 1, 0, 0, 0], width: 400, height: 600 },
  180: { transform: [-1, 0, 0, 1, 600, 0], width: 600, height: 400 },
  270: { transform: [0, -1, -1, 0, 400, 600], width: 400, height: 600 },
};
const frame = frames[0];
const onSheet =
  ({ transform: [a, b, c, d, e, f] }: Frame) =>
  (point: Point) =>
    p(a * point.x + c * point.y + e, b * point.x + d * point.y + f);
function project(...markups: Markup[]): Project {
  return { ...emptyProject("plan.pdf"), markups };
}
const turn = (
  current: Project,
  rotation: number,
  scale = 1,
  view: Frame = frame,
) =>
  transformMarkups(current, current.markups, view, {
    scale,
    rotation,
    anchor: "center",
  });
// Degrees clockwise on screen that a note reads at, from 0 up to 360.
const shownTurn = (markup: Markup, view: Frame) =>
  (((markup.textAngle === undefined
    ? 0
    : textViewTurn(markup.points[0], markup.textAngle, onSheet(view))) %
    360) +
    360) %
  360;

test("a text angle is a whole direction and stores the PDF axes exactly", () => {
  expect(normalizeTextAngle(0)).toBe(0);
  expect(normalizeTextAngle(360)).toBe(0);
  expect(normalizeTextAngle(-90)).toBe(270);
  expect(normalizeTextAngle(450)).toBe(90);
  expect(normalizeTextAngle(359.99999999999)).toBe(0);
  expect(normalizeTextAngle(180.00000000001)).toBe(180);
  expect(normalizeTextAngle(37.25)).toBe(37.25);
  expect(normalizeTextAngle(-30)).toBeCloseTo(330, 12);

  const rotate = (degrees: number) => (point: Point) => {
    const r = (degrees * Math.PI) / 180;
    return p(
      point.x * Math.cos(r) - point.y * Math.sin(r),
      point.x * Math.sin(r) + point.y * Math.cos(r),
    );
  };
  // Moving or resizing a note keeps the stored number without drift.
  const moved = (point: Point) => p(point.x * 3 + 7.3, point.y * 3 - 11.9);
  expect(mapTextAngle(37.25, moved)).toBe(37.25);
  expect(mapTextAngle(0, moved)).toBe(0);
  expect(mapTextAngle(20, rotate(25))).toBeCloseTo(45, 9);
  expect(mapTextAngle(350, rotate(25))).toBeCloseTo(15, 9);
  // Unlike a box, a note read from the other side is a different note.
  expect(mapTextAngle(20, rotate(180))).toBeCloseTo(200, 9);
  expect(mapTextAngle(0, rotate(90))).toBe(90);
  expect(mapTextAngle(270, rotate(90))).toBe(0);
});

test("the upright direction follows the shown sheet", () => {
  for (const [rotation, view] of Object.entries(frames)) {
    const upright = uprightTextAngle(view.transform);
    expect(upright).toBe(Number(rotation));
    // That PDF direction runs left to right on screen.
    expect(textViewTurn(p(50, 60), upright, onSheet(view))).toBeCloseTo(0, 9);
  }
  // A larger zoom changes no direction.
  expect(uprightTextAngle([2.5, 0, 0, -2.5, 0, 1000])).toBe(0);
  expect(uprightTextAngle([0, 1.75, 1.75, 0, 0, 0])).toBe(90);
  // A note without an angle that is not turned still stores none.
  const still = (point: Point) => p(point.x + 4, point.y - 9);
  for (const view of Object.values(frames)) {
    expect(turnedTextAngle(undefined, still, view.transform)).toBeUndefined();
    expect(
      turnedTextAngle(uprightTextAngle(view.transform), still, view.transform),
    ).toBeUndefined();
  }
});

test("a note turns with the selection and keeps its anchor on the turned position", () => {
  const turned = turn(project(note), 30).markups[0];
  // 30° clockwise on an upright sheet is 30° back from PDF X.
  expect(turned.textAngle).toBeCloseTo(330, 9);
  expect(shownTurn(turned, frame)).toBeCloseTo(30, 9);
  // A lone note turns about its own anchor.
  expect(turned.points[0].x).toBeCloseTo(120, 9);
  expect(turned.points[0].y).toBeCloseTo(250, 9);
  expect(turned.text).toBe(note.text);
  expect(turned.width).toBe(note.width);

  // With other markup the anchor travels round the shared center.
  const both = turn(project(note, rectangle), 90).markups;
  expect(both[0].textAngle).toBe(270);
  expect(both[0].points[0]).not.toEqual(note.points[0]);
  expect(hasTextAngle(both[1])).toBe(false);

  // Turning back, or all the way round, leaves a note with no angle.
  const back = turn(project(turned), -30).markups[0];
  expect(back.textAngle).toBeUndefined();
  // Nothing of the turn is written to a saved project.
  expect(Object.keys(JSON.parse(JSON.stringify(back))).sort()).toEqual(
    Object.keys(note).sort(),
  );
  let round = project(note);
  for (let i = 0; i < 4; i++) {
    round = turn(round, 90);
    expect(round.markups[0].textAngle).toBe([270, 180, 90, undefined][i]);
  }
  expect(round.markups[0].points[0]).toEqual(note.points[0]);
});

test("resizing or moving keeps the direction and adds none", () => {
  const resized = turn(project(note, rectangle), 0, 2).markups[0];
  expect(hasTextAngle(resized)).toBe(false);
  expect(resized.points[0]).not.toEqual(note.points[0]);

  const leaning: Markup = { ...note, textAngle: 37.25 };
  const larger = turn(project(leaning, rectangle), 0, 2.5).markups[0];
  expect(larger.textAngle).toBe(37.25);
  const moved = mapMarkupPoints(leaning, (point) =>
    p(point.x + 18, point.y - 7),
  );
  expect(moved.textAngle).toBe(37.25);
  expect(moved.points).toEqual([p(138, 243)]);
  // An upright note gains no angle from the shared point mapper.
  expect(
    mapMarkupPoints(note, (point) => p(-point.y, point.x)),
  ).not.toHaveProperty("textAngle");
});

test("a turn reads the same on every sheet rotation", () => {
  for (const view of Object.values(frames)) {
    const upright = project(note);
    expect(shownTurn(upright.markups[0], view)).toBe(0);
    const once = turn(upright, 20, 1, view);
    expect(shownTurn(once.markups[0], view)).toBeCloseTo(20, 9);
    const twice = turn(once, 100, 1.5, view);
    expect(shownTurn(twice.markups[0], view)).toBeCloseTo(120, 9);
    expect(turn(twice, -120, 1, view).markups[0].textAngle).toBeUndefined();
  }
});

test("a text angle belongs only to a point Text note", () => {
  expect(markupSchema.safeParse({ ...note, textAngle: 0 }).success).toBe(true);
  expect(markupSchema.safeParse({ ...note, textAngle: 359.5 }).success).toBe(
    true,
  );
  for (const textAngle of [-1, 360, Number.NaN, Infinity])
    expect(markupSchema.safeParse({ ...note, textAngle }).success).toBe(false);
  const refused = markupSchema.safeParse({ ...rectangle, textAngle: 30 });
  expect(refused.success).toBe(false);
  expect(JSON.stringify(refused.error?.issues)).toContain(
    "A text angle belongs only to a point Text note.",
  );
});

test("turned notes need the newest project, clipboard and tool library formats", () => {
  const turned = turn(project(note, rectangle), 30);
  const parsed = projectSchema.parse(turned);
  expect(parsed.version).toBe(25);
  expect(parsed.markups[0].textAngle).toBeCloseTo(330, 9);
  const older = projectSchema.safeParse({ ...turned, version: 24 });
  expect(older.success).toBe(false);
  expect(JSON.stringify(older.error?.issues)).toContain(
    "Turned text notes require project format 25.",
  );
  // The older format still opens upright notes and turned boxes.
  const upright = { ...turned.markups[0], textAngle: undefined };
  const migrated = projectSchema.parse({
    ...turned,
    version: 24,
    markups: [upright, turned.markups[1]],
  });
  expect(migrated.version).toBe(25);
  expect(migrated.markups[1].boxAngle).toBe(turned.markups[1].boxAngle);

  const content = copyMarkups(turned, turned.markups, frame);
  const clipboard = JSON.parse(content);
  expect(clipboard.version).toBe(17);
  const pasted = pasteMarkups(content, frame, 1).markups;
  expect(pasted).toHaveLength(2);
  // The pasted note reads at the same turn on the sheet it lands on.
  expect(shownTurn(pasted[0], frame)).toBeCloseTo(30, 9);
  expect(
    shownTurn(pasteMarkups(content, frames[90], 1).markups[0], frames[90]),
  ).toBeCloseTo(30, 9);
  expect(() =>
    pasteMarkups(JSON.stringify({ ...clipboard, version: 16 }), frame, 0),
  ).toThrow(/invalid/);
  const plain = JSON.parse(copyMarkups(turned, [note, rectangle], frame));
  expect(
    pasteMarkups(JSON.stringify({ ...plain, version: 16 }), frame, 0).markups,
  ).toHaveLength(2);

  const library = emptyToolLibrary();
  library.sets[0].tools = [saveTool("Turned", turned, turned.markups, frame)];
  const stored = parseToolLibrary(JSON.stringify(library));
  expect(stored.version).toBe(16);
  expect(hasTextAngle(stored.sets[0].tools[0].markups[0])).toBe(true);
  expect(() =>
    parseToolLibrary(JSON.stringify({ ...library, version: 15 })),
  ).toThrow();
  const square = emptyToolLibrary();
  square.sets[0].tools = [saveTool("Upright", turned, [note], frame)];
  expect(
    parseToolLibrary(JSON.stringify({ ...square, version: 15 })).sets[0].tools,
  ).toHaveLength(1);
});

test("bound annotation metadata carries a turned note and older metadata refuses it", async () => {
  const turned = turn(project(note), 30).markups[0];
  const build = async (markup: Markup, version?: number) => {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([600, 400]);
    const dict = pdf.context.obj({
      Type: "Annot",
      Subtype: "Stamp",
      Rect: [0, 0, 40, 40],
    });
    page.node.addAnnot(pdf.context.register(dict));
    await setAnnotationMetadata(dict, pdf.context, markup, undefined);
    const key = PDFName.of("OpenPlan");
    const metadata = JSON.parse(dict.lookup(key, PDFHexString).decodeText());
    if (version)
      dict.set(
        key,
        PDFHexString.fromText(JSON.stringify({ ...metadata, version })),
      );
    return {
      metadata,
      imported: await inspectAnnotations(await pdf.save(), "notes.pdf"),
    };
  };
  const current = await build(turned);
  expect(current.metadata.version).toBe(18);
  expect(current.imported.coverage.editable).toBe(1);
  expect(current.imported.project.markups[0].textAngle).toBe(turned.textAngle);
  expect(current.imported.project.markups[0].points).toEqual(turned.points);

  expect((await build(turned, 17)).imported.coverage.editable).toBe(0);
  expect((await build(note, 17)).imported.coverage.editable).toBe(1);
});
