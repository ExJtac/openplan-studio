import { test, expect } from "vitest";
import { emptyProject, measurement, type Markup } from "../src/model";
import {
  copyMarkups,
  duplicateMarkups,
  pasteMarkups,
  alignMarkups,
  applyMarkupEdits,
  type Frame,
} from "../src/markup-editing";
const base: Markup = {
  id: "one",
  page: 0,
  kind: "length",
  points: [
    { x: 40, y: 60 },
    { x: 80, y: 90 },
  ],
  color: "#123456",
  width: 2,
  text: "Length",
  author: "Reviewer",
  status: "Open",
  layer: "Review",
  created: "",
  depthMeters: 2,
};
const frames: Frame[] = [
  { transform: [1, 0, 0, -1, -20, 430], width: 600, height: 400 },
  { transform: [0, 2, 2, 0, -60, -40], width: 800, height: 1200 },
  { transform: [-3, 0, 0, 3, 1860, -90], width: 1800, height: 1200 },
  { transform: [0, -0.5, -0.5, 0, 215, 310], width: 200, height: 300 },
];
test("clipboard transfer preserves physical quantities and paper geometry through all orthogonal frame combinations", () => {
  const project = emptyProject("source.pdf");
  project.scales[0] = {
    metersPerPoint: 0.03,
    metersPerPointY: 0.08,
    unit: "m",
    label: "Independent axes",
  };
  const marks: Markup[] = [
    base,
    {
      ...base,
      id: "area",
      kind: "area",
      points: [
        { x: 40, y: 60 },
        { x: 80, y: 60 },
        { x: 80, y: 90 },
      ],
    },
    {
      ...base,
      id: "angle",
      kind: "angle",
      points: [
        { x: 40, y: 60 },
        { x: 80, y: 60 },
        { x: 80, y: 90 },
      ],
    },
    {
      ...base,
      id: "volume",
      kind: "volume",
      points: [
        { x: 40, y: 60 },
        { x: 80, y: 60 },
        { x: 80, y: 90 },
      ],
    },
    {
      ...base,
      id: "region",
      calibration: {
        kind: "region",
        id: "source-region",
        name: "Source region",
        scale: { metersPerPoint: 0.1, unit: "ft", label: "Source detail" },
      },
    },
    { ...base, id: "unscaled", calibration: { kind: "imported", scale: null } },
  ];
  project.markups = marks;
  const original = structuredClone(project);
  for (const source of frames)
    for (const target of frames) {
      const copied = copyMarkups(project, marks, source),
        pasted = pasteMarkups(copied, target, 3).markups;
      const again = pasteMarkups(copied, target, 3).markups;
      expect(new Set([...pasted, ...again].map((m) => m.id)).size).toBe(12);
      for (let i = 0; i < marks.length; i++) {
        expect(pasted[i].page).toBe(3);
        expect(pasted[i].calibration?.kind).toBe("imported");
        const expected = measurement(marks[i], project.scales[0]),
          actual = measurement(pasted[i]);
        if (expected) {
          expect(actual?.value).toBeCloseTo(expected.value, 10);
          expect(actual?.unit).toBe(expected.unit);
        } else expect(actual).toBeNull();
        const vector = (m: Markup, frame: Frame) => {
          const [a, b, c, d] = frame.transform,
            dx = m.points[1].x - m.points[0].x,
            dy = m.points[1].y - m.points[0].y;
          return [a * dx + c * dy, b * dx + d * dy];
        };
        const before = vector(marks[i], source),
          after = vector(pasted[i], target);
        expect(after[0]).toBeCloseTo(before[0], 10);
        expect(after[1]).toBeCloseTo(before[1], 10);
      }
    }
  expect(project).toEqual(original);
});
test("clipboard rejects invalid or unsupported data without silently inheriting a page calibration", () => {
  for (const value of [
    "plain text",
    JSON.stringify({
      format: "openplan-markups",
      version: 99,
      markups: [base],
    }),
    JSON.stringify({ format: "openplan-markups", version: 1, markups: [base] }),
  ])
    expect(() => pasteMarkups(value, frames[0], 0)).toThrow(
      /clipboard|calibration/,
    );
  const project = emptyProject("source.pdf");
  const unresolved = {
    ...base,
    calibration: {
      kind: "unresolved" as const,
      reason: "overlap" as const,
      regionIds: ["old"],
    },
  };
  const pasted = pasteMarkups(
    copyMarkups(project, [unresolved], frames[0]),
    frames[1],
    1,
  ).markups;
  expect(measurement(pasted[0])).toBeNull();
  expect(pasted[0].calibration).toEqual({
    kind: "unresolved",
    reason: "overlap",
    regionIds: [],
  });
});
test("alignment and batch edits move geometry in displayed axes without changing quantities, IDs or untouched markups", () => {
  const project = emptyProject("source.pdf");
  project.scales[0] = {
    metersPerPoint: 0.03,
    metersPerPointY: 0.08,
    unit: "m",
    label: "Axes",
  };
  project.markups = [
    base,
    {
      ...base,
      id: "two",
      points: base.points.map((p) => ({ x: p.x + 30, y: p.y + 100 })),
    },
    {
      ...base,
      id: "three",
      points: base.points.map((p) => ({ x: p.x + 160, y: p.y + 140 })),
    },
    { ...base, id: "untouched", page: 1 },
  ];
  for (const frame of frames)
    for (const mode of [
      "left",
      "right",
      "center",
      "top",
      "middle",
      "bottom",
      "horizontal",
      "vertical",
    ] as const) {
      const aligned = alignMarkups(
        project,
        project.markups.slice(0, 3),
        frame,
        mode,
      );
      expect(aligned.markups[3]).toBe(project.markups[3]);
      for (let i = 0; i < 3; i++) {
        expect(aligned.markups[i].id).toBe(project.markups[i].id);
        expect(measurement(aligned.markups[i])?.value).toBeCloseTo(
          measurement(project.markups[i], project.scales[0])!.value,
          10,
        );
      }
      const bounds = aligned.markups.slice(0, 3).map((m) => {
        const [a, b, c, d, e, f] = frame.transform;
        const p = m.points.map((p) => ({
          x: a * p.x + c * p.y + e,
          y: b * p.x + d * p.y + f,
        }));
        return {
          left: Math.min(...p.map((p) => p.x)),
          right: Math.max(...p.map((p) => p.x)),
          top: Math.min(...p.map((p) => p.y)),
          bottom: Math.max(...p.map((p) => p.y)),
        };
      });
      const values = bounds
        .map((b) =>
          mode === "left"
            ? b.left
            : mode === "right"
              ? b.right
              : mode === "top"
                ? b.top
                : mode === "bottom"
                  ? b.bottom
                  : ["center", "horizontal"].includes(mode)
                    ? (b.left + b.right) / 2
                    : (b.top + b.bottom) / 2,
        )
        .sort((a, b) => a - b);
      if (["horizontal", "vertical"].includes(mode))
        expect(values[1] - values[0]).toBeCloseTo(values[2] - values[1], 10);
      else expect(values[2] - values[0]).toBeCloseTo(0, 10);
    }
  expect(() =>
    applyMarkupEdits(
      project,
      new Map([
        ["one", { width: -1 }],
        ["two", { width: 3 }],
      ]),
    ),
  ).toThrow();
  expect(project.markups[0].width).toBe(2);
  expect(
    applyMarkupEdits(project, new Map([["one", { status: "Accepted" }]]))
      .markups[0].calibration,
  ).toBeUndefined();
});

test("duplicate retains region assignment and moves by twelve paper points in every displayed orientation", () => {
  const project = emptyProject("source.pdf");
  const mark: Markup = {
    ...base,
    calibration: {
      kind: "region",
      id: "detail",
      name: "Detail",
      scale: {
        metersPerPoint: 0.03,
        metersPerPointY: 0.08,
        unit: "m",
        label: "Detail axes",
      },
    },
  };
  for (const frame of frames) {
    const [copy] = duplicateMarkups(project, [mark], frame);
    expect(copy.calibration).toEqual(mark.calibration);
    expect(copy.id).not.toBe(mark.id);
    expect(measurement(copy)?.value).toBeCloseTo(measurement(mark)!.value, 10);
    const [a, b, c, d] = frame.transform,
      dx = copy.points[0].x - mark.points[0].x,
      dy = copy.points[0].y - mark.points[0].y;
    expect(a * dx + c * dy).toBeCloseTo(12, 10);
    expect(b * dx + d * dy).toBeCloseTo(12, 10);
  }
});
