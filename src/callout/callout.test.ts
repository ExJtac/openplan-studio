import fontkit from "@pdf-lib/fontkit";
import { readFileSync } from "node:fs";
import { PDFDict, PDFDocument, PDFHexString, PDFName } from "pdf-lib";
import { expect, test } from "vitest";
import { inspectAnnotations, setAnnotationMetadata } from "../annotation-data";
import { copyMarkups, pasteMarkups } from "../markup-editing";
import {
  calibrationForMarkup,
  emptyProject,
  markupGeometryPoints,
  markupSchema,
  measurement,
  projectSchema,
  transformMarkupCoordinates,
  type Markup,
} from "../model";
import {
  emptyToolLibrary,
  parseToolLibrary,
  placeTool,
  saveTool,
} from "../tool-library";
import { projectSnapTargets } from "../viewing/markup-snapping";
import { boxedTextFontFiles, type BoxedTextFonts } from "./fonts";
import {
  textBoxPaperFrame,
  moveBoxedTextHandle,
  resolveBoxedText,
} from "./geometry";
import { layoutBoxedText } from "./layout";

const p = (x: number, y: number) => ({ x, y });
const style = { fontSize: 12, alignment: "left" } as const;
const authored = "⌀20\t±0.5 mm\r\n\r\nSlope 5°\r\n";
const mark: Markup = {
  ...markupSchema.parse({
    id: "note",
    page: 0,
    kind: "callout",
    points: [p(10, 55), p(34, 80), p(158, 80), p(34, 24)],
    callout: style,
    color: "#99332c",
    width: 2,
    text: authored,
    author: "Reviewer",
    status: "Open",
    layer: "General",
    created: "",
    depthMeters: 0,
  }),
};

test("boxed callout controls, bounds and strict-scale contact follow the visible leader and box", () => {
  const geometry = resolveBoxedText("callout", mark.points);
  if (!geometry.ok) throw new Error(geometry.message);
  expect(geometry.box.corners[2]).toEqual(p(158, 24));
  expect(geometry.leader?.attach.x).toBe(34);
  expect(geometry.leader?.attach.y).toBeGreaterThan(52);
  expect(markupGeometryPoints(mark)).toContainEqual(p(158, 24));
  expect(
    resolveBoxedText("callout", [p(40, 52), ...mark.points.slice(1)]),
  ).toMatchObject({
    ok: false,
    message: expect.stringContaining("outside"),
  });
  expect(
    markupSchema.safeParse({
      ...mark,
      points: [p(10, 55), p(34, 80), p(158, 82), p(34, 24)],
    }).success,
  ).toBe(false);
  expect(markupSchema.safeParse({ ...mark, callout: undefined }).success).toBe(
    false,
  );
  expect(markupSchema.safeParse({ ...mark, kind: "path" }).success).toBe(false);
  expect(markupSchema.safeParse({ ...mark, text: "漢字" }).success).toBe(true);
  expect(moveBoxedTextHandle(geometry, "tip", p(4, 53)).slice(1)).toEqual(
    mark.points.slice(1),
  );
  const centered = moveBoxedTextHandle(geometry, "box", p(100, 50));
  expect(centered[0]).toEqual(mark.points[0]);
  expect(resolveBoxedText("callout", centered)).toMatchObject({
    ok: true,
    box: { center: p(100, 50) },
  });
  expect(
    resolveBoxedText(
      "callout",
      moveBoxedTextHandle(geometry, "corner", p(24, 46)),
    ).ok,
  ).toBe(false);
  const snap = projectSnapTargets([mark], ({ x, y }) => p(x, y), 200, 200);
  expect(
    snap.find(({ point }) => point.x === 158 && point.y === 24)?.kind,
  ).toBe("endpoint");
  expect(snap.find(({ point }) => point.x === 34 && point.y === 52)?.kind).toBe(
    "midpoint",
  );
  const project = emptyProject("callout.pdf");
  const scale = {
    metersPerPoint: 0.1,
    metersPerPointY: 0.2,
    unit: "m" as const,
    label: "Detail scale",
  };
  project.scaleRegions = [
    {
      id: "leader",
      name: "Detail",
      page: 0,
      bounds: { x: 20, y: 53, width: 4, height: 3 },
      scale,
    },
  ];
  expect(calibrationForMarkup(project, mark)).toMatchObject({
    kind: "unresolved",
    reason: "crossing",
  });
  expect(
    calibrationForMarkup(project, { ...mark, points: [p(22, 54)] }),
  ).toMatchObject({ kind: "region", id: "leader" });
  project.scaleRegions[0].bounds = { x: 19, y: 64, width: 4, height: 3 };
  expect(calibrationForMarkup(project, mark)).toMatchObject({ kind: "page" });
  expect(measurement(mark, scale)).toBeNull();
});

