import { expect, test } from "vitest";
import type { Frame } from "../markup-editing";
import { emptyProject, transformScale, type Markup } from "../model";
import { emptyToolLibrary, placeTool, saveTool } from "../tool-library";
import { previewToolPlacement } from "./preview";

const frames: Frame[] = [
  { transform: [1, 0, 0, -1, -20, 430], width: 600, height: 400 },
  { transform: [0, 2, 2, 0, -60, -40], width: 800, height: 1200 },
];
function source() {
  const project = emptyProject("tools.pdf");
  project.scales[0] = {
    metersPerPoint: 0.03,
    metersPerPointY: 0.08,
    unit: "m",
    label: "Source axes",
  };
  const m: Markup = {
    id: "a",
    page: 0,
    kind: "length",
    points: [
      { x: 40, y: 60 },
      { x: 80, y: 90 },
    ],
    color: "#123456",
    width: 2,
    text: "Saved text",
    layer: "Review",
    author: "Original author",
    status: "Accepted",
    depthMeters: 0,
    created: "",
  };
  project.markups = [
    m,
    {
      ...m,
      id: "b",
      kind: "rectangle",
      points: [
        { x: 100, y: 100 },
        { x: 160, y: 140 },
      ],
    },
  ];
  return project;
}
// Placement mints identities; everything else must match the placed result.
const shape = (marks: Markup[]) =>
  marks.map(({ id: _id, created: _created, ...rest }) => rest);

test("the pointer preview is exactly what a click at that pointer places", () => {
  const project = source();
  for (const from of frames)
    for (const to of frames) {
      const tool = saveTool("Pair", project, project.markups, from);
      const set = { ...emptyToolLibrary().sets[0], tools: [tool] };
      const target = emptyProject("destination.pdf");
      const untouched = structuredClone(target);
      const pointer = { x: 210.5, y: 96.25 };
      const preview = previewToolPlacement(
        { tool, set },
        target,
        to,
        0,
        pointer,
        { kind: "auto" },
      );
      expect(preview.ok).toBe(true);
      if (!preview.ok) return;
      const placed = placeTool(tool, set, target, to, 0, pointer, {
        kind: "auto",
      });
      expect(preview.markups).toHaveLength(2);
      const a = shape(preview.markups),
        b = shape(placed);
      for (const [i, mark] of a.entries()) {
        expect(mark.kind).toBe(b[i].kind);
        for (const [j, p] of mark.points.entries()) {
          expect(p.x).toBeCloseTo(b[i].points[j].x, 9);
          expect(p.y).toBeCloseTo(b[i].points[j].y, 9);
        }
      }
      // Previewing never edits the project it reads.
      expect(target).toEqual(untouched);
    }
});

test("the preview follows the pointer by the same distance", () => {
  const project = source();
  const frame = frames[0];
  const tool = saveTool("Pair", project, project.markups, frame);
  const set = { ...emptyToolLibrary().sets[0], tools: [tool] };
  const target = emptyProject("destination.pdf");
  const at = (x: number, y: number) => {
    const preview = previewToolPlacement(
      { tool, set },
      target,
      frame,
      0,
      { x, y },
      { kind: "auto" },
    );
    if (!preview.ok) throw new Error(preview.reason);
    return preview.markups;
  };
  const first = at(100, 100),
    second = at(137.5, 82);
  for (const [i, mark] of first.entries())
    for (const [j, p] of mark.points.entries()) {
      expect(second[i].points[j].x - p.x).toBeCloseTo(37.5, 9);
      expect(second[i].points[j].y - p.y).toBeCloseTo(-18, 9);
    }
});

test("a refused placement reports its reason instead of a preview", () => {
  const project = source();
  const frame = frames[0];
  const tool = saveTool("Pair", project, project.markups, frame);
  const set = {
    ...emptyToolLibrary().sets[0],
    tools: [tool],
    baseline: transformScale(project.scales[0], frame.transform),
    scaleEnabled: true,
  };
  const target = emptyProject("unscaled.pdf");
  const untouched = structuredClone(target);
  const preview = previewToolPlacement(
    { tool, set },
    target,
    frame,
    0,
    { x: 50, y: 50 },
    { kind: "auto" },
  );
  expect(preview).toEqual({
    ok: false,
    reason: expect.stringMatching(/unambiguous scale/),
  });
  expect(target).toEqual(untouched);
});

test("the preview carries the armed tool's image registry", () => {
  const project = source();
  const frame = frames[0];
  const tool = saveTool("Pair", project, project.markups, frame);
  const set = { ...emptyToolLibrary().sets[0], tools: [tool] };
  const imageAssets = {};
  const preview = previewToolPlacement(
    { tool, set, imageAssets },
    emptyProject("destination.pdf"),
    frame,
    0,
    { x: 50, y: 50 },
    { kind: "auto" },
  );
  expect(preview.ok && preview.imageAssets).toBe(imageAssets);
});
