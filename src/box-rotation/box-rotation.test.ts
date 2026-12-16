import { readFileSync } from "node:fs";
import { PDFDocument, PDFHexString, PDFName } from "pdf-lib";
import { expect, test } from "vitest";
import { inspectAnnotations, setAnnotationMetadata } from "../annotation-data";
import { resolveBoxedText, resolveRectangleFrame } from "../callout/geometry";
import { copyMarkups, pasteMarkups, type Frame } from "../markup-editing";
import { transformMarkups } from "../markup-transform/transform";
import {
  emptyProject,
  mapMarkupPoints,
  markupGeometryPoints,
  markupSchema,
  projectSchema,
  type Markup,
  type Point,
  type Project,
} from "../model";
import { emptyToolLibrary, parseToolLibrary, saveTool } from "../tool-library";
import {
  boxCorners,
  hasBoxRotation,
  mapBoxAngle,
  normalizeBoxAngle,
  turnedBoxView,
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
const rectangle: Markup = {
  ...common,
  id: "rectangle",
  kind: "rectangle",
  points: [p(100, 100), p(160, 140)],
};
const textBox: Markup = {
  ...common,
  id: "text box",
  kind: "text-box",
  text: "Note",
  textBox: { fontSize: 12, alignment: "left" },
  points: [p(200, 300), p(260, 300), p(200, 270)],
};
const callout: Markup = {
  ...common,
  id: "callout",
  kind: "callout",
  text: "Check",
  callout: { fontSize: 12, alignment: "left" },
  points: [p(10, 55), p(34, 80), p(158, 80), p(34, 24)],
};
// An upright 600 × 400 sheet.
const frame: Frame = {
  transform: [1, 0, 0, -1, 0, 400],
  width: 600,
  height: 400,
};
function project(...markups: Markup[]): Project {
  return { ...emptyProject("plan.pdf"), markups };
}
const turn = (current: Project, rotation: number, scale = 1) =>
  transformMarkups(current, current.markups, frame, {
    scale,
    rotation,
    anchor: "center",
  });
const length = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
function expectRightAngles(corners: Point[]) {
  expect(corners).toHaveLength(4);
  corners.forEach((corner, i) => {
    const before = corners[(i + 3) % 4],
      after = corners[(i + 1) % 4];
    expect(
      (before.x - corner.x) * (after.x - corner.x) +
        (before.y - corner.y) * (after.y - corner.y),
    ).toBeCloseTo(0, 6);
  });
}

test("a stored box angle repeats every quarter turn and a square box stores none", () => {
  expect(normalizeBoxAngle(0)).toBeUndefined();
  expect(normalizeBoxAngle(90)).toBeUndefined();
  expect(normalizeBoxAngle(-270)).toBeUndefined();
  expect(normalizeBoxAngle(89.9999999999)).toBeUndefined();
  expect(normalizeBoxAngle(30)).toBe(30);
  expect(normalizeBoxAngle(120)).toBeCloseTo(30, 12);
  expect(normalizeBoxAngle(-30)).toBeCloseTo(60, 12);

  const rotate = (degrees: number) => (point: Point) => {
    const r = (degrees * Math.PI) / 180;
    return p(
      point.x * Math.cos(r) - point.y * Math.sin(r),
      point.x * Math.sin(r) + point.y * Math.cos(r),
    );
  };
  // Moving or resizing a box keeps the stored number without drift.
  const moved = (point: Point) => p(point.x * 3 + 7.3, point.y * 3 - 11.9);
  expect(mapBoxAngle(37.25, moved)).toBe(37.25);
  expect(mapBoxAngle(undefined, moved)).toBeUndefined();
  expect(mapBoxAngle(37.25, rotate(90))).toBe(37.25);
  expect(mapBoxAngle(undefined, rotate(90))).toBeUndefined();
  expect(mapBoxAngle(undefined, rotate(20))).toBeCloseTo(20, 9);
  expect(mapBoxAngle(20, rotate(25))).toBeCloseTo(45, 9);
  expect(mapBoxAngle(20, rotate(-20))).toBeUndefined();
  expect(mapBoxAngle(70, rotate(40))).toBeCloseTo(20, 9);
});

test("the corners of a turned box are right angled about the stored diagonal", () => {
  const points = [p(100, 100), p(160, 140)];
  expect(boxCorners(points)).toEqual([
    p(100, 100),
    p(160, 100),
    p(160, 140),
    p(100, 140),
  ]);
  for (const angle of [10, 33.7, 45, 80]) {
    const corners = boxCorners(points, angle);
    expect(corners[0]).toBe(points[0]);
    expect(corners[2]).toBe(points[1]);
    expectRightAngles(corners);
    // The first side lies along the stored angle.
    const side = Math.atan2(
      corners[1].y - corners[0].y,
      corners[1].x - corners[0].x,
    );
    expect(Math.tan(side)).toBeCloseTo(Math.tan((angle * Math.PI) / 180), 9);
  }

  // The view draws an upright rectangle of the same size, placed without a
  // mirror on a sheet whose Y axis points down.
  const shown = (point: Point) => p(point.x * 2, 800 - point.y * 2);
  const corners = boxCorners(points, 30);
  const view = turnedBoxView(points, 30, shown);
  const sides = [
    length(corners[0], corners[1]) * 2,
    length(corners[0], corners[3]) * 2,
  ].sort((a, b) => a - b);
  expect([view.width, view.height].sort((a, b) => a - b)[0]).toBeCloseTo(
    sides[0],
    9,
  );
  expect([view.width, view.height].sort((a, b) => a - b)[1]).toBeCloseTo(
    sides[1],
    9,
  );
  const [a, b, c, d] = view.transform!.slice(7, -1).split(" ").map(Number);
  expect(a * d - b * c).toBeCloseTo(1, 12);
  expect(turnedBoxView([points[0], points[0]], 30, shown).transform).toBe(
    undefined,
  );
});

test("only two-corner boxes store an angle and bounds use the turned corners", () => {
  for (const kind of ["rectangle", "ellipse", "cloud", "highlight"] as const)
    expect(
      markupSchema.safeParse({ ...rectangle, kind, boxAngle: 30 }).success,
    ).toBe(true);
  for (const boxAngle of [0, 90, -10, 120, NaN])
    expect(markupSchema.safeParse({ ...rectangle, boxAngle }).success).toBe(
      false,
    );
  for (const kind of ["line", "arrow", "length", "text-box"] as const)
    expect(
      markupSchema.safeParse({
        ...(kind === "text-box" ? textBox : rectangle),
        kind,
        boxAngle: 30,
      }).success,
    ).toBe(false);

  const turned = { ...rectangle, boxAngle: 30 };
  const corners = markupGeometryPoints(turned);
  expectRightAngles(corners);
  expect(markupGeometryPoints(rectangle)).not.toHaveLength(4);
  expect(hasBoxRotation(turned)).toBe(true);
  expect(hasBoxRotation(rectangle)).toBe(false);
  expect(hasBoxRotation(textBox)).toBe(false);
  expect(hasBoxRotation(callout)).toBe(false);
});

test("free rotation turns every box kind, keeps its size and comes back square", () => {
  const before = project(rectangle, textBox, callout);
  const turned = turn(before, 30);
  const [box, note, leader] = turned.markups;

  // 30° clockwise on the sheet leaves the sides 60° from PDF X.
  expect(box.boxAngle).toBeCloseTo(60, 9);
  expect(box.width).toBe(2);
  const sides = (corners: Point[]) =>
    [length(corners[0], corners[1]), length(corners[1], corners[2])].sort(
      (a, b) => a - b,
    );
  const boxSides = sides(markupGeometryPoints(box));
  expect(boxSides[0]).toBeCloseTo(40, 9);
  expect(boxSides[1]).toBeCloseTo(60, 9);

  const noteFrame = resolveRectangleFrame(note.points);
  if (!noteFrame.ok) throw new Error(noteFrame.message);
  expect(noteFrame.axis).toBeUndefined();
  expect(noteFrame.width).toBeCloseTo(60, 9);
  expect(noteFrame.height).toBeCloseTo(30, 9);
  expectRightAngles(noteFrame.corners);
  expect(note.textBox).toEqual(textBox.textBox);
  expect(note.text).toBe("Note");
  expect(hasBoxRotation(note)).toBe(true);

  const geometry = resolveBoxedText("callout", leader.points);
  if (!geometry.ok) throw new Error(geometry.message);
  expect(geometry.box.axis).toBeUndefined();
  expect(geometry.box.width).toBeCloseTo(124, 9);
  expect(geometry.box.height).toBeCloseTo(56, 9);
  // The leader still meets the turned box on its outline.
  const attach = geometry.leader!.attach;
  const local = {
    x:
      (attach.x - leader.points[1].x) * geometry.box.across.x +
      (attach.y - leader.points[1].y) * geometry.box.across.y,
    y:
      (attach.x - leader.points[1].x) * geometry.box.down.x +
      (attach.y - leader.points[1].y) * geometry.box.down.y,
  };
  expect(local.x).toBeGreaterThan(-1e-6);
  expect(local.x).toBeLessThan(124 + 1e-6);
  expect(local.y).toBeGreaterThan(-1e-6);
  expect(local.y).toBeLessThan(56 + 1e-6);
  expect(
    [local.x, 124 - local.x, local.y, 56 - local.y].some(
      (gap) => Math.abs(gap) < 1e-6,
    ),
  ).toBe(true);
  expect(hasBoxRotation(leader)).toBe(true);
  expect(projectSchema.safeParse(turned).success).toBe(true);

  // Resizing keeps the turn exactly.
  const larger = turn(turned, 0, 2);
  expect(larger.markups[0].boxAngle).toBe(box.boxAngle);
  expect(sides(markupGeometryPoints(larger.markups[0]))[1]).toBeCloseTo(120, 9);

  // Turning back stores a square box again.
  const back = turn(turned, -30);
  expect(back.markups[0].boxAngle).toBeUndefined();
  expect(back.markups.some(hasBoxRotation)).toBe(false);
  // The three-corner frames are exactly square again, not just nearly.
  expect(back.markups[1].points[0].y).toBe(back.markups[1].points[1].y);
  expect(back.markups[1].points[0].x).toBe(back.markups[1].points[2].x);
  expect(projectSchema.safeParse({ ...back, version: 23 }).success).toBe(true);
  // The turned selection has other shown bounds, so its middle has moved.
  // Every point comes back by that one shift.
  const shift = p(
    back.markups[0].points[0].x - rectangle.points[0].x,
    back.markups[0].points[0].y - rectangle.points[0].y,
  );
  before.markups.forEach((original, index) =>
    original.points.forEach((point, i) => {
      expect(back.markups[index].points[i].x - shift.x).toBeCloseTo(point.x, 9);
      expect(back.markups[index].points[i].y - shift.y).toBeCloseTo(point.y, 9);
    }),
  );
  // Three 30° turns make a quarter turn, which also stores no angle.
  let stepped = before;
  for (let step = 0; step < 3; step++) stepped = turn(stepped, 30);
  expect(stepped.markups[0].boxAngle).toBeUndefined();
});

test("moving a turned box keeps its angle and points together", () => {
  const turned: Markup = { ...rectangle, boxAngle: 37.25 };
  const moved = mapMarkupPoints(turned, (point) =>
    p(point.x + 12.5, point.y - 3.25),
  );
  expect(moved.boxAngle).toBe(37.25);
  expect(moved.points).toEqual([p(112.5, 96.75), p(172.5, 136.75)]);
  expect(mapMarkupPoints(rectangle, (point) => point)).not.toHaveProperty(
    "boxAngle",
  );
});

test("rotated boxes need project format 24, clipboard 16 and tool library 15", () => {
  const turned = turn(project(rectangle, textBox, callout), 30);
  const parsed = projectSchema.parse(turned);
  expect(parsed.version).toBe(25);
  expect(parsed.markups[0].boxAngle).toBeCloseTo(60, 9);
  // The format that introduced rotated boxes still opens with them.
  expect(
    projectSchema
      .parse({ ...turned, version: 24 })
      .markups.every(hasBoxRotation),
  ).toBe(true);
  // Each rotated kind alone is refused by the older project format.
  for (const markup of turned.markups) {
    const older = projectSchema.safeParse({
      ...turned,
      version: 23,
      markups: [markup],
    });
    expect(older.success).toBe(false);
    expect(JSON.stringify(older.error?.issues)).toContain(
      "Rotated boxes require project format 24.",
    );
  }
  // A square project of the older format still opens and is brought forward.
  const migrated = projectSchema.parse({
    ...project(rectangle, textBox, callout),
    version: 23,
  });
  expect(migrated.version).toBe(25);
  expect(migrated.markups.map((m) => m.points)).toEqual(
    [rectangle, textBox, callout].map((m) => m.points),
  );

  const content = copyMarkups(turned, turned.markups, frame);
  // The desktop clipboard writer keeps its own list of versions it accepts.
  const native = readFileSync("electron/main.cjs", "utf8").match(
    /"openplan-markups"[\s\S]*?!\[([\d,\s]+)\]\s*\.includes/,
  )!;
  expect(native[1].split(",").map(Number)).toContain(
    JSON.parse(content).version,
  );
  const clipboard = JSON.parse(content);
  expect(clipboard.version).toBe(17);
  expect(
    pasteMarkups(JSON.stringify({ ...clipboard, version: 16 }), frame, 0)
      .markups,
  ).toHaveLength(3);
  const pasted = pasteMarkups(content, frame, 1).markups;
  expect(pasted).toHaveLength(3);
  expect(pasted[0].boxAngle).toBeCloseTo(60, 9);
  expect(pasted.every(hasBoxRotation)).toBe(true);
  expect(() =>
    pasteMarkups(JSON.stringify({ ...clipboard, version: 15 }), frame, 0),
  ).toThrow(/invalid/);
  const square = JSON.parse(copyMarkups(turned, [rectangle, textBox], frame));
  expect(
    pasteMarkups(JSON.stringify({ ...square, version: 15 }), frame, 0).markups,
  ).toHaveLength(2);

  const library = emptyToolLibrary();
  library.sets[0].tools = [saveTool("Turned", turned, turned.markups, frame)];
  const stored = parseToolLibrary(JSON.stringify(library));
  expect(stored.version).toBe(16);
  expect(
    parseToolLibrary(JSON.stringify({ ...library, version: 15 })).sets[0]
      .tools[0].markups,
  ).toHaveLength(3);
  expect(stored.sets[0].tools[0].markups.every(hasBoxRotation)).toBe(true);
  expect(() =>
    parseToolLibrary(JSON.stringify({ ...library, version: 14 })),
  ).toThrow();
  const plain = emptyToolLibrary();
  plain.sets[0].tools = [
    saveTool("Square", turned, [rectangle, textBox], frame),
  ];
  expect(
    parseToolLibrary(JSON.stringify({ ...plain, version: 14 })).sets[0].tools,
  ).toHaveLength(1);
});

test("bound annotation metadata carries a turned box and older metadata refuses it", async () => {
  const turned = turn(project(rectangle), 30).markups[0];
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
      imported: await inspectAnnotations(await pdf.save(), "boxes.pdf"),
    };
  };
  const current = await build(turned);
  expect(current.metadata.version).toBe(18);
  expect((await build(turned, 17)).imported.coverage.editable).toBe(1);
  expect(current.imported.coverage.editable).toBe(1);
  expect(current.imported.project.markups[0].boxAngle).toBeCloseTo(60, 9);
  expect(current.imported.project.markups[0].points).toEqual(turned.points);

  expect((await build(turned, 16)).imported.coverage.editable).toBe(0);
  expect((await build(rectangle, 16)).imported.coverage.editable).toBe(1);
});