test("the bundled faces shape the actual diameter sign, preserve line boxes and expose overflow", () => {
  const load = (index: 0 | 1) =>
    fontkit.create(
      readFileSync(
        new URL(
          `../../public/fonts/${boxedTextFontFiles[index]}`,
          import.meta.url,
        ),
      ),
    );
  const fonts: BoxedTextFonts = [load(0), load(1)];
  expect(fonts[0].hasGlyphForCodePoint(0x2300)).toBe(false);
  expect(fonts[1].hasGlyphForCodePoint(0x2300)).toBe(true);
  const actualDiameter = fonts[1].glyphForCodePoint(0x2300).path.toSVG();
  const substituted = fonts[0].glyphForCodePoint(0xd8).path.toSVG();
  const layout = layoutBoxedText(fonts, authored, style, 200, 120);
  expect(layout.issue).toBeUndefined();
  expect(layout.rows).toHaveLength(4);
  expect(layout.ink[0].path).toBe(actualDiameter);
  expect(layout.ink[0].path).not.toBe(substituted);
  expect(
    layout.ink.some(
      (glyph) => glyph.path === fonts[0].glyphForCodePoint(0xb1).path.toSVG(),
    ),
  ).toBe(true);
  expect(
    layout.ink.some(
      (glyph) => glyph.path === fonts[0].glyphForCodePoint(0xb0).path.toSVG(),
    ),
  ).toBe(true);
  expect(
    layoutBoxedText(fonts, "Cable routing points", style, 70, 120).rows.length,
  ).toBeGreaterThan(1);
  const overHeight = layoutBoxedText(fonts, authored, style, 200, 22);
  expect(overHeight.issue?.kind).toBe("height");
  expect(overHeight.ink).toEqual(layout.ink);
  expect(
    layoutBoxedText(fonts, authored, style, 200, overHeight.requiredHeight)
      .issue,
  ).toBeUndefined();
  expect(
    layoutBoxedText(fonts, "⌀20\u00a0±0.5mm", style, 18, 120).issue?.kind,
  ).toBe("width");
  expect(layoutBoxedText(fonts, "⌀20 📏", style, 200, 120)).toMatchObject({
    ink: [],
    issue: { kind: "unsupported", message: expect.stringContaining("U+1F4CF") },
  });
  expect(
    layoutBoxedText(fonts, "Tall", { ...style, fontSize: 1e308 }, 200, 120).ink,
  ).toEqual([]);
  expect(
    layoutBoxedText(fonts, "Tiny", { ...style, fontSize: 1e-30 }, 200, 120).ink,
  ).toEqual([]);
});

