import { expect, test } from "vitest";
import type { Frame } from "../markup-editing";
import {
  emptyProject,
  measurement,
  ratioScale,
  type Markup,
  type Point,
  type Project,
} from "../model";
import { transformMarkups, transformRefusal } from "./transform";

const base: Markup = {
  id: "length",
  page: 0,
  kind: "length",
  points: [
    { x: 40, y: 60 },
    { x: 80, y: 90 },
  ],
  color: "#123456",
  width: 2,
  text: "",
  author: "Reviewer",
  status: "Open",
  layer: "Review",
  created: "",
  depthMeters: 2,
};
const rectangle: Markup = {
  ...base,
  id: "rectangle",
  kind: "rectangle",
  points: [
    { x: 100, y: 100 },
    { x: 160, y: 140 },
  ],
};
// An upright sheet and a sheet shown a quarter turn round at double size.
const frames: Frame[] = [
  { transform: [1, 0, 0, -1, -20, 430], width: 600, height: 400 },
  { transform: [0, 2, 2, 0, -60, -40], width: 800, height: 1200 },
];
const shown = (frame: Frame, p: Point) => {
  const [a, b, c, d, e, f] = frame.transform;
  return { x: a * p.x + c * p.y + e, y: b * p.x + d * p.y + f };
};
const bounds = (frame: Frame, marks: Markup[]) => {
  const points = marks.flatMap((m) => m.points.map((p) => shown(frame, p)));
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  };
};
function project(...markups: Markup[]): Project {
  return {
    ...emptyProject("plan.pdf"),
    scales: { 0: ratioScale(48, "ft") },
    markups,
  };
}

test("resizes a selection together about each fixed point of its shown bounds", () => {
  const before = project(base, rectangle, { ...base, id: "left alone" });
  const selected = before.markups.slice(0, 2);
  for (const frame of frames) {
    const was = bounds(frame, selected);
    for (const [anchor, x, y] of [
      ["center", 0.5, 0.5],
      ["top-left", 0, 0],
      ["top-right", 1, 0],
      ["bottom-left", 0, 1],
      ["bottom-right", 1, 1],
    ] as const) {
      const after = transformMarkups(before, selected, frame, {
        scale: 1.5,
        rotation: 0,
        anchor,
      });
      const now = bounds(frame, after.markups.slice(0, 2));
      expect(now.right - now.left).toBeCloseTo((was.right - was.left) * 1.5, 9);
      expect(now.bottom - now.top).toBeCloseTo((was.bottom - was.top) * 1.5, 9);
      expect(now.left + (now.right - now.left) * x).toBeCloseTo(
        was.left + (was.right - was.left) * x,
        9,
      );
      expect(now.top + (now.bottom - now.top) * y).toBeCloseTo(
        was.top + (was.bottom - was.top) * y,
        9,
      );
      expect(after.markups[2]).toBe(before.markups[2]);
      expect(after.markups[0]).toMatchObject({ id: "length", width: 2 });
      // The measured length follows the new geometry at the same page scale.
      expect(measurement(after.markups[0], after.scales[0])!.value).toBeCloseTo(
        measurement(base, before.scales[0])!.value * 1.5,
        9,
      );
    }
  }
});

