import { expect, test } from "vitest";
import type { Markup, Point } from "../model";
import {
  nearestMarkupSnap,
  projectSnapTargets,
  snapsDrawingTool,
  type SnapFrame,
} from "./markup-snapping";

const p = (x: number, y: number): Point => ({ x, y });
function mark(id: string, kind: Markup["kind"], points: Point[]): Markup {
  return {
    id,
    kind,
    points,
    page: 0,
    color: "#b12d31",
    width: 2,
    layer: "General",
    author: "Reviewer",
    text: "",
    status: "Open",
    created: "",
    depthMeters: 0,
  };
}
const square = (left: number, top: number, width: number, height: number) => [
  p(left, top),
  p(left + width, top),
  p(left + width, top + height),
  p(left, top + height),
];
const targets = (markups: Markup[]) =>
  projectSnapTargets(markups, (point) => point, 100, 100);

test("uses visible endpoints and geometric segment midpoints without invented feature points", () => {
  const authored = targets([
    mark("rect", "rectangle", [p(2, 2), p(10, 10)]),
    mark("degenerate", "rectangle", [p(5, 11), p(5, 15)]),
    mark("empty-highlight", "highlight", [p(6, 11), p(9, 11)]),
    mark("ellipse", "ellipse", [p(35, 35), p(45, 45)]),
    mark("pen", "pen", [p(50, 50), p(52, 53), p(54, 50)]),
    mark("text", "text", [p(55, 55)]),
    { ...mark("transparent", "line", [p(17, 17), p(19, 19)]), opacity: 0 },
    {
      ...mark("arc", "polyline", [p(60, 60), p(68, 60), p(70, 62)]),
      segmentArcs: { 0: { midpoint: p(64, 64), halfSweep: Math.PI / 2 } },
    },
    {
      ...mark("wall", "wall-area", [p(80, 80), p(88, 80), p(88, 88)]),
      wall: { closed: true, heightMeters: 1, openings: [] },
    },
  ]);
  const byMark = (id: string) =>
    authored.filter((target) => target.markupId === id);
  expect(byMark("rect")).toHaveLength(8);
  expect(byMark("rect")).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ kind: "endpoint", point: p(2, 10) }),
      expect.objectContaining({ kind: "midpoint", point: p(6, 2) }),
    ]),
  );
  expect(
    byMark("rect").some(({ point }) => point.x === 6 && point.y === 6),
  ).toBe(false);
  for (const id of [
    "degenerate",
    "empty-highlight",
    "ellipse",
    "text",
    "transparent",
  ])
    expect(byMark(id)).toHaveLength(0);
  expect(byMark("pen").map(({ point }) => point)).toEqual([
    p(50, 50),
    p(54, 50),
  ]);
  expect(
    byMark("arc")
      .filter(({ kind }) => kind === "midpoint")
      .map(({ point }) => point),
  ).toEqual([p(64, 64), p(69, 61)]);
  expect(
    byMark("wall")
      .filter(({ kind }) => kind === "midpoint")
      .map(({ point }) => point),
  ).toContainEqual(p(84, 84));
  expect(snapsDrawingTool("pen")).toBe(false);
  expect(snapsDrawingTool("polyline")).toBe(true);
  expect(snapsDrawingTool("ellipse")).toBe(true);
});

test("filters authored cutter features through the displayed material boundary", () => {
  const area = mark("partial", "area", square(20, 20, 12, 12));
  const partial = { ...area, cutouts: [square(19, 19, 8, 14)] };
  const empty = {
    ...area,
    id: "entirely removed",
    cutouts: [
      {
        kind: "ellipse" as const,
        center: p(26, 26),
        axisA: p(46, 26),
        axisB: p(26, 46),
      },
    ],
  };
  const onScreen = targets([partial, empty]);
  expect(onScreen.every((target) => target.markupId === "partial")).toBe(true);
  expect(onScreen.map(({ point }) => point)).toEqual([
    p(32, 20),
    p(32, 32),
    p(32, 26),
    p(27, 26),
  ]);
  expect(onScreen.some(({ point }) => point.x === 27 && point.y === 20)).toBe(
    false,
  );
  const ellipseCut = {
    ...area,
    cutouts: [
      {
        kind: "ellipse" as const,
        center: p(20, 26),
        axisA: p(23, 26),
        axisB: p(20, 29),
      },
    ],
  };
  const afterEllipse = targets([ellipseCut]).map(({ point }) => point);
  expect(afterEllipse).toEqual(
    expect.arrayContaining([p(20, 20), p(32, 32), p(32, 26)]),
  );
  expect(afterEllipse).not.toContainEqual(p(20, 26));
  expect(afterEllipse).not.toContainEqual(p(23, 26));
});

test("picks the nearest visible target in CSS pixels with deterministic ties", () => {
  const frame: SnapFrame = {
    left: 30,
    top: 50,
    scaleX: 2,
    scaleY: 1,
    clip: { left: 30, right: 140, top: 50, bottom: 150 },
  };
  const line = mark("line", "line", [p(0, 10), p(12, 10)]);
  const endpoint = mark("z", "line", [p(6, 14), p(7, 18)]);
  const duplicate = { ...endpoint, id: "a" };
  const clipped = mark("clipped", "line", [p(0, 105), p(12, 105)]);
  const rotated = projectSnapTargets(
    [line, endpoint, duplicate, clipped],
    (point) => p(point.y, point.x),
    100,
    100,
  );
  expect(rotated.every((t) => t.markupId !== "clipped")).toBe(true);
  const source = targets([line, endpoint, duplicate]);
  const nearest = (point: Point, exclusions?: string[]) =>
    nearestMarkupSnap(point, source, frame, exclusions);
  expect(nearest(p(42, 62))).toMatchObject({
    markupId: "a",
    kind: "endpoint",
    point: p(6, 14),
  });
  expect(nearest(p(42, 62), ["a", "z"])).toMatchObject({
    markupId: "line",
    kind: "midpoint",
    point: p(6, 10),
  });
  const edge = targets([mark("edge", "line", [p(10, 50), p(90, 90)])]);
  for (const zoom of [0.5, 2]) {
    const scaled = {
      ...frame,
      scaleX: zoom,
      scaleY: zoom,
      clip: { left: 0, right: 500, top: 0, bottom: 500 },
    };
    const origin = p(frame.left + 10 * zoom, frame.top + 50 * zoom);
    expect(
      nearestMarkupSnap(p(origin.x + 8, origin.y), edge, scaled)?.point,
    ).toEqual(p(10, 50));
    expect(
      nearestMarkupSnap(p(origin.x + 8.1, origin.y), edge, scaled),
    ).toBeNull();
  }
  expect(
    nearestMarkupSnap(p(43, 60), source, {
      ...frame,
      clip: { ...frame.clip, left: 43 },
    }),
  ).toMatchObject({ kind: "midpoint", point: p(6.5, 16) });
  expect(
    nearestMarkupSnap(p(42, 61.25), source, {
      ...frame,
      clip: { ...frame.clip, top: 61, bottom: 61.5 },
    }),
  ).toBeNull();
});
