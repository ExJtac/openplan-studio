import { PDFDocument } from "pdf-lib";
import { describe, it, expect } from "vitest";
import {
  area,
  pathLength,
  angle,
  ratioScale,
  calibrate,
  measurement,
  emptyProject,
  projectSchema,
  markupCSV,
  type Markup,
} from "../src/model";
import { saveProject, loadProject } from "../src/project";
const m = (kind: Markup["kind"], points: Markup["points"]): Markup => ({
  id: "m1",
  page: 0,
  kind,
  points,
  color: "#ff0000",
  width: 2,
  text: "test",
  author: "Tester",
  status: "Open",
  layer: "General",
  created: "2026-11-28",
  depthMeters: 3,
});
describe("calibrated geometry", () => {
  it("converts architectural and metric scales in PDF points", () => {
    expect(
      measurement(
        m("length", [
          { x: 0, y: 0 },
          { x: 72, y: 0 },
        ]),
        ratioScale(48, "ft"),
      )?.value,
    ).toBeCloseTo(4);
    expect(
      measurement(
        m("length", [
          { x: 0, y: 0 },
          { x: 72, y: 0 },
        ]),
        ratioScale(100, "m"),
      )?.value,
    ).toBeCloseTo(2.54);
    expect(ratioScale(48, "ft", 2).metersPerPoint).toBe(
      ratioScale(48, "ft").metersPerPoint * 2,
    );
  });
  it("calibrates an arbitrary dimension independently of translation and rotation", () => {
    const s = calibrate({ x: 30, y: 70 }, { x: 330, y: 470 }, 25, "m");
    expect(
      measurement(
        m("length", [
          { x: -100, y: 0 },
          { x: 400, y: 0 },
        ]),
        s,
      )?.value,
    ).toBeCloseTo(25);
    expect(() => calibrate({ x: 0, y: 0 }, { x: 0, y: 0 }, 4, "ft")).toThrow();
    expect(() => ratioScale(-1, "m")).toThrow();
  });
  it("computes area, closed perimeter, volume and angles", () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 50 },
      { x: 0, y: 50 },
    ];
    const s = calibrate(pts[0], pts[1], 10, "m");
    expect(area(pts)).toBe(5000);
    expect(pathLength(pts, true)).toBe(300);
    expect(measurement(m("area", pts), s)?.value).toBeCloseTo(50);
    expect(measurement(m("area", pts), s)?.unit).toBe("m²");
    expect(measurement(m("volume", pts), s)?.value).toBeCloseTo(150);
    expect(measurement(m("volume", pts), s)?.unit).toBe("m³");
    expect(angle(pts)).toBe(90);
    expect(measurement(m("length", pts))).toBeNull();
  });
});
describe("editable project boundary", () => {
  it("round-trips original bytes, identity, scales and markup data", async () => {
    const p = emptyProject("test.pdf");
    p.markups = [
      m("line", [
        { x: 0, y: 0 },
        { x: 10, y: 10 },
      ]),
    ];
    p.scales[0] = ratioScale(48, "ft");
    p.rotations[0] = 90;
    p.hiddenLayers = ["General"];
    const pdf = await PDFDocument.create();
    pdf.addPage();
    const bytes = await pdf.save();
    const archive = await saveProject(p, bytes);
    const restored = await loadProject(archive.buffer as ArrayBuffer);
    expect(restored.project).toEqual(p);
    expect(restored.pdf).toEqual(bytes);
  });
  it("rejects unknown versions and malformed geometry", () => {
    const p = emptyProject("test.pdf");
    expect(projectSchema.safeParse({ ...p, version: 999 }).success).toBe(false);
    expect(
      projectSchema.safeParse({ ...p, markups: [m("area", [{ x: 0, y: 0 }])] })
        .success,
    ).toBe(false);
    expect(
      projectSchema.safeParse({
        ...p,
        scales: { 0: { metersPerPoint: Infinity, unit: "m", label: "bad" } },
      }).success,
    ).toBe(false);
  });
  it("quotes CSV and neutralizes spreadsheet formulas", () => {
    const p = emptyProject("test.pdf");
    p.markups = [
      { ...m("count", [{ x: 0, y: 0 }]), text: "=SUM(1,2)", author: 'a"b' },
    ];
    const csv = markupCSV(p);
    expect(csv).toContain('"\'=SUM(1,2)"');
    expect(csv).toContain('"a""b"');
  });
  it("writes the register for the given rows and column groups in a fixed field order", () => {
    const p = emptyProject("test.pdf");
    p.scales[0] = { metersPerPoint: 0.01, unit: "m", label: "Plan" };
    const first = {
        ...m("length", [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
        ]),
        text: "First",
        subject: "Duct",
      },
      second = { ...m("count", [{ x: 0, y: 0 }]), text: "Second" };
    p.markups = [first, second];
    const lines = (csv: string) =>
      csv.split("\r\n").map((line) => line.slice(1, -1).split('","'));
    // Every field and every included markup by default.
    const full = lines(markupCSV(p));
    expect(full[0].slice(0, 5)).toEqual([
      "Page",
      "Type",
      "Label / comment",
      "Value",
      "Unit",
    ]);
    expect(full).toHaveLength(3);
    expect(full[0]).toHaveLength(14);
    const chosen = lines(markupCSV(p, [second, first], ["comment", "subject"]));
    expect(chosen).toEqual([
      ["Type", "Label / comment", "Subject"],
      ["count", "Second", ""],
      ["length", "First", "Duct"],
    ]);
    // A measurement group carries the unrounded quantity and its evidence.
    const measured = lines(markupCSV(p, [first], ["measurement"]));
    expect(measured[0].slice(0, 4)).toEqual([
      "Value",
      "Unit",
      "Calibration",
      "Quantity status",
    ]);
    expect(Number(measured[1][0])).toBeCloseTo(1, 12);
    expect(measured[1][1]).toBe("m");
    expect(markupCSV(p, [], ["page"])).toBe('"Page"');
  });
  it("rejects malformed or nonexistent caption placements without discarding them", () => {
    const project = emptyProject("captions.pdf");
    const markup = m("polyline", [
      { x: 0, y: 0 },
      { x: 30, y: 0 },
      { x: 30, y: 40 },
    ]);
    const placement = {
      offset: { x: 12, y: -8 },
      rotation: -180,
      alignment: "middle" as const,
    };
    const accepts = (mark: unknown) =>
      projectSchema.safeParse({ ...project, markups: [mark] }).success;
    expect(
      accepts({ ...markup, captionPlacements: { segments: { 1: placement } } }),
    ).toBe(true);
    // A closed boundary has a final-to-first segment; an open path does not.
    expect(
      accepts({ ...markup, captionPlacements: { segments: { 2: placement } } }),
    ).toBe(false);
    expect(
      accepts({
        ...markup,
        kind: "area",
        captionPlacements: { segments: { 2: placement } },
      }),
    ).toBe(true);
    expect(
      accepts({
        ...markup,
        kind: "path",
        captionPlacements: { total: placement },
      }),
    ).toBe(false);
    for (const index of ["-1", "01", "1.5", "9007199254740993"])
      expect(
        accepts({
          ...markup,
          captionPlacements: { segments: { [index]: placement } },
        }),
      ).toBe(false);
    for (const invalid of [
      { ...placement, offset: { x: Infinity, y: 0 } },
      { ...placement, rotation: NaN },
      { ...placement, rotation: 180 },
      { ...placement, alignment: "unknown" },
    ])
      expect(
        accepts({ ...markup, captionPlacements: { total: invalid } }),
      ).toBe(false);
  });
});

it("rejects duplicate identities and geometry that would be silently ignored", () => {
  const p = emptyProject("test.pdf");
  const line = m("line", [
    { x: 0, y: 0 },
    { x: 10, y: 10 },
  ]);
  expect(projectSchema.safeParse({ ...p, markups: [line, line] }).success).toBe(
    false,
  );
  expect(
    projectSchema.safeParse({
      ...p,
      markups: [{ ...line, points: [...line.points, { x: 30, y: 50 }] }],
    }).success,
  ).toBe(false);
  expect(
    projectSchema.safeParse({ ...p, scales: { "00": ratioScale(48, "ft") } })
      .success,
  ).toBe(false);
});
