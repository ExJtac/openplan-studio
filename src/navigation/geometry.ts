import type { PageViewport } from "pdfjs-dist";
import type { DestinationView } from "./targets";
export type Box = [number, number, number, number];
export type ViewLocation = {
  page: number;
  zoom: number;
  point: { x: number; y: number };
};
export const minimumZoom = 0.01,
  maximumZoom = 64;
export function destinationLocation(
  view: PageViewport,
  destination: DestinationView | null,
  previous: ViewLocation,
  size: { width: number; height: number },
  content?: Box | null,
) {
  const [left, bottom, right, top] = view.viewBox;
  let zoom = previous.zoom,
    point = { ...previous.point },
    center = false,
    warning = "";
  const available = {
    width: Math.max(1, size.width - 64),
    height: Math.max(1, size.height - 64),
  };
  const kind = destination?.kind;
  const bounds = (box: Box) => {
    const a = [
      ...view.convertToViewportPoint(box[0], box[1]),
      ...view.convertToViewportPoint(box[2], box[3]),
    ];
    return {
      x: Math.min(a[0], a[2]),
      y: Math.min(a[1], a[3]),
      width: Math.abs(a[2] - a[0]),
      height: Math.abs(a[3] - a[1]),
    };
  };
  let box: Box = [left, bottom, right, top];
  if (kind === "FitB" || kind === "FitBH" || kind === "FitBV") {
    if (content) box = content;
    else
      warning =
        "No content bounds were available; fitting the visible paper instead.";
  }
  if (!destination) {
    const p = view.convertToPdfPoint(0, 0);
    point = { x: p[0], y: p[1] };
  } else if (destination.kind === "XYZ") {
    point = {
      x: destination.left ?? previous.point.x,
      y: destination.top ?? previous.point.y,
    };
    zoom = destination.zoom ?? previous.zoom;
  } else if (destination.kind === "FitR" || kind === "Fit" || kind === "FitB") {
    if (destination.kind === "FitR")
      box = [
        destination.left,
        destination.bottom,
        destination.right,
        destination.top,
      ];
    const b = bounds(box);
    zoom = Math.min(available.width / b.width, available.height / b.height);
    const p = view.convertToPdfPoint(b.x + b.width / 2, b.y + b.height / 2);
    point = { x: p[0], y: p[1] };
    center = true;
  } else if (destination.kind === "FitH" || destination.kind === "FitBH") {
    zoom = available.width / bounds(box).width;
    point = { x: box[0], y: destination.top ?? previous.point.y };
  } else if (destination.kind === "FitV" || destination.kind === "FitBV") {
    zoom = available.height / bounds(box).height;
    point = { x: destination.left ?? previous.point.x, y: box[3] };
  }
  const bounded = Math.max(minimumZoom, Math.min(maximumZoom, zoom));
  if (bounded !== zoom)
    warning = `Destination zoom was limited to ${bounded * 100}%.`;
  if (point.x < left || point.x > right || point.y < bottom || point.y > top)
    warning = [
      warning,
      "The target lies outside the visible page crop; scrolling is limited to the visible paper.",
    ]
      .filter(Boolean)
      .join(" ");
  return { zoom: bounded, point, center, warning };
}
