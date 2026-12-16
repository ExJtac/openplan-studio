import { hasImageCrop } from "./image-markup/geometry";
import { hasBoxRotation } from "./box-rotation/geometry";
import { hasTextAngle } from "./text-rotation/geometry";
import {
  clipboardImageLimits,
  collectImageAssets,
  hasImageMarkup,
  imageAssetsIssue,
  imageAssetsSchema,
  maxImageClipboardText,
} from "./image-markup/assets";
import { isTextMarkupKind } from "./text-markup";
import { withCaptionPlacement } from "./viewing/measurement-captions";
import {
  groupIssues,
  markupUnits,
  normalizeGroups,
  remapGroups,
} from "./markup-groups";
import { z } from "zod";
import {
  markupSchema,
  hasCutoutField,
  hasAdvancedCutoutGeometry,
  hasEllipseCutoutGeometry,
  hasSegmentArcField,
  hasCalloutGeometry,
  hasTextBoxGeometry,
  isDedicatedArc,
  markupGeometryPoints,
  usesWallArea,
  hasRiseDropField,
  isRadialMeasurementKind,
  requiresCalibrationSnapshot,
  freezeCalibration,
  mapMarkupPoints,
  transformMarkupCoordinates,
  type Markup,
  type Project,
  type Point,
} from "./model";
import type { PageViewport } from "pdfjs-dist";
export type Frame = Pick<PageViewport, "transform" | "width" | "height">;
export function pointBounds(points: Point[]) {
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  };
}
export function sheetMarkups(project: Project, page: number) {
  return project.markups.filter(
    (m) => m.page === page && !project.hiddenLayers.includes(m.layer),
  );
}
export function applyMarkupEdits(
  project: Project,
  updates: Map<string, Partial<Markup>>,
) {
  return {
    ...project,
    markups: project.markups.map((m) => {
      const update = updates.get(m.id);
      if (!update) return m;
      const next = {
        ...(update.points ||
        "cutouts" in update ||
        "segmentArcs" in update ||
        (update.wall && update.wall.closed !== m.wall?.closed)
          ? freezeCalibration(m, project)
          : m),
        ...update,
        id: m.id,
        page: m.page,
      };
      if (m.wall?.closed && next.wall && !next.wall.closed)
        next.captionPlacements = withCaptionPlacement(
          next,
          m.points.length - 1,
        );
      const parsed = markupSchema.safeParse(next);
      if (!parsed.success) throw new Error(parsed.error.issues[0].message);
      return parsed.data;
    }),
  };
}
const clipboardSchema = z
  .object({
    format: z.literal("openplan-markups"),
    version: z.union([
      z.literal(1),
      z.literal(2),
      z.literal(3),
      z.literal(4),
      z.literal(5),
      z.literal(6),
      z.literal(7),
      z.literal(8),
      z.literal(9),
      z.literal(10),
      z.literal(11),
      z.literal(12),
      z.literal(13),
      z.literal(14),
      z.literal(15),
      z.literal(16),
      z.literal(17),
    ]),
    markups: z.array(markupSchema).min(1),
    imageAssets: imageAssetsSchema.optional(),
  })
  .superRefine((data, ctx) => {
    if (data.version < 17 && data.markups.some(hasTextAngle))
      ctx.addIssue({
        code: "custom",
        message: "Turned text notes require clipboard version 17.",
      });
    if (data.version < 16 && data.markups.some(hasBoxRotation))
      ctx.addIssue({
        code: "custom",
        message: "Rotated boxes require clipboard version 16.",
      });
    if (data.version < 15 && data.markups.some(hasImageCrop))
      ctx.addIssue({
        code: "custom",
        message: "Image crops require clipboard version 15.",
      });
    if (
      data.version < 14 &&
      (data.imageAssets !== undefined || data.markups.some(hasImageMarkup))
    )
      ctx.addIssue({
        code: "custom",
        message: "Images require clipboard version 14.",
      });
    const assetIssue = imageAssetsIssue(
      data.markups,
      data.imageAssets,
      clipboardImageLimits,
    );
    if (assetIssue) ctx.addIssue({ code: "custom", message: assetIssue });
    if (data.version < 13 && data.markups.some(hasTextBoxGeometry))
      ctx.addIssue({
        code: "custom",
        message: "Text boxes require clipboard version 13.",
      });
    if (data.version < 12 && data.markups.some(hasCalloutGeometry))
      ctx.addIssue({
        code: "custom",
        message: "Callout markups require clipboard version 12.",
      });
    if (data.version < 11 && data.markups.some(isDedicatedArc))
      ctx.addIssue({
        code: "custom",
        message: "Arc markups require clipboard version 11.",
      });
    if (data.version < 10 && data.markups.some(hasSegmentArcField))
      ctx.addIssue({
        code: "custom",
        message: "Curved Polylength requires clipboard version 10.",
      });
    if (data.version < 9 && data.markups.some(hasEllipseCutoutGeometry))
      ctx.addIssue({
        code: "custom",
        message: "Ellipse cutouts require clipboard version 9.",
      });
    if (data.version < 7 && data.markups.some(usesWallArea))
      ctx.addIssue({
        code: "custom",
        message: "Wall area measurements require clipboard version 7.",
      });
    if (data.version < 6 && data.markups.some(hasCutoutField))
      ctx.addIssue({
        code: "custom",
        message: "Measurement cutouts require clipboard version 6.",
      });
    if (
      data.version >= 6 &&
      data.version < 8 &&
      data.markups.some(hasAdvancedCutoutGeometry)
    )
      ctx.addIssue({
        code: "custom",
        message:
          "Overlapping, touching or edge-crossing cutouts require clipboard version 8.",
      });
    if (data.version < 5 && data.markups.some(hasRiseDropField))
      ctx.addIssue({
        code: "custom",
        message: "Polylength rise/drop requires clipboard version 5.",
      });
    if (
      data.version < 4 &&
      data.markups.some((m) => isRadialMeasurementKind(m.kind))
    )
      ctx.addIssue({
        code: "custom",
        message:
          "Radius and diameter measurements require clipboard version 4.",
      });
    if (data.version < 3 && data.markups.some((m) => isTextMarkupKind(m.kind)))
      ctx.addIssue({
        code: "custom",
        message: "Text annotations require clipboard version 3.",
      });
    if (data.version === 1 && data.markups.some((m) => m.groupPath))
      ctx.addIssue({
        code: "custom",
        message: "Version 1 cannot contain groups.",
      });
    if (
      new Set(data.markups.map((m) => m.id)).size !== data.markups.length ||
      new Set(data.markups.map((m) => m.page)).size !== 1
    )
      ctx.addIssue({
        code: "custom",
        message: "Clipboard markups must have unique identities on one page.",
      });
    for (const message of groupIssues(data.markups))
      ctx.addIssue({ code: "custom", message });
  });
