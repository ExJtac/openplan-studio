import { expect, test } from "vitest";
import { OPS } from "pdfjs-dist";
import { indexContent } from "./content-snapping";
import { nearestMarkupSnap } from "./markup-snapping";

type Step = [number, ...unknown[]];
const line: Step = [OPS.constructPath, OPS.stroke, [[0, 0, 0, 1, 20, 0]]];
const collect = (steps: Step[], signal = new AbortController().signal) =>
  indexContent(
    {
      fnArray: steps.map((s) => s[0]),
      argsArray: steps.map((s) => s.slice(1)),
    },
    [0, 0, 100, 100],
    () => false,
    signal,
  );

test("transforms nested PDF forms and restores the surrounding coordinate frame", async () => {
  const result = await collect([
    [OPS.save],
    [OPS.transform, 1, 0, 0, 1, 50, 20],
    [OPS.paintFormXObjectBegin, [0, 2, -2, 0, 0, 0], [0, 0, 15, 25]],
    line,
    [OPS.paintFormXObjectEnd],
    [OPS.restore],
    line,
  ]);
  expect(result.count).toBe(5);
  expect(result.near({ x: 50, y: 40 }, 1)).toEqual([
    { content: true, point: { x: 50, y: 40 }, kind: "midpoint" },
  ]);
  expect(result.near({ x: 50, y: 60 }, 1)).toHaveLength(0);
  expect(result.near({ x: 20, y: 0 }, 1)).toHaveLength(1);
});
test("clips, transparent strokes, inactive layers, text and bitmap paints can't create targets", async () => {
  const result = await collect([
    [OPS.beginMarkedContentProps, "OC", { id: "off" }],
    line,
    [OPS.endMarkedContent],
    [OPS.save],
    [OPS.setGState, [["CA", 0]]],
    line,
    [OPS.restore],
    [OPS.paintImageXObject, "image"],
    [OPS.showText, "Label"],
    [OPS.clip],
    [
      OPS.constructPath,
      OPS.endPath,
      [[0, 5, 0, 1, 15, 0, 1, 15, 10, 1, 5, 10, 4]],
    ],
    line,
  ]);
  expect(result.count).toEqual(1);
  expect(result.near({ x: 10, y: 0 }, 1)[0].kind).toBe("midpoint");
});
test("uses half-parameter points on curves, not control handles", async () => {
  const result = await collect([
    [OPS.constructPath, OPS.stroke, [[0, 0, 0, 2, 0, 40, 40, 40, 40, 0]]],
  ]);
  expect(result.count).toBe(3);
  expect(result.near({ x: 20, y: 30 }, 1)[0]?.kind).toBe("midpoint");
  expect(result.near({ x: 0, y: 40 }, 3)).toHaveLength(0);
});
test("unrecognized clip regions and canceled work fail closed", async () => {
  expect(
    (
      await collect([
        [OPS.clip],
        [OPS.constructPath, OPS.endPath, [[0, 0, 0, 1, 8, 9, 4]]],
        line,
      ])
    ).count,
  ).toBe(0);
  await expect(
    collect(Array(5000).fill([OPS.endText]), AbortSignal.abort()),
  ).rejects.toMatchObject({ name: "AbortError" });
});
test("both snap sources share a screen tolerance and markup exclusions never suppress PDF geometry", async () => {
  const point = { x: 20, y: 0 };
  const frame = {
    left: 0,
    top: 0,
    scaleX: 2,
    scaleY: 2,
    clip: { left: 0, top: 0, right: 200, bottom: 200 },
  };
  const content = (await collect([line]))
    .near(point, 4)
    .map((t) => ({ ...t, paper: t.point }));
  const combined = [
    ...content,
    { markupId: "own", kind: "endpoint" as const, point, paper: point },
  ];
  expect(nearestMarkupSnap({ x: 48, y: 0 }, combined, frame)?.markupId).toBe(
    "own",
  );
  expect(
    nearestMarkupSnap({ x: 48, y: 0 }, combined, frame, ["own"])?.content,
  ).toBe(true);
  expect(nearestMarkupSnap({ x: 48.1, y: 0 }, combined, frame)).toBeNull();
});
