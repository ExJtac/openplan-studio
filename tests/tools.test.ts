import { test, expect } from "vitest";
import {
  emptyProject,
  measurement,
  transformScale,
  type Markup,
} from "../src/model";
import { groupMarkups } from "../src/markup-groups";
import { type Frame } from "../src/markup-editing";
import {
  captionGeometry,
  captionPoints,
} from "../src/viewing/measurement-captions";
import {
  saveTool,
  placeTool,
  toolProperties,
  emptyToolLibrary,
  toolLibrarySchema,
  parseToolLibrary,
  mergeToolLibraries,
  readToolLibrary,
  writeToolLibrary,
  toolLibraryKey,
} from "../src/tool-library";
const frames: Frame[] = [
  { transform: [1, 0, 0, -1, -20, 430], width: 600, height: 400 },
  { transform: [0, 2, 2, 0, -60, -40], width: 800, height: 1200 },
  { transform: [-3, 0, 0, 3, 1860, -90], width: 1800, height: 1200 },
  { transform: [0, -0.5, -0.5, 0, 215, 310], width: 200, height: 300 },
];
function fixture() {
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
    opacity: 0.7,
    fillColor: "#abcdef",
    fillOpacity: 0.3,
    dash: [2, 3],
    text: "Saved text",
    subject: "Electrical",
    layer: "Review",
    author: "Original author",
    status: "Accepted",
    depthMeters: 2,
    created: "",
  };
  project.markups = [
    m,
    { ...m, id: "b", kind: "area", points: [...m.points, { x: 80, y: 60 }] },
  ];
  return groupMarkups(project, ["a", "b"], "Assembly");
}
test("saved drawings retain independent groups, text, paper geometry and quantities across all source/destination orientations", () => {
  const source = fixture(),
    original = structuredClone(source);
  for (const from of frames)
    for (const to of frames) {
      const tool = saveTool("Assembly", source, source.markups, from);
      expect(tool.mode).toBe("drawing");
      const set = { ...emptyToolLibrary().sets[0], tools: [tool] };
      const target = emptyProject("destination.pdf");
      target.scales[3] = { metersPerPoint: 30, unit: "ft", label: "Different" };
      const placed = placeTool(
        tool,
        set,
        target,
        to,
        3,
        { x: 200, y: 200 },
        { kind: "auto" },
      );
      expect(placed.map((m) => m.text)).toEqual(
        source.markups.map((m) => m.text),
      );
      expect(placed[0].groupPath?.[0].id).not.toBe(
        source.markups[0].groupPath?.[0].id,
      );
      expect(placed[0].groupPath?.[0].id).toBe(placed[1].groupPath?.[0].id);
      for (let i = 0; i < placed.length; i++) {
        expect(placed[i].page).toBe(3);
        expect(placed[i].id).not.toBe(source.markups[i].id);
        expect(measurement(placed[i])?.value).toBeCloseTo(
          measurement(source.markups[i], source.scales[0])!.value,
          10,
        );
        const vector = (m: Markup, f: Frame) => {
          const [a, b, c, d] = f.transform,
            dx = m.points[1].x - m.points[0].x,
            dy = m.points[1].y - m.points[0].y;
          return [a * dx + c * dy, b * dx + d * dy];
        };
        const before = vector(source.markups[i], from),
          after = vector(placed[i], to);
        expect(after[0]).toBeCloseTo(before[0], 10);
        expect(after[1]).toBeCloseTo(before[1], 10);
      }
    }
  expect(source).toEqual(original);
});
test("tool-set scaling converts physical drawing dimensions across independent axes without changing recorded measurement quantities", () => {
  const source = fixture();
  source.markups[0].captionPlacements = {
    total: { offset: { x: 15, y: -9 }, rotation: 32, alignment: "start" },
  };
  for (const from of frames)
    for (const to of frames) {
      const tool = saveTool("Scaled assembly", source, source.markups, from);
      const baseline = transformScale(source.scales[0], from.transform);
      const set = {
        ...emptyToolLibrary().sets[0],
        tools: [tool],
        baseline,
        scaleEnabled: true,
      };
      const target = emptyProject("target.pdf");
      target.scales[0] = {
        metersPerPoint: 0.1,
        metersPerPointY: 0.2,
        unit: "m",
        label: "Target",
      };
      const placed = placeTool(
        tool,
        set,
        target,
        to,
        0,
        { x: 300, y: 200 },
        { kind: "auto" },
      );
      const dest = transformScale(target.scales[0], to.transform);
      const m = placed[0],
        [a, b, c, d] = to.transform,
        dx = m.points[1].x - m.points[0].x,
        dy = m.points[1].y - m.points[0].y;
      expect((a * dx + c * dy) * dest.metersPerPoint).toBeCloseTo(
        (tool.markups[0].points[1].x - tool.markups[0].points[0].x) *
          baseline.metersPerPoint,
        10,
      );
      expect((b * dx + d * dy) * dest.metersPerPointY!).toBeCloseTo(
        (tool.markups[0].points[1].y - tool.markups[0].points[0].y) *
          baseline.metersPerPointY!,
        10,
      );
      const before = tool.markups[0].captionPlacements!.total!;
      const after = m.captionPlacements!.total!;
      const sx = baseline.metersPerPoint / dest.metersPerPoint;
      const sy = baseline.metersPerPointY! / dest.metersPerPointY!;
      expect(a * after.offset.x + c * after.offset.y).toBeCloseTo(
        before.offset.x * sx,
        10,
      );
      expect(b * after.offset.x + d * after.offset.y).toBeCloseTo(
        before.offset.y * sy,
        10,
      );
      const angle = (before.rotation * Math.PI) / 180;
      const paper = captionGeometry(
        captionPoints(m, "total"),
        "total",
        after,
        ({ x, y }) => ({
          x: a * x + c * y,
          y: b * x + d * y,
        }),
      );
      expect(paper.rotation).toBeCloseTo(
        (Math.atan2(sy * Math.sin(angle), sx * Math.cos(angle)) * 180) /
          Math.PI,
        10,
      );
      placed.forEach((m, i) =>
        expect(measurement(m)?.value).toBeCloseTo(
          measurement(source.markups[i], source.scales[0])!.value,
          10,
        ),
      );
    }
});
test("scaled placement refuses missing, overlapping and boundary-crossing destination scales without mutating the document", () => {
  const source = fixture(),
    frame = frames[0],
    tool = saveTool("Assembly", source, source.markups, frame),
    set = {
      ...emptyToolLibrary().sets[0],
      baseline: transformScale(source.scales[0], frame.transform),
      scaleEnabled: true,
    };
  const target = emptyProject("target.pdf");
  expect(() =>
    placeTool(tool, set, target, frame, 0, { x: 50, y: 50 }, { kind: "auto" }),
  ).toThrow(/unambiguous/);
  target.scaleRegions = [
    {
      id: "detail",
      name: "Detail",
      page: 0,
      bounds: { x: 45, y: 45, width: 10, height: 10 },
      scale: source.scales[0],
    },
  ];
  const original = structuredClone(target);
  expect(() =>
    placeTool(tool, set, target, frame, 0, { x: 50, y: 50 }, { kind: "auto" }),
  ).toThrow(/crosses/);
  expect(
    placeTool(
      tool,
      set,
      target,
      frame,
      0,
      { x: 50, y: 50 },
      { kind: "region", id: "detail" },
    ),
  ).toHaveLength(2);
  target.scaleRegions.push({ ...target.scaleRegions[0], id: "overlap" });
  expect(() =>
    placeTool(tool, set, target, frame, 0, { x: 50, y: 50 }, { kind: "auto" }),
  ).toThrow(/unambiguous/);
  expect(original.markups).toEqual(target.markups);
});
test("portable libraries validate group and calibration semantics, merge without overwrites and persist atomically", () => {
  const source = fixture(),
    tool = saveTool("Assembly", source, source.markups, frames[0]),
    library = emptyToolLibrary();
  library.sets[0].tools = [tool];
  const original = JSON.stringify(library),
    merged = mergeToolLibraries(library, parseToolLibrary(original));
  expect(merged.sets).toHaveLength(2);
  expect(merged.sets[0]).toEqual(library.sets[0]);
  expect(merged.sets[1].id).not.toBe(library.sets[0].id);
  expect(merged.sets[1].tools[0].id).not.toBe(tool.id);
  expect(merged.sets[1].tools[0].markups[0].groupPath?.[0].id).not.toBe(
    tool.markups[0].groupPath?.[0].id,
  );
  const data = new Map<string, string>(),
    storage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => {
        data.set(key, value);
      },
    };
  writeToolLibrary(storage, merged);
  expect(readToolLibrary(storage)).toEqual(merged);
  for (const invalid of [
    { ...library, version: 6 },
    { ...library, sets: [library.sets[0], library.sets[0]] },
    {
      ...library,
      sets: [{ ...library.sets[0], tools: [{ ...tool, mode: "properties" }] }],
    },
    { ...library, sets: [{ ...library.sets[0], scaleEnabled: true }] },
  ])
    expect(() => parseToolLibrary(JSON.stringify(invalid))).toThrow(
      /supported/,
    );
  const missing = structuredClone(library);
  delete missing.sets[0].tools[0].markups[0].calibration;
  expect(toolLibrarySchema.safeParse(missing).success).toBe(false);
  const conflict = structuredClone(library);
  conflict.sets[0].tools[0].markups[0].groupPath![0].name = "Conflict";
  expect(toolLibrarySchema.safeParse(conflict).success).toBe(false);
  expect(() =>
    writeToolLibrary(
      {
        setItem: () => {
          throw new Error("Quota exceeded");
        },
      },
      library,
    ),
  ).toThrow(/Quota/);
  expect(readToolLibrary(storage)).toEqual(merged);
  storage.setItem(toolLibraryKey, "broken JSON");
  expect(() => readToolLibrary(storage)).toThrow();
  expect(storage.getItem(toolLibraryKey)).toBe("broken JSON");
  expect(JSON.stringify(library)).toBe(original);
});
test("appearance presets expose style and quantity properties without reusing text, identity, geometry, author, review status or calibration", () => {
  const source = fixture(),
    mark = { ...source.markups[0], groupPath: undefined };
  const tool = saveTool("Appearance", source, [mark], frames[0]);
  expect(tool.mode).toBe("properties");
  expect(toolProperties(tool)).toEqual({
    color: mark.color,
    width: mark.width,
    opacity: mark.opacity,
    fillColor: mark.fillColor,
    fillOpacity: mark.fillOpacity,
    dash: mark.dash,
    subject: mark.subject,
    layer: mark.layer,
    depthMeters: mark.depthMeters,
  });
});