export function captureMarkups(
  project: Project,
  marks: Markup[],
  frame: Frame,
) {
  return normalizeGroups(marks).map((m) => ({
    ...transformMarkupCoordinates(
      freezeCalibration(m, project),
      frame.transform,
    ),
    page: 0,
  }));
}
export function copyMarkups(project: Project, marks: Markup[], frame: Frame) {
  const imageAssets = collectImageAssets(
    marks,
    project.imageAssets,
    undefined,
    clipboardImageLimits,
  );
  const content = JSON.stringify(
    clipboardSchema.parse({
      format: "openplan-markups",
      version: 17,
      markups: captureMarkups(project, marks, frame),
      ...(imageAssets && { imageAssets }),
    }),
  );
  if (content.length > maxImageClipboardText)
    throw new Error(
      "The clipboard is too large. Copy fewer or smaller images.",
    );
  return content;
}
export function inverseFrame(frame: Frame) {
  const [a, b, c, d, e, f] = frame.transform,
    det = a * d - b * c;
  if (!Number.isFinite(det) || det === 0)
    throw new Error("The drawing transform is unavailable.");
  return [
    d / det,
    -b / det,
    -c / det,
    a / det,
    (c * f - d * e) / det,
    (b * e - a * f) / det,
  ];
}
export function pasteMarkups(text: string, frame: Frame, page: number) {
  if (text.length > maxImageClipboardText)
    throw new Error(
      "The clipboard is too large. Copy fewer or smaller images.",
    );
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(
      "The clipboard does not contain OpenPlan markups. Copy markups in OpenPlan first.",
    );
  }
  const parsed = clipboardSchema.safeParse(data);
  if (!parsed.success)
    throw new Error(
      "The clipboard contains unsupported or invalid OpenPlan markup data.",
    );
  return {
    markups: placePaperMarkups(parsed.data.markups, frame, page),
    imageAssets: parsed.data.imageAssets,
  };
}
export function placePaperMarkups(
  marks: Markup[],
  frame: Frame,
  page: number,
  anchor = { x: frame.width / 2, y: frame.height / 2 },
) {
  const source = remapGroups(marks);
  // Copied measurements must carry a fixed calibration; never inherit the destination page's scale.
  if (source.some((m) => requiresCalibrationSnapshot(m.kind) && !m.calibration))
    throw new Error(
      "Copied measurements are missing their calibration snapshots.",
    );
  const bounds = pointBounds(source.flatMap(markupGeometryPoints));
  const dx = anchor.x - (bounds.left + bounds.right) / 2;
  const dy = anchor.y - (bounds.top + bounds.bottom) / 2;
  const inverse = inverseFrame(frame);
  const created = new Date().toISOString();
  return source.map((m) =>
    markupSchema.parse({
      ...transformMarkupCoordinates(
        {
          ...m,
          ...mapMarkupPoints(m, (p) => ({ x: p.x + dx, y: p.y + dy })),
        },
        inverse,
      ),
      id: crypto.randomUUID(),
      created,
      page,
    }),
  );
}
export function duplicateMarkups(
  project: Project,
  marks: Markup[],
  frame: Frame,
) {
  const [a, b, c, d] = inverseFrame(frame),
    created = new Date().toISOString();
  return remapGroups(marks).map((m) =>
    markupSchema.parse({
      ...freezeCalibration(m, project),
      id: crypto.randomUUID(),
      created,
      ...mapMarkupPoints(m, (p) => ({
        x: p.x + (a + c) * 12,
        y: p.y + (b + d) * 12,
      })),
    }),
  );
}
export type Alignment =
  | "left"
  | "center"
  | "right"
  | "top"
  | "middle"
  | "bottom"
  | "horizontal"
  | "vertical";