test("turns a selection clockwise as the sheet is shown", () => {
  const line: Markup = {
    ...base,
    kind: "line",
    points: [
      { x: 100, y: 100 },
      { x: 140, y: 100 },
    ],
  };
  for (const frame of frames) {
    const [start, end] = line.points.map((p) => shown(frame, p));
    const middle = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
    const turned = transformMarkups(project(line), [line], frame, {
      scale: 1,
      rotation: 30,
      anchor: "center",
    }).markups[0];
    const [a, b] = turned.points.map((p) => shown(frame, p));
    expect((a.x + b.x) / 2).toBeCloseTo(middle.x, 9);
    expect((a.y + b.y) / 2).toBeCloseTo(middle.y, 9);
    expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeCloseTo(
      Math.hypot(end.x - start.x, end.y - start.y),
      9,
    );
    // Screen Y points down, so a clockwise turn adds to the screen angle.
    const angle = (from: Point, to: Point) =>
      (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI;
    const change = angle(a, b) - angle(start, end);
    expect(((change % 360) + 360) % 360).toBeCloseTo(30, 9);
  }
});

test("quarter turns keep boxes exactly square and four of them restore the selection", () => {
  const box: Markup = {
    ...base,
    id: "text box",
    kind: "text-box",
    text: "Note",
    textBox: { fontSize: 12, alignment: "left" },
    points: [
      { x: 200.3, y: 300.7 },
      { x: 260.9, y: 300.7 },
      { x: 200.3, y: 270.1 },
    ],
  };
  for (const frame of frames) {
    let current = project(rectangle, box);
    for (let turn = 1; turn <= 4; turn++) {
      current = transformMarkups(current, current.markups, frame, {
        scale: 1,
        rotation: 90,
        anchor: "center",
      });
      const [top, right, bottom] = current.markups[1].points;
      // The stored frame stays axis aligned without a rounding tolerance.
      expect(
        (top.y === right.y && top.x === bottom.x) ||
          (top.x === right.x && top.y === bottom.y),
      ).toBe(true);
      expect(current.markups[1].textBox).toEqual(box.textBox);
    }
    for (const [index, original] of [rectangle, box].entries())
      current.markups[index].points.forEach((p, i) => {
        expect(p.x).toBeCloseTo(original.points[i].x, 9);
        expect(p.y).toBeCloseTo(original.points[i].y, 9);
      });
  }
});

test("moves arc controls and custom caption offsets with the markup", () => {
  const curved: Markup = {
    ...base,
    kind: "polyline",
    points: [
      { x: 100, y: 100 },
      { x: 200, y: 100 },
      { x: 200, y: 160 },
    ],
    segmentArcs: {
      0: { midpoint: { x: 150, y: 150 }, halfSweep: Math.PI / 4 },
    },
    captionPlacements: {
      total: { offset: { x: 10, y: 0 }, rotation: 0, alignment: "middle" },
    },
  };
  const before = project(curved);
  const after = transformMarkups(before, [curved], frames[0], {
    scale: 2,
    rotation: 0,
    anchor: "top-left",
  }).markups[0];
  expect(after.segmentArcs![0].halfSweep).toBe(Math.PI / 4);
  // Every control keeps its place relative to the first vertex, doubled.
  const relative = (m: Markup, p: Point) => ({
    x: p.x - m.points[0].x,
    y: p.y - m.points[0].y,
  });
  const was = relative(curved, curved.segmentArcs![0].midpoint);
  const now = relative(after, after.segmentArcs![0].midpoint);
  expect(now.x).toBeCloseTo(was.x * 2, 9);
  expect(now.y).toBeCloseTo(was.y * 2, 9);
  expect(after.captionPlacements!.total!.offset.x).toBeCloseTo(20, 9);
  expect(after.captionPlacements!.total!.offset.y).toBeCloseTo(0, 9);
  expect(measurement(after, before.scales[0])!.value).toBeCloseTo(
    measurement(curved, before.scales[0])!.value * 2,
    6,
  );
});

test("refuses changes the stored geometry cannot hold and leaves the project alone", () => {
  const before = project(base, rectangle);
  const free = { scale: 1, rotation: 30, anchor: "center" } as const;
  expect(transformRefusal([base], free)).toBeUndefined();
  expect(transformRefusal([base, rectangle], free)).toMatch(/90° steps/);
  expect(() =>
    transformMarkups(before, before.markups, frames[0], free),
  ).toThrow(/Rectangle markup stays square/);
  expect(
    transformRefusal([{ ...base, kind: "text-highlight" }], {
      scale: 2,
      rotation: 0,
    }),
  ).toMatch(/follow PDF text/);
  for (const scale of [0, -1, 0.001, 101, NaN])
    expect(transformRefusal([base], { scale, rotation: 0 })).toMatch(/size/);
  for (const rotation of [NaN, 361, Infinity])
    expect(transformRefusal([base], { scale: 1, rotation })).toMatch(
      /rotation/,
    );
  expect(transformRefusal([], { scale: 1, rotation: 0 })).toMatch(/Select/);
  // No change returns the same project so it adds nothing to Undo.
  expect(
    transformMarkups(before, before.markups, frames[0], {
      scale: 1,
      rotation: 360,
      anchor: "center",
    }),
  ).toBe(before);
});