test("new containers preserve Callout geometry, exact text and physical type settings while older Arc inputs still open", () => {
  const project = { ...emptyProject("callout.pdf"), markups: [mark] };
  const arc: Markup = {
    ...mark,
    kind: "arc",
    points: [p(10, 10), p(50, 10)],
    segmentArcs: { 0: { midpoint: p(30, 20), halfSweep: 0.8 } },
  };
  delete arc.callout;
  expect(projectSchema.parse(project).version).toBe(25);
  expect(projectSchema.safeParse({ ...project, version: 19 }).success).toBe(
    false,
  );
  expect(
    projectSchema.parse({ ...project, version: 19, markups: [arc] }).markups[0],
  ).toEqual(arc);
  const source = { transform: [2, 0, 0, -2, 0, 200], width: 400, height: 400 };
  const target = { transform: [0, 1, 1, 0, 0, 0], width: 300, height: 300 };
  const transformed = transformMarkupCoordinates(mark, [0, 2, -3, 0, 100, 200]);
  expect(
    textBoxPaperFrame(
      (() => {
        const g = resolveBoxedText("callout", transformed.points);
        if (!g.ok) throw new Error(g.message);
        return g.box;
      })(),
      (point) => point,
    ),
  ).toMatchObject({ width: 248, height: 168 });
  expect(transformed.callout).toEqual(style);
  const clipboard = JSON.parse(copyMarkups(project, [mark], source));
  expect(clipboard.version).toBe(17);
  expect(() =>
    pasteMarkups(JSON.stringify({ ...clipboard, version: 11 }), target, 1),
  ).toThrow(/unsupported/);
  const oldClipboard = JSON.parse(copyMarkups(project, [arc], source));
  expect(
    pasteMarkups(JSON.stringify({ ...oldClipboard, version: 11 }), target, 1)
      .markups[0].segmentArcs,
  ).toBeDefined();
  const [pasted] = pasteMarkups(JSON.stringify(clipboard), target, 1).markups;
  expect(pasted).toMatchObject({
    kind: "callout",
    text: authored,
    callout: style,
    page: 1,
  });
  const library = emptyToolLibrary();
  const set = library.sets[0];
  const tool = saveTool("Clearance", project, [mark], source);
  expect(tool.mode).toBe("drawing");
  set.tools = [tool];
  expect(library.version).toBe(16);
  expect(() =>
    parseToolLibrary(JSON.stringify({ ...library, version: 10 })),
  ).toThrow(/supported/);
  const olderArcTool = saveTool("Arc", project, [arc], source);
  expect(
    parseToolLibrary(
      JSON.stringify({
        ...library,
        version: 10,
        sets: [{ ...set, tools: [olderArcTool] }],
      }),
    ).sets[0].tools[0].markups[0].kind,
  ).toBe("arc");
  set.scaleEnabled = true;
  set.baseline = {
    metersPerPoint: 0.2,
    metersPerPointY: 0.6,
    label: "Baseline",
    unit: "m",
  };
  const [placed] = placeTool(
    tool,
    set,
    {
      ...project,
      scales: {
        1: { ...set.baseline, metersPerPoint: 0.3, metersPerPointY: 0.2 },
      },
    },
    target,
    1,
    p(120, 160),
    { kind: "auto" },
  );
  expect(resolveBoxedText("callout", placed.points).ok).toBe(true);
  expect(placed).toMatchObject({ text: authored, callout: style, page: 1 });
  expect(placed.calibration).toBeUndefined();
});

test("bound Callout metadata leaves inferred page scales to measurements and preserves legacy Arc metadata", async () => {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([300, 260]);
  const scale = {
    metersPerPoint: 0.25,
    unit: "m" as const,
    label: "Measured sheet",
  };
  const length: Markup = {
    ...mark,
    id: "length",
    kind: "length",
    points: [p(0, 0), p(30, 0)],
    calibration: { kind: "imported", scale },
  };
  delete length.callout;
  const add = async (source: Markup, subtype: string) => {
    const dict = pdf.context.obj({
      Type: "Annot",
      Subtype: subtype,
      Rect: [0, 0, 170, 90],
    }) as PDFDict;
    await setAnnotationMetadata(dict, pdf.context, source, scale);
    page.node.addAnnot(pdf.context.register(dict));
    return dict;
  };
  await add(length, "Line");
  const stamp = await add(mark, "Stamp");
  const key = PDFName.of("OpenPlan");
  const data = JSON.parse(stamp.lookup(key, PDFHexString).decodeText());
  expect(data).toMatchObject({
    version: 18,
    markup: { text: authored, calibration: { kind: "imported", scale: null } },
  });
  expect(
    (await inspectAnnotations(await pdf.save(), "callout.pdf")).project.scales,
  ).toEqual({ 0: scale });
  stamp.set(
    key,
    PDFHexString.fromText(JSON.stringify({ ...data, version: 12 })),
  );
  const older = await inspectAnnotations(await pdf.save(), "callout.pdf");
  expect(older.coverage).toMatchObject({ editable: 1, preserved: 1 });
  const arc: Markup = {
    ...length,
    id: "arc",
    kind: "arc",
    segmentArcs: { 0: { midpoint: p(15, 9), halfSweep: 1.1 } },
  };
  await setAnnotationMetadata(stamp, pdf.context, arc);
  const arcData = JSON.parse(stamp.lookup(key, PDFHexString).decodeText());
  stamp.set(
    key,
    PDFHexString.fromText(JSON.stringify({ ...arcData, version: 12 })),
  );
  expect(
    (
      await inspectAnnotations(await pdf.save(), "arc.pdf")
    ).project.markups.find((m) => m.id === "arc")?.segmentArcs,
  ).toEqual(arc.segmentArcs);
});