export function alignMarkups(
  project: Project,
  marks: Markup[],
  frame: Frame,
  alignment: Alignment,
  members = false,
) {
  const units = markupUnits(marks, members);
  if (units.length < 2) return project;
  const bounds = units.map((unit) =>
    pointBounds(
      unit.flatMap((m) =>
        markupGeometryPoints(transformMarkupCoordinates(m, frame.transform)),
      ),
    ),
  );
  const all = pointBounds(
    bounds.flatMap((b) => [
      { x: b.left, y: b.top },
      { x: b.right, y: b.bottom },
    ]),
  );
  const horizontal = ["left", "center", "right", "horizontal"].includes(
    alignment,
  );
  const distributing = ["horizontal", "vertical"].includes(alignment);
  if (distributing && units.length < 3) return project;
  const center = (b: typeof all) =>
    horizontal ? (b.left + b.right) / 2 : (b.top + b.bottom) / 2;
  const indices = units
    .map((_, i) => i)
    .sort((a, b) => center(bounds[a]) - center(bounds[b]));
  const from = center(bounds[indices[0]]),
    to = center(bounds[indices.at(-1)!]);
  const updates = new Map<string, Partial<Markup>>();
  const [a, b, c, d] = inverseFrame(frame);
  for (let i = 0; i < units.length; i++) {
    const v = bounds[i];
    const delta = distributing
      ? from +
        ((to - from) * indices.indexOf(i)) / (units.length - 1) -
        center(v)
      : alignment === "left"
        ? all.left - v.left
        : alignment === "right"
          ? all.right - v.right
          : alignment === "top"
            ? all.top - v.top
            : alignment === "bottom"
              ? all.bottom - v.bottom
              : center(all) - center(v);
    const dx = horizontal ? delta : 0,
      dy = horizontal ? 0 : delta;
    for (const m of units[i])
      updates.set(
        m.id,
        mapMarkupPoints(m, (p) => ({
          x: p.x + a * dx + c * dy,
          y: p.y + b * dx + d * dy,
        })),
      );
  }
  return applyMarkupEdits(project, updates);
}
