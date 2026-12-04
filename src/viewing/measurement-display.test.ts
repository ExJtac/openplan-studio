import { expect, test } from "vitest";
import {
  formatMeasurement,
  label,
  measurement,
  markupSchema,
  scaleSchema,
  ratioScale,
  scaleForPage,
  type Markup,
} from "../model";
import {
  presetFromScale,
  readScalePresets,
  writeScalePresets,
} from "../scale-presets";

test("fractional lengths round once, reduce fractions and carry inches into feet without changing quantities", () => {
  const scale = {
    ...ratioScale(96, "ft"),
    lengthFormat: "feet-inches" as const,
    fractionDenominator: 32 as const,
    decimalPlaces: 3,
  };
  expect(
    formatMeasurement({ value: 21 + (9 + 13 / 16) / 12, unit: "ft" }, scale),
  ).toBe("21'-9 13/16\"");
  expect(formatMeasurement({ value: 11 + 63 / 64, unit: "in" }, scale)).toBe(
    "1'-0\"",
  );
  expect(formatMeasurement({ value: 1 / 64, unit: "in" }, scale)).toBe(
    "0'-0 1/32\"",
  );
  expect(formatMeasurement({ value: 2.12345, unit: "ft²" }, scale)).toBe(
    "2.123 ft²",
  );
  const m: Markup = {
    id: "measure",
    page: 0,
    kind: "polyline",
    points: [
      { x: 0, y: 0 },
      { x: 9, y: 0 },
      { x: 9, y: 9 },
    ],
    color: "#ff0000",
    width: 2,
    text: "Pipe",
    author: "Test",
    status: "Open",
    layer: "General",
    created: "2026-12-03",
    depthMeters: 0,
    calibration: {
      kind: "page",
      scale: { ...scale, metersPerPointY: scale.metersPerPoint * 2 },
    },
    showCaption: false,
    showLabel: true,
    showSegments: true,
  };
  expect(measurement(m)?.value).toBeCloseTo(3);
  expect(label(m, ratioScale(48, "m"))).toBe("3'-0\"");
  expect(markupSchema.parse(JSON.parse(JSON.stringify(m)))).toEqual(m);
  expect(
    scaleSchema.safeParse({ ...scale, fractionDenominator: 3 }).success,
  ).toBe(false);
  const transferred = scaleForPage(
    scale,
    { userUnit: 1, rotation: 0 },
    { userUnit: 2, rotation: 90 },
  );
  expect(transferred.lengthFormat).toBe("feet-inches");
  expect(transferred.metersPerPoint).toBeCloseTo(scale.metersPerPoint * 2);
  let stored = "";
  const preset = presetFromScale("Architectural", scale, 1, 0);
  writeScalePresets(
    {
      setItem: (_key, value) => {
        stored = value;
      },
    },
    [preset],
  );
  expect(readScalePresets({ getItem: () => stored })[0]).toEqual(preset);
  expect(preset.fractionDenominator).toBe(32);
});
