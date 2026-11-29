import type { Markup } from "../model";
import { differenceRegion, type DifferenceResult } from "./difference";

export type DifferenceReview = {
  status: Markup["status"];
  note: string;
  include: boolean;
};
export type DifferenceReviews = Record<number, DifferenceReview>;
export const unreviewed: DifferenceReview = {
  status: "Open",
  note: "",
  include: true,
};

/** Review clouds use output PDF coordinates in physical points, not either
 * source's user space. The comparison carries no measurement calibration. */
export function differenceMarkups(
  result: DifferenceResult,
  reviews: DifferenceReviews,
  created: string,
  indices: number[],
): Markup[] {
  return indices
    .filter((index) => (reviews[index] ?? unreviewed).include)
    .map((index) => {
      const region = differenceRegion(result, index),
        review = reviews[index] ?? unreviewed;
      const left = Math.max(0, region.x - result.bounds.x - 3),
        top = Math.max(0, region.y - result.bounds.y - 3),
        right = Math.min(
          result.bounds.width,
          region.x - result.bounds.x + region.width + 3,
        ),
        bottom = Math.min(
          result.bounds.height,
          region.y - result.bounds.y + region.height + 3,
        );
      return {
        id: `drawing-difference-${index + 1}`,
        page: 0,
        kind: "cloud",
        points: [
          { x: left, y: result.bounds.height - bottom },
          { x: right, y: result.bounds.height - top },
        ],
        color: "#c62932",
        width: 1.5,
        fillColor: "#ffda6a",
        fillOpacity: 0.12,
        text: `Difference ${index + 1}: ${region.area.toFixed(2)} mm² of changed pixels at ${result.dpi.toFixed(1)} dpi.\nCandidate visual change; verify against the source drawings.${review.note ? "\n" + review.note : ""}`,
        subject: `Drawing difference ${index + 1}`,
        author: "OpenPlan Studio",
        status: review.status,
        layer: "Drawing differences",
        created,
        depthMeters: 0,
        calibration: { kind: "imported", scale: null },
      };
    });
}
export function differenceRows(
  result: DifferenceResult,
  reviews: DifferenceReviews,
) {
  return Array.from({ length: result.regions.length / 5 }, (_, index) => ({
    ...differenceRegion(result, index),
    ...unreviewed,
    ...reviews[index],
  }));
}
export function differenceCSV(
  result: DifferenceResult,
  reviews: DifferenceReviews,
  sources: [{ name: string; page: number }, { name: string; page: number }],
) {
  const quote = (value: string | number | boolean) => {
    let text = String(value);
    if (typeof value === "string" && /^[=+@\-\t\r]/.test(text))
      text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  };
  const rows: (string | number | boolean)[][] = [
    [
      "Difference",
      "Status",
      "Include cloud",
      "X (mm)",
      "Y (mm)",
      "Width (mm)",
      "Height (mm)",
      "Changed area (mm2)",
      "Analysis dpi",
      "Note",
      "Reference drawing",
      "Reference sheet",
      "Compared drawing",
      "Compared sheet",
      "Color tolerance",
      "Position tolerance (pixels)",
      "Minimum changed area (mm2)",
      "Grouping (mm)",
      "Ignored margin (mm)",
    ],
  ];
  for (const r of differenceRows(result, reviews))
    rows.push([
      r.index + 1,
      r.status,
      r.include,
      (r.x * 25.4) / 72,
      (r.y * 25.4) / 72,
      (r.width * 25.4) / 72,
      (r.height * 25.4) / 72,
      r.area,
      result.dpi,
      r.note,
      sources[0].name,
      sources[0].page,
      sources[1].name,
      sources[1].page,
      result.settings.threshold,
      result.settings.proximity,
      result.settings.minimumArea,
      result.settings.grouping,
      result.settings.margin,
    ]);
  return rows.map((row) => row.map(quote).join(",")).join("\r\n") + "\r\n";
}
