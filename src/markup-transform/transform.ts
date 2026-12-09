import {
  applyMarkupEdits,
  inverseFrame,
  pointBounds,
  type Frame,
} from "../markup-editing";
import {
  mapMarkupPoints,
  markupGeometryPoints,
  markupSchema,
  transformMarkupCoordinates,
  type Kind,
  type Markup,
  type Point,
  type Project,
} from "../model";
import { isTextMarkupKind } from "../text-markup";
import { transformCaptionPlacements } from "../viewing/measurement-captions";

export const transformAnchors = [
  "center",
  "top-left",
  "top-right",
  "bottom-left",
  "bottom-right",
] as const;
export type TransformAnchor = (typeof transformAnchors)[number];
export type SelectionTransform = {
  // Uniform factor applied to positions; 1 keeps the size.
  scale: number;
  // Degrees clockwise as the sheet is displayed.
  rotation: number;
  // Fixed point of the selection's displayed bounds.
  anchor: TransformAnchor;
};
export const minimumTransformScale = 0.01;
export const maximumTransformScale = 100;

// These kinds store a box that is square to the PDF axes, so they can only
// turn in quarter steps.
const squareKinds: Partial<Record<Kind, string>> = {
  rectangle: "Rectangle",
  ellipse: "Ellipse",
  cloud: "Cloud",
  highlight: "Highlight",
  callout: "Callout",
  "text-box": "Text box",
  image: "Image",
};

export function needsQuarterTurns(marks: Markup[]) {
  return marks.some((m) => squareKinds[m.kind] !== undefined);
}

type Matrix = [number, number, number, number, number, number];
// Apply `first`, then `second`.
function compose(second: number[], first: number[]): Matrix {
  const [a, b, c, d, e, f] = second;
  const [g, h, i, j, k, l] = first;
  return [
    a * g + c * h,
    b * g + d * h,
    a * i + c * j,
    b * i + d * j,
    a * k + c * l + e,
    b * k + d * l + f,
  ];
}

function quarterTurns(rotation: number) {
  const turns = rotation / 90;
  return Number.isInteger(turns) ? ((turns % 4) + 4) % 4 : undefined;
}

export function transformRefusal(
  marks: Markup[],
  { scale, rotation }: Pick<SelectionTransform, "scale" | "rotation">,
) {
  if (!marks.length) return "Select markup to resize or rotate.";
  if (
    !Number.isFinite(scale) ||
    scale < minimumTransformScale ||
    scale > maximumTransformScale
  )
    return `Enter a size from ${minimumTransformScale * 100}% to ${maximumTransformScale * 100}%.`;
  if (!Number.isFinite(rotation) || Math.abs(rotation) > 360)
    return "Enter a rotation from -360° to 360°.";
  if (marks.some((m) => isTextMarkupKind(m.kind)))
    return "Text highlights, underlines, strikeouts and squiggles follow PDF text and cannot be resized or rotated.";
  if (quarterTurns(rotation) === undefined) {
    const square = [
      ...new Set(marks.flatMap((m) => squareKinds[m.kind] ?? [])),
    ];
    if (square.length)
      return `${square.join(", ")} markup stays square to the sheet. Rotate this selection in 90° steps.`;
  }
  return undefined;
}

export type DisplayedBounds = ReturnType<typeof pointBounds>;

// Bounds of the selection as the sheet shows it, in the rendered view.
export function displayedBounds(
  marks: Markup[],
  frame: Frame,
): DisplayedBounds {
  return pointBounds(
    marks.flatMap((m) =>
      markupGeometryPoints(transformMarkupCoordinates(m, frame.transform)),
    ),
  );
}

// The similarity transform in the rendered view.
export function transformViewMatrix(
  { scale, rotation, anchor }: SelectionTransform,
  bounds: DisplayedBounds,
): Matrix {
  const turns = quarterTurns(rotation);
  const radians = (rotation * Math.PI) / 180;
  // Quarter turns use exact unit vectors so boxes stay square to the axes.
  const [cos, sin] =
    turns === undefined
      ? [Math.cos(radians), Math.sin(radians)]
      : [
          [1, 0],
          [0, 1],
          [-1, 0],
          [0, -1],
        ][turns];
  const x = anchor.endsWith("left")
    ? bounds.left
    : anchor.endsWith("right")
      ? bounds.right
      : (bounds.left + bounds.right) / 2;
  const y = anchor.startsWith("top")
    ? bounds.top
    : anchor.startsWith("bottom")
      ? bounds.bottom
      : (bounds.top + bounds.bottom) / 2;
  // The displayed Y axis points down, so this turn is clockwise on screen.
  const a = scale * cos,
    b = scale * sin,
    c = -scale * sin,
    d = scale * cos;
  return [a, b, c, d, x - a * x - c * y, y - b * x - d * y];
}

// The changed fields of each selected markup after one resize and rotation about
// a fixed point of the selection's displayed bounds. Only positions change: line
// weights, lettering sizes, physical heights and calibration stay as they are.
export function transformUpdates(
  marks: Markup[],
  frame: Frame,
  transform: SelectionTransform,
) {
  const refusal = transformRefusal(marks, transform);
  if (refusal) throw new Error(refusal);
  const updates = new Map<string, Partial<Markup>>();
  if (transform.scale === 1 && quarterTurns(transform.rotation) === 0)
    return updates;
  const matrix = compose(
    inverseFrame(frame),
    compose(
      transformViewMatrix(transform, displayedBounds(marks, frame)),
      frame.transform,
    ),
  );
  const [a, b, c, d, e, f] = matrix;
  const map = (p: Point) => ({
    x: a * p.x + c * p.y + e,
    y: b * p.x + d * p.y + f,
  });
  for (const m of marks) {
    const update: Partial<Markup> = {
      ...mapMarkupPoints(m, map),
      ...(m.captionPlacements && {
        captionPlacements: transformCaptionPlacements(
          m.captionPlacements,
          matrix,
        ),
      }),
    };
    if (!markupSchema.safeParse({ ...m, ...update }).success)
      throw new Error(
        "This size or rotation does not leave valid markup geometry.",
      );
    updates.set(m.id, update);
  }
  return updates;
}

// Resize and rotate the selected markups together as one edit.
export function transformMarkups(
  project: Project,
  marks: Markup[],
  frame: Frame,
  transform: SelectionTransform,
): Project {
  const updates = transformUpdates(marks, frame, transform);
  return updates.size ? applyMarkupEdits(project, updates) : project;
}
