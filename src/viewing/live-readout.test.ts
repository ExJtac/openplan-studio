import { expect, test } from "vitest";
import { ratioScale, type Markup, type Scale } from "../model";
import { liveReadout } from "./live-readout";

const draft = (kind: Markup["kind"], points: [number, number][]): Markup => ({
  id: "draft",
  page: 0,
  kind,
  points: points.map(([x, y]) => ({ x, y })),
  color: "#d94841",
  width: 2,
  text: "",
  author: "Reviewer",
  status: "Open",
  layer: "General",
  created: "2026-12-08",
  depthMeters: 1,
});
// 1 pt = 1 in on paper at 1:72, so 72 pt is 72 in, or 6 ft.
const feet: Scale = { ...ratioScale(72, "ft", 1), decimalPlaces: 2 };
const read = (m: Markup, scale?: Scale) =>
  Object.fromEntries(liveReadout(m, scale).map((l) => [l.name, l.value]));

test("a length draft reports one calibrated length", () => {
  expect(
    liveReadout(
      draft("length", [
        [0, 0],
        [72, 0],
      ]),
      feet,
    ),
  ).toEqual([{ name: "Length", value: "6 ft" }]);
});

test("a polylength draft reports the hover segment, running total and turn angle", () => {
  const two = draft("polyline", [
    [0, 0],
    [72, 0],
  ]);
  expect(read(two, feet)).toEqual({ Segment: "6 ft", Total: "6 ft" });
  const three = { ...two, points: [...two.points, { x: 72, y: 36 }] };
  expect(read(three, feet)).toEqual({
    Segment: "3 ft",
    Total: "9 ft",
    Angle: "90 °",
  });
});

test("an area draft withholds the area until the hover point closes a region", () => {
  const two = draft("area", [
    [0, 0],
    [72, 0],
  ]);
  expect(read(two, feet)).toEqual({ Segment: "6 ft" });
  const three = { ...two, points: [...two.points, { x: 72, y: 72 }] };
  expect(read(three, feet)).toEqual({
    Segment: "6 ft",
    Area: "18 ft²",
    Angle: "90 °",
  });
});

test("display precision and independent axes come from the resolved calibration", () => {
  const stretched: Scale = {
    ...feet,
    metersPerPointY: feet.metersPerPoint * 2,
    decimalPlaces: 3,
  };
  const m = draft("polyline", [
    [0, 0],
    [10, 0],
    [10, 10],
  ]);
  expect(read(m, stretched)).toEqual({
    Segment: "1.667 ft",
    Total: "2.5 ft",
    Angle: "90 °",
  });
  // A fixed region calibration wins over the page scale.
  const region = {
    ...m,
    calibration: { kind: "region", id: "r", name: "Detail", scale: feet },
  } satisfies Markup;
  expect(read(region, stretched).Total).toBe("1.67 ft");
});

test("a missing or unresolved scale is named instead of a number", () => {
  const m = draft("polyline", [
    [0, 0],
    [72, 0],
    [72, 72],
  ]);
  expect(liveReadout(m)).toEqual([
    { name: "Scale", value: "Missing page scale" },
  ]);
  expect(
    liveReadout(
      {
        ...m,
        calibration: { kind: "unresolved", reason: "crossing", regionIds: [] },
      },
      feet,
    ),
  ).toEqual([
    { name: "Scale", value: "Measurement crosses a scale-region boundary" },
  ]);
});

test("angles need no scale, radial tools report one value, and other drafts stay silent", () => {
  const corner: [number, number][] = [
    [72, 0],
    [0, 0],
    [0, 72],
  ];
  expect(liveReadout(draft("angle", corner))).toEqual([
    { name: "Angle", value: "90 °" },
  ]);
  expect(liveReadout(draft("angle", corner.slice(0, 2)))).toEqual([]);
  expect(
    liveReadout(
      draft("radius", [
        [0, 0],
        [72, 0],
      ]),
      feet,
    ),
  ).toEqual([{ name: "Radius", value: "6 ft" }]);
  expect(liveReadout(draft("radius", [[0, 0]]), feet)).toEqual([]);
  expect(liveReadout(draft("count", [[0, 0]]), feet)).toEqual([]);
  expect(
    liveReadout(
      draft("rectangle" as Markup["kind"], [
        [0, 0],
        [72, 72],
      ]),
      feet,
    ),
  ).toEqual([]);
});
