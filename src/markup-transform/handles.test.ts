import { expect, test } from "vitest";
import type { Frame } from "../markup-editing";
import type { Markup, Point } from "../model";
import {
  dragTransform,
  frameGeometry,
  frameMargin,
  rotateStem,
  rotationStep,
  transformFrame,
  transformedOutline,
} from "./handles";
import {
  displayedBounds,
  maximumTransformScale,
  minimumTransformScale,
  transformUpdates,
} from "./transform";

const line: Markup = {
  id: "line",
  page: 0,
  kind: "line",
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
  ...line,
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

test("offers a frame only for a selection that can be resized and turned", () => {
  const [frame] = frames;
  expect(transformFrame([], frame)).toBeUndefined();
  expect(
    transformFrame([{ ...line, kind: "text-highlight" }], frame),
  ).toBeUndefined();
  // One point has no size to change.
  expect(
    transformFrame(
      [{ ...line, kind: "text", points: [line.points[0]] }],
      frame,
    ),
  ).toBeUndefined();
  expect(transformFrame([line], frame)).toEqual({
    bounds: displayedBounds([line], frame),
  });
  expect(transformFrame([line, rectangle], frame)).toEqual({
    bounds: displayedBounds([line, rectangle], frame),
  });
  // A level line has no height, but its length can still change.
  const level = { ...line, points: [line.points[0], { x: 90, y: 60 }] };
  expect(transformFrame([level], frame)).toBeDefined();
});

test("draws the frame clear of the selection and keeps the rotation handle on the sheet", () => {
  const bounds = { left: 100, right: 200, top: 80, bottom: 120 };
  for (const zoom of [0.5, 1, 4]) {
    const margin = frameMargin / zoom;
    const { outline, corners, rotate } = frameGeometry(bounds, zoom);
    expect(outline).toEqual({
      left: 100 - margin,
      right: 200 + margin,
      top: 80 - margin,
      bottom: 120 + margin,
    });
    expect(corners.map((c) => c.name)).toEqual([
      "top-left",
      "top-right",
      "bottom-right",
      "bottom-left",
    ]);
    expect(corners[2].point).toEqual({ x: 200 + margin, y: 120 + margin });
    expect(rotate.to).toEqual({ x: 150, y: 80 - margin - rotateStem / zoom });
  }
  const top = frameGeometry({ ...bounds, top: 5, bottom: 40 }, 1);
  expect(top.rotate.to).toEqual({
    x: 150,
    y: 40 + frameMargin + rotateStem,
  });
});

test("a corner drag resizes about the opposite corner of the shown bounds", () => {
  for (const frame of frames) {
    const marks = [line, rectangle];
    const bounds = displayedBounds(marks, frame);
    const { corners } = frameGeometry(bounds, 1);
    const fixed = { x: bounds.left, y: bounds.top };
    const start = corners[2].point;
    const at = (factor: number) => ({
      x: fixed.x + (start.x - fixed.x) * factor,
      y: fixed.y + (start.y - fixed.y) * factor,
    });
    const doubled = dragTransform("bottom-right", bounds, start, at(2));
    expect(doubled.anchor).toBe("top-left");
    expect(doubled.rotation).toBe(0);
    expect(doubled.scale).toBeCloseTo(2, 12);
    const updates = transformUpdates(marks, frame, doubled);
    const after = displayedBounds(
      marks.map((m) => ({ ...m, ...updates.get(m.id) })),
      frame,
    );
    expect(after.left).toBeCloseTo(bounds.left, 9);
    expect(after.top).toBeCloseTo(bounds.top, 9);
    expect(after.right - after.left).toBeCloseTo(
      (bounds.right - bounds.left) * 2,
      9,
    );
    expect(after.bottom - after.top).toBeCloseTo(
      (bounds.bottom - bounds.top) * 2,
      9,
    );
    // Movement across the diagonal does not change the size.
    const across = at(2);
    across.x += start.y - fixed.y;
    across.y -= start.x - fixed.x;
    expect(
      dragTransform("bottom-right", bounds, start, across).scale,
    ).toBeCloseTo(2, 12);
    // A drag through the fixed corner stops at the smallest size.
    expect(dragTransform("bottom-right", bounds, start, at(-3)).scale).toBe(
      minimumTransformScale,
    );
    expect(dragTransform("bottom-right", bounds, start, at(1e6)).scale).toBe(
      maximumTransformScale,
    );
    expect(dragTransform("top-left", bounds, start, start).anchor).toBe(
      "bottom-right",
    );
    expect(dragTransform("top-right", bounds, start, start).anchor).toBe(
      "bottom-left",
    );
    expect(dragTransform("bottom-left", bounds, start, start).anchor).toBe(
      "top-right",
    );
  }
});

test("the rotation handle turns clockwise about the center of the shown bounds", () => {
  const bounds = { left: 100, right: 200, top: 80, bottom: 120 };
  const center = { x: 150, y: 100 };
  const at = (degrees: number, radius = 70) => ({
    // Measured clockwise on screen from straight up.
    x: center.x + radius * Math.sin((degrees * Math.PI) / 180),
    y: center.y - radius * Math.cos((degrees * Math.PI) / 180),
  });
  const turn = (to: number, step?: number) =>
    dragTransform("rotate", bounds, at(0), at(to, 31), step);
  expect(turn(0)).toEqual({ scale: 1, rotation: 0, anchor: "center" });
  expect(turn(90).rotation).toBe(90);
  expect(turn(-90).rotation).toBe(-90);
  expect(turn(180).rotation).toBe(180);
  // The shorter way round is reported.
  expect(turn(200).rotation).toBe(-160);
  expect(turn(33.333).rotation).toBe(33.3);
  expect(turn(37, rotationStep).rotation).toBe(30);
  expect(turn(38, rotationStep).rotation).toBe(45);
  expect(turn(-5, rotationStep).rotation).toBe(0);
  expect(Object.is(turn(-5, rotationStep).rotation, 0)).toBe(true);
  // Any step holds the turn to its multiples.
  expect(turn(50, 90).rotation).toBe(90);
  expect(turn(40, 90).rotation).toBe(0);
});

test("the drag outline follows the transformed bounds", () => {
  const bounds = { left: 100, right: 200, top: 80, bottom: 120 };
  expect(
    transformedOutline(bounds, { scale: 2, rotation: 0, anchor: "top-left" }),
  ).toEqual([
    { x: 100, y: 80 },
    { x: 300, y: 80 },
    { x: 300, y: 160 },
    { x: 100, y: 160 },
  ]);
  const turned = transformedOutline(bounds, {
    scale: 1,
    rotation: 90,
    anchor: "center",
  });
  // The top-left corner turns clockwise to the top right of the new outline.
  expect(turned[0]).toEqual({ x: 170, y: 50 });
  expect(turned[2]).toEqual({ x: 130, y: 150 });
});

test("a frame drag changes shown geometry on a turned sheet as on an upright one", () => {
  for (const frame of frames) {
    const bounds = displayedBounds([line], frame);
    const center = {
      x: (bounds.left + bounds.right) / 2,
      y: (bounds.top + bounds.bottom) / 2,
    };
    const transform = dragTransform(
      "rotate",
      bounds,
      { x: center.x, y: center.y - 50 },
      { x: center.x + 50, y: center.y },
    );
    expect(transform.rotation).toBe(90);
    const updates = transformUpdates([line], frame, transform);
    const before = line.points.map((p) => shown(frame, p));
    const after = updates.get("line")!.points!.map((p) => shown(frame, p));
    before.forEach((p, index) => {
      // A quarter turn clockwise on screen maps (x, y) about the center to (-y, x).
      expect(after[index].x).toBeCloseTo(center.x - (p.y - center.y), 9);
      expect(after[index].y).toBeCloseTo(center.y + (p.x - center.x), 9);
    });
  }
});
