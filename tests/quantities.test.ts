import { expect, it } from "vitest";
import {
  emptyProject,
  quantitySummary,
  quantityCSV,
  ratioScale,
  measurement,
  type Markup,
} from "../src/model";
const markup = (
  id: string,
  page: number,
  kind: Markup["kind"] = "length",
): Markup => ({
  id,
  page,
  kind,
  points:
    kind === "count"
      ? [{ x: 0, y: 0 }]
      : kind === "length"
        ? [
            { x: 0, y: 0 },
            { x: 144, y: 0 },
          ]
        : [
            { x: 0, y: 0 },
            { x: 72, y: 0 },
            { x: 72, y: 72 },
          ],
  color: "#aa0000",
  width: 2,
  text: "",
  author: "Reviewer",
  status: "Open",
  layer: "Plumbing",
  created: "2026-11-28",
  depthMeters: 1,
});
it("aggregates comparable quantities and reports uncalibrated coverage", () => {
  const p = emptyProject("test");
  p.scales[0] = ratioScale(48, "ft");
  p.scales[1] = ratioScale(100, "m");
  p.markups = [
    markup("a", 0),
    markup("b", 0),
    markup("c", 1),
    markup("d", 2),
    markup("e", 2, "count"),
    markup("f", 0, "angle"),
  ];
  const r = quantitySummary(p);
  expect(r.totals).toHaveLength(3);
  expect(r.totals.find((t) => t.unit === "ft")?.value).toBeCloseTo(16);
  expect(r.totals.find((t) => t.unit === "ft")?.markupIds).toEqual(["a", "b"]);
  expect(r.excluded).toMatchObject([
    { id: "d", issue: { kind: "calibration" } },
  ]);
  expect(quantityCSV(p)).toContain("Missing page scale");
  expect(quantitySummary(p, [p.markups[0]]).totals[0].markupIds).toEqual(["a"]);
});
it("changing display units preserves physical volume depth", () => {
  const m = markup("v", 0, "volume");
  const metric = measurement(m, ratioScale(48, "m"))!;
  const imperial = measurement(m, ratioScale(48, "ft"))!;
  expect(imperial.value * 0.3048 ** 3).toBeCloseTo(metric.value);
});
