import { textMarkupKinds, textQuads, isTextMarkupKind } from "./text-markup";
import { z } from "zod";
import { groupIssues, normalizeGroups } from "./markup-groups";
import {
  polygonArea,
  polygonContains,
  usesAdvancedPolygonCutouts,
  resolveCutoutMaterial,
} from "./polygon-geometry";
import type { Cutout } from "./polygon-geometry";
import { closesMarkupPath, enclosesMarkupArea } from "./measurement-geometry";
import {
  hasMeasurementCaptions,
  segmentCaptionCount,
  transformCaptionPlacements,
} from "./viewing/measurement-captions";
import {
  arcExtrema,
  arcInsideBox,
  arcLength,
  arcTouchesBox,
  resolveArc,
  type SegmentArc,
} from "./viewing/arc-segment";
import { boxedTextBoundsPoints, resolveBoxedText } from "./callout/geometry";
import { isBoxedTextKind } from "./callout/markup";
import {
  hasImageMarkup,
  imageAssetIdSchema,
  imageAssetsIssue,
  imageAssetsSchema,
} from "./image-markup/assets";
import {
  hasImageCrop,
  imageCropSchema,
  imageFrame,
} from "./image-markup/geometry";
import {
  boxAngleSchema,
  boxCorners,
  hasBoxRotation,
  squareFrameCorners,
  mapBoxAngle,
  storesBoxAngle,
} from "./box-rotation/geometry";
import {
  hasTextAngle,
  mapTextAngle,
  textAngleSchema,
} from "./text-rotation/geometry";
export const pointSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
});
export type Point = z.infer<typeof pointSchema>;
export const kinds = [
  ...textMarkupKinds,
  "line",
  "arrow",
  "rectangle",
  "ellipse",
  "arc",
  "cloud",
  "pen",
  "highlight",
  "text",
  "callout",
  "text-box",
  "image",
  "length",
  "polyline",
  "area",
  "perimeter",
  "angle",
  "count",
  "volume",
  "wall-area",
  "polygon",
  "path",
  "radius",
  "diameter",
] as const;
export type Kind = (typeof kinds)[number];
export type Tool =
  | Kind
  | "select"
  | "text-select"
  | "hand"
  | "calibrate"
  | "region"
  | "snapshot";
export function isRadialMeasurementKind(
  kind: unknown,
): kind is "radius" | "diameter" {
  return kind === "radius" || kind === "diameter";
}
export function hasRiseDropField(markup: unknown): boolean {
  return !!markup && typeof markup === "object" && "riseDropMeters" in markup;
}
const invalidArcGeometryMessage =
  "An arc needs distinct endpoints, a midpoint off their line, and an outline within the PDF coordinate range.";
export function isDedicatedArc(markup: unknown): boolean {
  return (
    !!markup &&
    typeof markup === "object" &&
    "kind" in markup &&
    markup.kind === "arc"
  );
}
export function hasSegmentArcField(markup: unknown): boolean {
  return !!markup && typeof markup === "object" && "segmentArcs" in markup;
}
export function hasCalloutGeometry(markup: unknown): boolean {
  return (
    !!markup &&
    typeof markup === "object" &&
    ("callout" in markup || ("kind" in markup && markup.kind === "callout"))
  );
}
export function hasTextBoxGeometry(markup: unknown): boolean {
  return (
    !!markup &&
    typeof markup === "object" &&
    ("textBox" in markup || ("kind" in markup && markup.kind === "text-box"))
  );
}
export function hasCutoutField(markup: unknown): boolean {
  return !!markup && typeof markup === "object" && "cutouts" in markup;
}
const polygonCutterSchema = z.array(pointSchema).min(3);
const ellipseCutterSchema = z.object({
  kind: z.literal("ellipse"),
  center: pointSchema,
  axisA: pointSchema,
  axisB: pointSchema,
});
const cuttersSchema = z
  .array(z.union([polygonCutterSchema, ellipseCutterSchema]))
  .min(1);
const cutoutGeometrySchema = z.object({
  points: z.array(pointSchema),
  cutouts: z.array(polygonCutterSchema).min(1),
});
export function hasEllipseCutoutGeometry(markup: unknown) {
  return (
    !!markup &&
    typeof markup === "object" &&
    "cutouts" in markup &&
    Array.isArray(markup.cutouts) &&
    markup.cutouts.some(
      (cutout) =>
        !!cutout &&
        typeof cutout === "object" &&
        "kind" in cutout &&
        cutout.kind === "ellipse",
    )
  );
}
export function hasAdvancedCutoutGeometry(markup: unknown) {
  if (!hasCutoutField(markup)) return false;
  const parsed = cutoutGeometrySchema.safeParse(markup);
  return (
    parsed.success &&
    usesAdvancedPolygonCutouts(parsed.data.points, parsed.data.cutouts)
  );
}
export function usesWallArea(markup: unknown): boolean {
  return (
    !!markup &&
    typeof markup === "object" &&
    ("wall" in markup || ("kind" in markup && markup.kind === "wall-area"))
  );
}
export function supportsCutouts(kind: Kind) {
  return kind === "area" || kind === "volume";
}
export const units = { ft: 0.3048, in: 0.0254, m: 1, mm: 0.001 };
export type Unit = keyof typeof units;
const positiveDistance = z.number().positive().finite();
const wallOpeningSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1),
  widthMeters: positiveDistance,
  heightMeters: positiveDistance,
  count: z.number().int().positive(),
});
const wallOpeningArea = (opening: z.infer<typeof wallOpeningSchema>) =>
  opening.widthMeters * opening.heightMeters * opening.count;
const totalOpeningArea = (openings: z.infer<typeof wallOpeningSchema>[]) =>
  openings.reduce((sum, opening) => sum + wallOpeningArea(opening), 0);
export const wallDimensionsSchema = z
  .object({
    heightMeters: positiveDistance.nullable(),
    closed: z.boolean(),
    openings: z.array(wallOpeningSchema),
  })
  .superRefine(({ openings }, ctx) => {
    if (new Set(openings.map((opening) => opening.id)).size !== openings.length)
      ctx.addIssue({
        code: "custom",
        path: ["openings"],
        message: "Wall opening IDs must be unique.",
      });
    if (!Number.isFinite(totalOpeningArea(openings)))
      ctx.addIssue({
        code: "custom",
        path: ["openings"],
        message: "The total opening area must be finite.",
      });
  });
export type WallDimensions = z.infer<typeof wallDimensionsSchema>;
// Remove binary conversion noise from editable text without changing metres.
export function physicalDistanceText(meters: number, unit: Unit) {
  return String(Number((meters / units[unit]).toPrecision(15)));
}
export const measurementDisplaySchema = z.object({
  lengthFormat: z.enum(["decimal", "feet-inches"]).optional(),
  decimalPlaces: z.number().int().min(0).max(6).optional(),
  fractionDenominator: z
    .union([
      z.literal(1),
      z.literal(2),
      z.literal(4),
      z.literal(8),
      z.literal(16),
      z.literal(32),
      z.literal(64),
    ])
    .optional(),
});
export const scaleSchema = measurementDisplaySchema.extend({
  metersPerPoint: z.number().positive().finite(),
  metersPerPointY: z.number().positive().finite().optional(),
  unit: z.enum(["ft", "in", "m", "mm"]),
  label: z.string(),
});
export type Scale = z.infer<typeof scaleSchema>;
export const calibrationSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("page"), scale: scaleSchema.nullable() }),
  z.object({ kind: z.literal("imported"), scale: scaleSchema.nullable() }),
  z.object({
    kind: z.literal("region"),
    id: z.string().min(1),
    name: z.string(),
    scale: scaleSchema,
  }),
  z.object({
    kind: z.literal("unresolved"),
    reason: z.enum(["overlap", "crossing", "missing", "unsupported"]),
    regionIds: z.array(z.string()),
  }),
]);
export type Calibration = z.infer<typeof calibrationSchema>;
const captionPlacementSchema = z.object({
  // PDF-space displacement from the caption's geometry midpoint.
  offset: pointSchema,
  // PDF-space baseline direction counterclockwise from positive X.
  rotation: z.number().min(-180).lt(180),
  alignment: z.enum(["start", "middle"]),
});
export type CaptionPlacement = z.infer<typeof captionPlacementSchema>;
const boxedTextStyleSchema = z.object({
  fontSize: z.number().positive().finite(),
  alignment: z.enum(["left", "center", "right"]),
});
export type BoxedTextStyle = z.infer<typeof boxedTextStyleSchema>;
export const markupSchema = z
  .object({
    id: z.string().min(1),
    page: z.number().int().nonnegative(),
    kind: z.enum(kinds),
    points: z.array(pointSchema).min(1),
    callout: boxedTextStyleSchema.optional(),
    textBox: boxedTextStyleSchema.optional(),
    imageAssetId: imageAssetIdSchema.optional(),
    imageCrop: imageCropSchema.optional(),
    boxAngle: boxAngleSchema.optional(),
    textAngle: textAngleSchema.optional(),
    wall: wallDimensionsSchema.optional(),
    cutouts: cuttersSchema.optional(),
    segmentArcs: z
      .record(
        z.string().regex(/^(0|[1-9]\d*)$/),
        z.object({
          midpoint: pointSchema,
          halfSweep: z.number().gt(0).lt(Math.PI),
        }),
      )
      .optional(),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    width: z.number().nonnegative().finite(),
    opacity: z.number().min(0).max(1).optional(),
    fillColor: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .optional(),
    fillOpacity: z.number().min(0).max(1).optional(),
    dash: z
      .array(z.number().nonnegative().finite())
      .refine(
        (values) => values.length === 0 || values.some((v) => v > 0),
        "Dash pattern must include a positive segment.",
      )
      .optional(),
    showCaption: z.boolean().optional(),
    showLabel: z.boolean().optional(),
    showSegments: z.boolean().optional(),
    captionPlacements: z
      .object({
        total: captionPlacementSchema.optional(),
        segments: z
          .record(z.string().regex(/^(0|[1-9]\d*)$/), captionPlacementSchema)
          .optional(),
      })
      .optional(),
    text: z.string(),
    subject: z.string().optional(),
    author: z.string(),
    status: z.enum(["Open", "Accepted", "Rejected", "Resolved"]),
    layer: z.string(),
    created: z.string(),
    depthMeters: z.number().nonnegative().finite(),
    riseDropMeters: z.number().nonnegative().finite().optional(),
    calibration: calibrationSchema.optional(),
    groupPath: z
      .array(
        z.object({ id: z.string().min(1), name: z.string().trim().min(1) }),
      )
      .min(1)
      .optional(),
  })
  .superRefine((m, ctx) => {
    if (m.kind === "callout" ? !m.callout : "callout" in m)
      ctx.addIssue({
        code: "custom",
        path: ["callout"],
        message:
          "Callout text styling is required and belongs only to Callout.",
      });
    if (m.kind === "text-box" ? !m.textBox : "textBox" in m)
      ctx.addIssue({
        code: "custom",
        path: ["textBox"],
        message: "Text boxes require their own text size and alignment.",
      });
    if (m.kind === "image" ? !m.imageAssetId : m.imageAssetId !== undefined)
      ctx.addIssue({
        code: "custom",
        path: ["imageAssetId"],
        message: "Image markup requires an original image asset.",
      });
    if (m.imageCrop && m.kind !== "image")
      ctx.addIssue({
        code: "custom",
        path: ["imageCrop"],
        message: "Image crop belongs only to an Image markup.",
      });
    if (m.boxAngle !== undefined && !storesBoxAngle(m.kind))
      ctx.addIssue({
        code: "custom",
        path: ["boxAngle"],
        message:
          "A box angle belongs only to Rectangle, Ellipse, Cloud and Highlight.",
      });
    if (m.textAngle !== undefined && m.kind !== "text")
      ctx.addIssue({
        code: "custom",
        path: ["textAngle"],
        message: "A text angle belongs only to a point Text note.",
      });
    if (m.kind === "wall-area" ? !m.wall : "wall" in m)
      ctx.addIssue({
        code: "custom",
        path: ["wall"],
        message:
          "Wall dimensions belong to a Wall area measurement and are required for it.",
      });
    if (m.wall?.closed && !canCloseWall(m.points))
      ctx.addIssue({
        code: "custom",
        path: ["wall", "closed"],
        message:
          "A closed wall needs three distinct corners and separate first and last points.",
      });
    if (
      m.kind === "wall-area" &&
      m.points.some(
        (p, i) =>
          i > 0 && p.x === m.points[i - 1].x && p.y === m.points[i - 1].y,
      )
    )
      ctx.addIssue({
        code: "custom",
        path: ["points"],
        message: "Choose distinct points for each wall segment.",
      });
    if (m.cutouts) {
      const material = supportsCutouts(m.kind)
        ? resolveCutoutMaterial(m.points, m.cutouts)
        : {
            ok: false as const,
            message: "Cutouts belong to Area and Volume measurements.",
          };
      const message = material.ok ? null : material.message;
      if (message) ctx.addIssue({ code: "custom", path: ["cutouts"], message });
    }
    if (
      m.kind === "arc" &&
      (!m.segmentArcs?.[0] || Object.keys(m.segmentArcs).length !== 1)
    )
      ctx.addIssue({
        code: "custom",
        path: ["segmentArcs"],
        message: "An Arc markup requires exactly one curved segment.",
      });
    if (m.segmentArcs) {
      const entries = Object.entries(m.segmentArcs);
      if (m.kind !== "arc" && (m.kind !== "polyline" || !entries.length))
        ctx.addIssue({
          code: "custom",
          path: ["segmentArcs"],
          message: "Curves must belong to existing Polylength segments.",
        });
      for (const [key, arc] of entries) {
        const index = Number(key);
        if (
          index >= m.points.length - 1 ||
          !resolveArc(m.points[index], m.points[index + 1], arc)
        )
          ctx.addIssue({
            code: "custom",
            path: ["segmentArcs", key],
            message: invalidArcGeometryMessage,
          });
      }
    }
    if (hasRiseDropField(m) && m.kind !== "polyline")
      ctx.addIssue({
        code: "custom",
        path: ["riseDropMeters"],
        message: "Rise/drop belongs to a polylength measurement.",
      });
    if (
      m.captionPlacements &&
      (!hasMeasurementCaptions(m.kind) ||
        Object.keys(m.captionPlacements.segments ?? {}).some(
          (index) => Number(index) >= segmentCaptionCount(m),
        ))
    )
      ctx.addIssue({
        code: "custom",
        path: ["captionPlacements"],
        message:
          "Caption placement must refer to an existing measurement caption.",
      });
    if (isTextMarkupKind(m.kind)) {
      try {
        textQuads(m.points);
      } catch (error) {
        ctx.addIssue({
          code: "custom",
          message: error instanceof Error ? error.message : String(error),
        });
      }
      return;
    }
    if (isBoxedTextKind(m.kind) || m.kind === "image") {
      const geometry =
        m.kind === "image"
          ? imageFrame(m.points)
          : resolveBoxedText(m.kind, m.points);
      if (!geometry.ok)
        ctx.addIssue({
          code: "custom",
          path: ["points"],
          message: geometry.message,
        });
      return;
    }
    const min = ["area", "perimeter", "angle", "volume", "polygon"].includes(
      m.kind,
    )
      ? 3
      : ["text", "count"].includes(m.kind)
        ? 1
        : 2;
    const variable = [
      "pen",
      "polyline",
      "area",
      "perimeter",
      "volume",
      "wall-area",
      "polygon",
      "path",
    ].includes(m.kind);
    if (m.points.length < min || (!variable && m.points.length !== min))
      ctx.addIssue({
        code: "custom",
        message: `${m.kind} requires ${variable ? "at least " : "exactly "}${min} points`,
      });
    if (
      isRadialMeasurementKind(m.kind) &&
      m.points.length === 2 &&
      m.points[0].x === m.points[1].x &&
      m.points[0].y === m.points[1].y
    )
      ctx.addIssue({
        code: "custom",
        path: ["points"],
        message: "Choose two distinct points for this dimension.",
      });
  });
export type Markup = z.infer<typeof markupSchema>;
export function markupArc(
  markup: Pick<Markup, "points" | "segmentArcs">,
  index: number,
) {
  const arc = markup.segmentArcs?.[index];
  return arc && markup.points[index + 1]
    ? resolveArc(markup.points[index], markup.points[index + 1], arc)
    : null;
}
export function withSegmentArc(
  markup: Markup,
  index: number,
  arc?: SegmentArc,
): Markup["segmentArcs"] {
  const arcs = { ...markup.segmentArcs };
  if (arc) arcs[index] = arc;
  else delete arcs[index];
  return Object.keys(arcs).length ? arcs : undefined;
}
export function markupGeometryPoints(markup: Markup) {
  if (markup.kind === "image") {
    const geometry = imageFrame(markup.points);
    return geometry.ok ? geometry.corners : markup.points;
  }
  if (isBoxedTextKind(markup.kind)) {
    const geometry = resolveBoxedText(markup.kind, markup.points);
    return geometry.ok ? boxedTextBoundsPoints(geometry) : markup.points;
  }
  if (markup.boxAngle !== undefined)
    return boxCorners(markup.points, markup.boxAngle);
  if (!markup.segmentArcs) return markup.points;
  return [
    ...markup.points,
    ...Object.keys(markup.segmentArcs).flatMap((key) => {
      const arc = markupArc(markup, Number(key));
      return arc ? arcExtrema(arc) : [];
    }),
  ];
}
export function cutoutMaterial(markup: Pick<Markup, "points" | "cutouts">) {
  return markup.cutouts
    ? resolveCutoutMaterial(markup.points, markup.cutouts)
    : null;
}
export const annotationSourceSchema = z.object({
  page: z.number().int().nonnegative(),
  ref: z.string().regex(/^\d+ \d+ R$/),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  scope: z.enum(["annotation", "document"]).optional(),
});
export type AnnotationSource = z.infer<typeof annotationSourceSchema>;
export const cropBoxSchema = z
  .object({
    x: z.number().finite(),
    y: z.number().finite(),
    width: z.number().positive().finite(),
    height: z.number().positive().finite(),
  })
  .refine(
    (b) => Number.isFinite(b.x + b.width) && Number.isFinite(b.y + b.height),
    "Crop coordinates must be finite.",
  );
export type CropBox = z.infer<typeof cropBoxSchema>;
export const scaleRegionSchema = z.object({
  id: z.string().min(1),
  page: z.number().int().nonnegative(),
  name: z.string().min(1),
  bounds: cropBoxSchema,
  scale: scaleSchema,
});
export type ScaleRegion = z.infer<typeof scaleRegionSchema>;
export const viewportSourceSchema = z.object({
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  array: z.boolean(),
  entries: z
    .array(
      z.object({
        index: z.number().int().nonnegative(),
        regionId: z.string().min(1).optional(),
        pageDefault: z.boolean().optional(),
        name: z.string(),
        bounds: cropBoxSchema.optional(),
        reason: z.string().optional(),
      }),
    )
    .refine(
      (entries) => entries.every((e, i) => e.index === i),
      "Viewport source order must be contiguous.",
    ),
});
export type ViewportSource = z.infer<typeof viewportSourceSchema>;
const sourceDocumentSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]+$/),
  name: z.string().min(1),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  pageCount: z.number().int().positive(),
});
const currentProjectVersion = 25;
const currentProjectSchema = z
  .object({
    format: z.literal("openplan-studio"),
    version: z.literal(currentProjectVersion),
    viewportSources: z
      .record(z.string().regex(/^(0|[1-9]\d*)$/), viewportSourceSchema)
      .default({}),
    regionSelection: z
      .record(z.string().regex(/^(0|[1-9]\d*)$/), z.enum(["strict", "pdf"]))
      .default({}),
    scaleRegions: z.array(scaleRegionSchema).default([]),
    crops: z
      .record(z.string().regex(/^(0|[1-9]\d*)$/), cropBoxSchema)
      .default({}),
    sourceDocuments: z.array(sourceDocumentSchema).min(1).optional(),
    sheetRevisions: z
      .array(
        z.object({
          previous: z.number().int().nonnegative(),
          revised: z.number().int().nonnegative(),
          created: z.string(),
          copiedMarkups: z.boolean(),
          alignment: z.enum(["paper", "coordinates"]),
          scales: z.enum(["revised", "previous"]),
        }),
      )
      .default([]),
    pageSources: z
      .array(
        z.object({
          sourceId: z.string().regex(/^[a-zA-Z0-9_-]+$/),
          page: z.number().int().nonnegative(),
        }),
      )
      .min(1)
      .optional(),
    documentDigest: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    pageOrder: z.array(z.number().int().nonnegative()).min(1).optional(),
    name: z.string(),
    markups: z.array(markupSchema),
    imageAssets: imageAssetsSchema.optional(),
    annotationSources: z.array(annotationSourceSchema).default([]),
    scales: z.record(z.string().regex(/^(0|[1-9]\d*)$/), scaleSchema),
    hiddenLayers: z.array(z.string()),
    rotations: z.record(
      z.string().regex(/^(0|[1-9]\d*)$/),
      z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
    ),
  })
  .superRefine((project, ctx) => {
    const assetIssue = imageAssetsIssue(project.markups, project.imageAssets);
    if (assetIssue)
      ctx.addIssue({
        code: "custom",
        path: ["imageAssets"],
        message: assetIssue,
      });
    if (
      new Set(project.scaleRegions.map((r) => r.id)).size !==
      project.scaleRegions.length
    )
      ctx.addIssue({
        code: "custom",
        path: ["scaleRegions"],
        message: "Scale region IDs must be unique.",
      });
    if (
      !!project.sourceDocuments !== !!project.documentDigest ||
      !!project.sourceDocuments !== !!project.pageSources
    )
      ctx.addIssue({
        code: "custom",
        message:
          "Source documents, page associations and working PDF digest must be recorded together.",
      });
    const revisions = new Set<number>();
    for (const revision of project.sheetRevisions) {
      if (
        revision.previous >= revision.revised ||
        revisions.has(revision.revised) ||
        !project.pageSources
      )
        ctx.addIssue({
          code: "custom",
          path: ["sheetRevisions"],
          message:
            "Each revision must replace an earlier working page and have one recorded predecessor in an archived project.",
        });
      revisions.add(revision.revised);
    }
    const sources = new Map<string, number>();
    for (const source of project.sourceDocuments ?? []) {
      if (sources.has(source.id))
        ctx.addIssue({
          code: "custom",
          path: ["sourceDocuments"],
          message: "Source documents must have unique IDs.",
        });
      sources.set(source.id, source.pageCount);
    }
    for (const [index, source] of (project.pageSources ?? []).entries()) {
      const count = sources.get(source.sourceId);
      if (count === undefined || source.page >= count)
        ctx.addIssue({
          code: "custom",
          path: ["pageSources", index],
          message:
            "A working page must identify a page in an archived original PDF.",
        });
    }

    if (
      project.pageOrder &&
      new Set(project.pageOrder).size !== project.pageOrder.length
    )
      ctx.addIssue({
        code: "custom",
        path: ["pageOrder"],
        message: "Each source page may appear only once in the sheet order.",
      });
    for (const [page, source] of Object.entries(project.viewportSources)) {
      const sourceIds = source.entries.flatMap((e) =>
        e.regionId ? [e.regionId] : [],
      );
      if (
        new Set(sourceIds).size !== sourceIds.length ||
        source.entries.filter((e) => e.pageDefault).length > 1 ||
        source.entries.some((e) => e.regionId && e.pageDefault) ||
        source.entries.some(
          (e) =>
            e.regionId &&
            project.scaleRegions.some(
              (r) => r.id === e.regionId && r.page !== Number(page),
            ),
        )
      )
        ctx.addIssue({
          code: "custom",
          message:
            "Viewport source associations must be unique and belong to their source page.",
        });
    }
    const refs = new Set<string>();
    project.annotationSources.forEach((source, index) => {
      const key = source.page + ":" + source.ref;
      if (refs.has(key))
        ctx.addIssue({
          code: "custom",
          path: ["annotationSources", index],
          message: "Imported annotation sources must be unique.",
        });
      refs.add(key);
    });
    for (const message of groupIssues(project.markups))
      ctx.addIssue({ code: "custom", path: ["markups"], message });
    const ids = new Set<string>();
    project.markups.forEach((markup, index) => {
      if (ids.has(markup.id))
        ctx.addIssue({
          code: "custom",
          path: ["markups", index, "id"],
          message: "Markup IDs must be unique.",
        });
      ids.add(markup.id);
    });
  });
const upgradeLegacyProject = (value: unknown) => {
  if (value && typeof value === "object" && "version" in value) {
    const legacy = value as Record<string, unknown>;
    if (legacy.version === 9) return value;
    if (
      Array.isArray(legacy.markups) &&
      legacy.markups.some(
        (m) => m && typeof m === "object" && isTextMarkupKind(m.kind),
      )
    )
      return value;
    if (legacy.version === 8) return { ...legacy, version: 9 };
    if (
      Array.isArray(legacy.markups) &&
      legacy.markups.some((m) => m && typeof m === "object" && "groupPath" in m)
    )
      return value;
    if (legacy.version === 7) return { ...legacy, version: 9 };
    if (
      [legacy.viewportSources, legacy.regionSelection].some(
        (v) =>
          v !== undefined &&
          (!v ||
            typeof v !== "object" ||
            Array.isArray(v) ||
            Object.keys(v).length),
      )
    )
      return value;
    if (
      Array.isArray(legacy.markups) &&
      legacy.markups.some((m) => m?.calibration?.reason === "unsupported")
    )
      return value;
    if (legacy.version === 6) return { ...legacy, version: 9 };
    if (
      legacy.scaleRegions !== undefined &&
      (!Array.isArray(legacy.scaleRegions) || legacy.scaleRegions.length)
    )
      return value;
    if (
      legacy.markups &&
      Array.isArray(legacy.markups) &&
      legacy.markups.some(
        (m) => m && typeof m === "object" && "calibration" in m,
      )
    )
      return value;
    if (
      legacy.scales &&
      typeof legacy.scales === "object" &&
      Object.values(legacy.scales).some(
        (s) => s && typeof s === "object" && "metersPerPointY" in s,
      )
    )
      return value;
    if (legacy.version === 5) return { ...legacy, version: 9 };
    if (
      legacy.crops !== undefined &&
      (!legacy.crops ||
        typeof legacy.crops !== "object" ||
        Array.isArray(legacy.crops) ||
        Object.keys(legacy.crops).length)
    )
      return value;
    if (legacy.version === 4) return { ...legacy, version: 9 };
    if (
      legacy.sourceDocuments !== undefined ||
      legacy.documentDigest !== undefined
    )
      return value;
    if (legacy.version === 3) return { ...legacy, version: 9 };
    if (legacy.pageOrder !== undefined) return value;
    if (
      legacy.version === 2 ||
      (legacy.version === 1 &&
        (legacy.annotationSources === undefined ||
          (Array.isArray(legacy.annotationSources) &&
            legacy.annotationSources.length === 0)))
    )
      return { ...legacy, version: 9 };
  }
  return value;
};
// Interpret the old contiguous ranges once at the project-file boundary.
const legacySourcesSchema = z
  .array(
    sourceDocumentSchema.extend({ pageStart: z.number().int().nonnegative() }),
  )
  .min(1)
  .refine((sources) => {
    let next = 0;
    return sources.every((source) => {
      const valid = source.pageStart === next;
      next += source.pageCount;
      return valid;
    });
  }, "Legacy source ranges must be contiguous.");
export const projectSchema = z
  .preprocess((value, ctx) => {
    if (value && typeof value === "object" && "version" in value) {
      if (value.version === currentProjectVersion) return value;
      const markups =
        "markups" in value && Array.isArray(value.markups) ? value.markups : [];
      if (markups.some(hasTextAngle)) {
        ctx.addIssue({
          code: "custom",
          path: ["markups"],
          message: "Turned text notes require project format 25.",
        });
        return z.NEVER;
      }
      if (value.version === 24)
        return { ...value, version: currentProjectVersion };
      if (markups.some(hasBoxRotation)) {
        ctx.addIssue({
          code: "custom",
          path: ["markups"],
          message: "Rotated boxes require project format 24.",
        });
        return z.NEVER;
      }
      if (value.version === 23)
        return { ...value, version: currentProjectVersion };
      if (markups.some(hasImageCrop)) {
        ctx.addIssue({
          code: "custom",
          path: ["markups"],
          message: "Image crops require project format 23.",
        });
        return z.NEVER;
      }
      if (value.version === 22)
        return { ...value, version: currentProjectVersion };
      if (
        ("imageAssets" in value && value.imageAssets !== undefined) ||
        markups.some(hasImageMarkup)
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["markups"],
          message: "Images require project format 22.",
        });
        return z.NEVER;
      }
      if (value.version === 21)
        return { ...value, version: currentProjectVersion };
      if (markups.some(hasTextBoxGeometry)) {
        ctx.addIssue({
          code: "custom",
          path: ["markups"],
          message: "Text boxes require project format 21.",
        });
        return z.NEVER;
      }
      if (value.version === 20)
        return { ...value, version: currentProjectVersion };
      if (markups.some(hasCalloutGeometry)) {
        ctx.addIssue({
          code: "custom",
          path: ["markups"],
          message: "Callout markups require project format 20.",
        });
        return z.NEVER;
      }
      if (value.version === 19)
        return { ...value, version: currentProjectVersion };
      if (markups.some(isDedicatedArc)) {
        ctx.addIssue({
          code: "custom",
          path: ["markups"],
          message: "Arc markups require project format 19.",
        });
        return z.NEVER;
      }
      if (value.version === 18)
        return { ...value, version: currentProjectVersion };
      if (markups.some(hasSegmentArcField)) {
        ctx.addIssue({
          code: "custom",
          path: ["markups"],
          message: "Curved Polylength requires project format 18.",
        });
        return z.NEVER;
      }
      if (value.version === 17)
        return { ...value, version: currentProjectVersion };
      if (markups.some(hasEllipseCutoutGeometry)) {
        ctx.addIssue({
          code: "custom",
          path: ["markups"],
          message: "Ellipse cutouts require project format 17.",
        });
        return z.NEVER;
      }
      if (value.version === 16)
        return { ...value, version: currentProjectVersion };
      if (
        (value.version === 14 || value.version === 15) &&
        markups.some(hasAdvancedCutoutGeometry)
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["markups"],
          message:
            "Overlapping, touching or edge-crossing cutouts require project format 16.",
        });
        return z.NEVER;
      }
      if (value.version === 15)
        return { ...value, version: currentProjectVersion };
      if (markups.some(usesWallArea)) {
        ctx.addIssue({
          code: "custom",
          path: ["markups"],
          message: "Wall area measurements require project format 15.",
        });
        return z.NEVER;
      }
      if (value.version === 14)
        return { ...value, version: currentProjectVersion };
      if (markups.some(hasCutoutField)) {
        ctx.addIssue({
          code: "custom",
          path: ["markups"],
          message: "Measurement cutouts require project format 14.",
        });
        return z.NEVER;
      }
      if (value.version === 13)
        return { ...value, version: currentProjectVersion };
      if (markups.some(hasRiseDropField)) {
        ctx.addIssue({
          code: "custom",
          path: ["markups"],
          message: "Polylength rise/drop requires project format 13.",
        });
        return z.NEVER;
      }
      if (value.version === 12)
        return { ...value, version: currentProjectVersion };
      if (
        markups.some(
          (m) => m && typeof m === "object" && isRadialMeasurementKind(m.kind),
        )
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["markups"],
          message:
            "Radius and diameter measurements require project format 12.",
        });
        return z.NEVER;
      }
      if (value.version === 11)
        return { ...value, version: currentProjectVersion };
    }
    if (
      value &&
      typeof value === "object" &&
      "sheetRevisions" in value &&
      (!Array.isArray(value.sheetRevisions) || value.sheetRevisions.length)
    )
      return value;
    if (
      value &&
      typeof value === "object" &&
      "version" in value &&
      value.version === 10
    )
      return { ...value, version: currentProjectVersion };
    const upgraded = upgradeLegacyProject(value);
    if (
      !upgraded ||
      typeof upgraded !== "object" ||
      !("version" in upgraded) ||
      upgraded.version !== 9
    )
      return value;
    const legacy = upgraded as Record<string, unknown>;
    if (legacy.pageSources !== undefined) return value;
    if (legacy.sourceDocuments === undefined)
      return { ...legacy, version: currentProjectVersion };
    const parsed = legacySourcesSchema.safeParse(legacy.sourceDocuments);
    if (!parsed.success) {
      ctx.addIssue({
        code: "custom",
        path: ["sourceDocuments"],
        message:
          "The original source ranges in this older project are invalid or noncontiguous. Restore an intact project archive.",
      });
      return z.NEVER;
    }
    return {
      ...legacy,
      version: currentProjectVersion,
      sourceDocuments: parsed.data.map(
        ({ pageStart: _start, ...source }) => source,
      ),
      pageSources: parsed.data.flatMap((source) =>
        Array.from({ length: source.pageCount }, (_, page) => ({
          sourceId: source.id,
          page,
        })),
      ),
    };
  }, currentProjectSchema)
  .transform((project) => ({
    ...project,
    markups: normalizeGroups(project.markups),
  }));
export type Project = z.infer<typeof projectSchema>;
export const emptyProject = (name: string): Project => ({
  format: "openplan-studio",
  version: currentProjectVersion,
  sheetRevisions: [],
  scaleRegions: [],
  viewportSources: {},
  regionSelection: {},
  crops: {},
  name,
  markups: [],
  annotationSources: [],
  scales: {},
  hiddenLayers: [],
  rotations: {},
});
// Source page indices remain stable; pageOrder only selects and orders the working sheets.
export function orderedPages(project: Project, pageCount: number): number[] {
  const order =
    project.pageOrder ?? Array.from({ length: pageCount }, (_, i) => i);
  if (!order.length || order.some((i) => i >= pageCount))
    throw new Error(
      "Project sheet order references a page outside its source PDF.",
    );
  return order;
}
export function validateProjectPages(project: Project, pageCount: number) {
  orderedPages(project, pageCount);
  if (
    project.sheetRevisions.some(
      (r) => r.previous >= pageCount || r.revised >= pageCount,
    ) ||
    project.markups.some((m) => m.page >= pageCount) ||
    project.scaleRegions.some((r) => r.page >= pageCount) ||
    project.annotationSources.some((s) => s.page >= pageCount) ||
    [
      ...Object.keys(project.scales),
      ...Object.keys(project.rotations),
      ...Object.keys(project.crops),
      ...Object.keys(project.viewportSources),
      ...Object.keys(project.regionSelection),
    ].some((k) => Number(k) >= pageCount) ||
    (project.pageSources && project.pageSources.length !== pageCount)
  )
    throw new Error("Project references do not match its working PDF pages.");
}
export function sourcePageDescription(project: Project, page: number) {
  const association = project.pageSources?.[page];
  const source = project.sourceDocuments?.find(
    (s) => s.id === association?.sourceId,
  );
  return source && association
    ? `${source.name} · page ${association.page + 1}`
    : `Source page ${page + 1}`;
}
// Revisions append physical pages, so their validated indices also give a
// topological order. Resolve the graph once for bookmark lists and PDF export.
// Restored pages address themselves; excluded ancestors use the newest included
// descendant, even when an intermediate revision has also been restored.
export function createRevisionPageResolver(project: Project) {
  if (!project.pageOrder) return (page: number) => page;
  const included = new Set(project.pageOrder),
    next = new Map<number, number[]>(),
    nodes = new Set<number>();
  for (const { previous, revised } of project.sheetRevisions) {
    const children = next.get(previous);
    if (children) children.push(revised);
    else next.set(previous, [revised]);
    nodes.add(previous);
    nodes.add(revised);
  }
  const newest = new Map<number, number | null>();
  for (const page of [...nodes].sort((a, b) => b - a)) {
    let target: number | null = included.has(page) ? page : null;
    for (const child of next.get(page) ?? []) {
      const candidate = newest.get(child) ?? null;
      if (candidate !== null && (target === null || candidate > target))
        target = candidate;
    }
    newest.set(page, target);
  }
  return (page: number): number | null =>
    included.has(page) ? page : (newest.get(page) ?? null);
}
export function includesPage(project: Project, sourcePage: number) {
  return !project.pageOrder || project.pageOrder.includes(sourcePage);
}
export function pageNumber(
  project: Project,
  sourcePage: number,
): number | null {
  if (!project.pageOrder) return sourcePage + 1;
  const index = project.pageOrder.indexOf(sourcePage);
  return index < 0 ? null : index + 1;
}
export function includedMarkups(project: Project) {
  return project.markups.filter((m) => includesPage(project, m.page));
}
export const distance = (a: Point, b: Point) =>
  Math.hypot(a.x - b.x, a.y - b.y);
export function canCloseWall(points: Point[]) {
  if (points.length < 3) return false;
  const first = points[0],
    last = points.at(-1)!;
  return (
    (first.x !== last.x || first.y !== last.y) &&
    new Set(points.map((point) => JSON.stringify([point.x, point.y]))).size >= 3
  );
}
export function pathLength(points: Point[], closed = false) {
  let v = 0;
  for (let i = 1; i < points.length; i++)
    v += distance(points[i - 1], points[i]);
  if (closed && points.length > 2) v += distance(points.at(-1)!, points[0]);
  return v;
}
export { polygonArea as area };
export function angle(points: Point[]) {
  if (points.length < 3) return 0;
  const [a, b, c] = points;
  const den = distance(a, b) * distance(b, c);
  return den === 0
    ? 0
    : (Math.acos(
        Math.max(
          -1,
          Math.min(
            1,
            ((a.x - b.x) * (c.x - b.x) + (a.y - b.y) * (c.y - b.y)) / den,
          ),
        ),
      ) *
        180) /
        Math.PI;
}
export const measurementKinds = new Set<Kind>([
  "length",
  "polyline",
  "area",
  "perimeter",
  "angle",
  "count",
  "volume",
  "wall-area",
  "radius",
  "diameter",
]);
export function requiresCalibrationSnapshot(kind: Kind) {
  return kind !== "count" && measurementKinds.has(kind);
}
function pointsInMeters(points: Point[], scale: Scale) {
  const origin = points[0];
  return points.map((p) => ({
    x: (p.x - origin.x) * scale.metersPerPoint,
    y: (p.y - origin.y) * (scale.metersPerPointY ?? scale.metersPerPoint),
  }));
}
export function areaBreakdown(m: Markup, pageScale?: Scale) {
  if (!supportsCutouts(m.kind)) return null;
  const scale = markupScale(m, pageScale);
  if (!scale) return null;
  const cutouts = cutoutMaterial(m);
  if (cutouts && !cutouts.ok) return null;
  const areaFactor = (1 / units[scale.unit]) ** 2;
  const metersSquaredPerPoint =
    scale.metersPerPoint * (scale.metersPerPointY ?? scale.metersPerPoint);
  const squarePoint = metersSquaredPerPoint * areaFactor;
  const gross = cutouts
    ? cutouts.grossArea * squarePoint
    : polygonArea(pointsInMeters(m.points, scale)) * areaFactor;
  const net = cutouts ? cutouts.netArea * squarePoint : gross;
  const curveOverestimateMetersSquared =
    cutouts && cutouts.ellipseAreaDeficit !== undefined
      ? Math.min(cutouts.netArea, cutouts.ellipseAreaDeficit) *
        metersSquaredPerPoint
      : undefined;
  const depth =
    m.kind === "volume" ? m.depthMeters / units[scale.unit] : undefined;
  return {
    gross,
    deduction: cutouts
      ? (cutouts.grossArea - cutouts.netArea) * squarePoint
      : 0,
    net,
    clippedFootprints:
      cutouts?.clippedFootprints.map((value) => value * squarePoint) ?? [],
    netVolume: depth === undefined ? undefined : net * depth,
    areaCurveBounds:
      curveOverestimateMetersSquared === undefined
        ? undefined
        : { below: curveOverestimateMetersSquared * areaFactor, above: 0 },
    volumeCurveBounds:
      curveOverestimateMetersSquared === undefined || depth === undefined
        ? undefined
        : {
            below:
              (curveOverestimateMetersSquared * m.depthMeters) /
              units[scale.unit] ** 3,
            above: 0,
          },
    scale,
  };
}
export type CurveBounds = { below: number; above: number };
type Quantity = { value: number; unit: string; curveBounds?: CurveBounds };
type PolylengthBreakdown = {
  plan: number;
  riseDrop: number;
  total: number;
  scale: Scale;
  segments: Quantity[];
  curveBounds?: CurveBounds;
};
type PolylengthResult =
  | { parts: PolylengthBreakdown; issue?: never }
  | { parts: null; issue: QuantityIssue };

const invalidArc: QuantityIssue = {
  kind: "arc-geometry",
  label: "Invalid arc geometry",
  reason: invalidArcGeometryMessage,
};
const arcPrecisionUnavailable: QuantityIssue = {
  kind: "arc-precision",
  label: "Arc length unavailable",
  reason:
    "The curved segment could not reach the numerical length tolerance. Adjust its shape or review the calibration.",
};

function calculatePolylength(m: Markup, scale: Scale): PolylengthResult {
  const scaledPoints = pointsInMeters(m.points, scale);
  const sx = scale.metersPerPoint,
    sy = scale.metersPerPointY ?? sx;
  const factor = 1 / units[scale.unit];
  const segments: Quantity[] = [];
  let planMeters = 0;
  let errorMeters = 0;
  for (let i = 0; i < scaledPoints.length - 1; i++) {
    let meters: number;
    let curveBounds: CurveBounds | undefined;
    if (m.segmentArcs?.[i]) {
      const arc = markupArc(m, i);
      if (!arc) return { parts: null, issue: invalidArc };
      const estimate = arcLength(arc, sx, sy);
      if (!estimate) return { parts: null, issue: arcPrecisionUnavailable };
      meters = estimate.meters;
      errorMeters += estimate.error;
      const bound = estimate.error * factor;
      curveBounds = { below: bound, above: bound };
    } else meters = distance(scaledPoints[i], scaledPoints[i + 1]);
    planMeters += meters;
    segments.push({
      value: meters * factor,
      unit: scale.unit,
      ...(curveBounds && { curveBounds }),
    });
  }
  const riseDropMeters = m.riseDropMeters ?? 0;
  const bound = errorMeters * factor;
  return {
    parts: {
      plan: planMeters * factor,
      riseDrop: riseDropMeters * factor,
      total: (planMeters + riseDropMeters) * factor,
      scale,
      segments,
      ...(m.segmentArcs && { curveBounds: { below: bound, above: bound } }),
    },
  };
}

// Immutable markup snapshots are shared by captions, register and reports.
const curvedPolylengthCache = new WeakMap<
  Markup,
  { scale: Scale; result: PolylengthResult }
>();
function resolvePolylength(m: Markup, pageScale?: Scale): PolylengthResult {
  const scale = markupScale(m, pageScale);
  if (!scale) return { parts: null, issue: missingScale(m, pageScale) };
  if (!m.segmentArcs) return calculatePolylength(m, scale);
  const cached = curvedPolylengthCache.get(m);
  if (cached?.scale === scale) return cached.result;
  const result = calculatePolylength(m, scale);
  curvedPolylengthCache.set(m, { scale, result });
  return result;
}
export function polylengthBreakdown(m: Markup, pageScale?: Scale) {
  return m.kind === "polyline" ? resolvePolylength(m, pageScale).parts : null;
}
type QuantityIssue = {
  kind:
    | "calibration"
    | "cutout-geometry"
    | "arc-geometry"
    | "arc-precision"
    | "wall-height"
    | "wall-deduction"
    | "wall-opening-size"
    | "wall-range";
  label: string;
  reason: string;
};
function missingScale(m: Markup, scale?: Scale): QuantityIssue {
  return {
    kind: "calibration",
    label:
      m.calibration?.kind === "unresolved"
        ? "Choose measurement scale"
        : m.calibration?.kind === "imported"
          ? "Assign measurement scale"
          : "Set page scale",
    reason: calibrationDescription(m, scale),
  };
}
export function wallAreaBreakdown(m: Markup, pageScale?: Scale) {
  if (m.kind !== "wall-area" || !m.wall) return null;
  const { heightMeters, openings } = m.wall;
  const scale = markupScale(m, pageScale);
  const runMeters = scale
    ? pathLength(pointsInMeters(m.points, scale), closesMarkupPath(m))
    : null;
  const gross =
    runMeters !== null && heightMeters !== null
      ? runMeters * heightMeters
      : null;
  const deduction = totalOpeningArea(openings);
  let net = gross === null ? null : gross - deduction;
  // Independent products of the same entered dimensions can differ by a few
  // binary rounding units when the deductions exactly equal the wall area.
  if (
    gross !== null &&
    net !== null &&
    Number.isFinite(net) &&
    Math.abs(net) <= 4 * Number.EPSILON * Math.max(gross, deduction)
  )
    net = 0;
  let issue: QuantityIssue | undefined;
  const areaUnit = units[scale?.unit ?? "m"] ** 2;
  const cannotFit = openings.find(
    (opening) =>
      (heightMeters !== null &&
        exceedsDistance(opening.heightMeters, heightMeters)) ||
      (runMeters !== null && exceedsDistance(opening.widthMeters, runMeters)),
  );
  if (cannotFit)
    issue = {
      kind: "wall-opening-size",
      label: "An opening exceeds the wall dimensions",
      reason: `Opening "${cannotFit.name}" exceeds the wall height or plan run. Edit its dimensions or review the measurement scale.`,
    };
  else if (!scale) issue = missingScale(m, pageScale);
  else if (heightMeters === null)
    issue = {
      kind: "wall-height",
      label: "Set wall height",
      reason: "Wall height has not been set.",
    };
  else if (
    (gross !== null && !Number.isFinite(gross / areaUnit)) ||
    !Number.isFinite(deduction / areaUnit)
  )
    issue = {
      kind: "wall-range",
      label: "Wall area is out of range",
      reason:
        "Wall area is outside the numeric range. Review the wall dimensions and measurement scale.",
    };
  else if (net !== null && net < 0)
    issue = {
      kind: "wall-deduction",
      label: "Openings exceed gross wall area",
      reason:
        "Openings exceed gross wall area. Edit the wall dimensions or review the measurement scale.",
    };
  return {
    scale,
    runMeters,
    heightMeters,
    grossMetersSquared: gross,
    deductionMetersSquared: deduction,
    netMetersSquared: issue ? null : net,
    issue,
  };
}
function exceedsDistance(value: number, limit: number) {
  return value - limit > 4 * Number.EPSILON * Math.max(value, limit);
}
export function wallDimensionsError(issue?: QuantityIssue) {
  return issue && issue.kind !== "calibration" && issue.kind !== "wall-height"
    ? issue.reason
    : undefined;
}
function otherMeasurement(m: Markup, scale?: Scale): Quantity | null {
  if (m.kind === "count") return { value: 1, unit: "count" };
  if (m.calibration?.kind === "unresolved") return null;
  if (supportsCutouts(m.kind)) {
    const parts = areaBreakdown(m, scale);
    if (!parts) return null;
    const curveBounds = parts.volumeCurveBounds ?? parts.areaCurveBounds;
    return {
      value: parts.netVolume ?? parts.net,
      unit: parts.scale.unit + (m.kind === "volume" ? "³" : "²"),
      ...(curveBounds && { curveBounds }),
    };
  }
  scale = markupScale(m, scale);
  const scaledPoints = scale ? pointsInMeters(m.points, scale) : m.points;
  if (m.kind === "angle") return { value: angle(scaledPoints), unit: "°" };
  if (!measurementKinds.has(m.kind) || !scale) return null;
  const factor = 1 / units[scale.unit];
  return {
    value: pathLength(scaledPoints, m.kind === "perimeter") * factor,
    unit: scale.unit,
  };
}
function resolveMeasurement(
  m: Markup,
  pageScale?: Scale,
): { quantity: Quantity | null; issue?: QuantityIssue } {
  const material = supportsCutouts(m.kind) ? cutoutMaterial(m) : null;
  if (material && !material.ok)
    return {
      quantity: null,
      issue: {
        kind: "cutout-geometry",
        label: "Invalid cutout geometry",
        reason: material.message,
      },
    };
  const wall = wallAreaBreakdown(m, pageScale);
  if (wall) {
    if (!wall.scale || wall.netMetersSquared === null)
      return { quantity: null, issue: wall.issue };
    const unit = wall.scale.unit;
    return {
      quantity: {
        value: wall.netMetersSquared / units[unit] ** 2,
        unit: unit + "²",
      },
    };
  }
  if (m.kind === "polyline") {
    const { parts, issue } = resolvePolylength(m, pageScale);
    return parts
      ? {
          quantity: {
            value: parts.total,
            unit: parts.scale.unit,
            ...(parts.curveBounds && { curveBounds: parts.curveBounds }),
          },
        }
      : { quantity: null, issue };
  }
  const quantity = otherMeasurement(m, pageScale);
  return {
    quantity,
    issue:
      !quantity && measurementKinds.has(m.kind)
        ? missingScale(m, pageScale)
        : undefined,
  };
}
export function measurement(m: Markup, scale?: Scale) {
  return resolveMeasurement(m, scale).quantity;
}
// Display rounding never changes the stored geometry or numeric takeoff quantity.
export function formatMeasurement(
  result: { value: number; unit: string },
  scale?: Scale,
) {
  if (
    scale?.lengthFormat === "feet-inches" &&
    (result.unit === "ft" || result.unit === "in")
  ) {
    const denominator = scale.fractionDenominator ?? 32;
    const ticks = Math.round(
      Math.abs(result.value) * (result.unit === "ft" ? 12 : 1) * denominator,
    );
    const feet = Math.floor(ticks / (12 * denominator));
    const inches = Math.floor(ticks / denominator) % 12;
    let numerator = ticks % denominator,
      divisor = denominator;
    while (numerator && numerator % 2 === 0 && divisor > 1) {
      numerator /= 2;
      divisor /= 2;
    }
    return `${result.value < 0 && ticks ? "−" : ""}${feet}'-${inches}${numerator ? ` ${numerator}/${divisor}` : ""}"`;
  }
  return `${result.value.toLocaleString("en-US", { maximumFractionDigits: scale?.decimalPlaces ?? 2 })} ${result.unit}`;
}
export function label(m: Markup, scale?: Scale) {
  const result = resolveMeasurement(m, scale);
  return result.quantity
    ? (result.quantity.curveBounds === undefined ? "" : "≈") +
        formatMeasurement(result.quantity, markupScale(m, scale))
    : (result.issue?.label ?? m.text);
}
export function dimensionLabel(m: Markup, scale?: Scale) {
  const value = label(m, scale);
  if (!isRadialMeasurementKind(m.kind)) return value;
  return `${m.kind === "radius" ? "R" : "⌀"} ${value}`;
}
export function polylengthLabels(m: Markup, pageScale?: Scale) {
  const { parts, issue } = resolvePolylength(m, pageScale);
  if (!parts)
    return {
      plan: issue.label,
      riseDrop: `${physicalDistanceText(m.riseDropMeters ?? 0, "m")} m`,
      total: issue.label,
      segments: m.points.slice(1).map(() => issue.label),
      curveBound: undefined,
    };
  const format = (value: number, curveBounds?: CurveBounds) =>
    (curveBounds ? "≈" : "") +
    formatMeasurement({ value, unit: parts.scale.unit }, parts.scale);
  return {
    plan: format(parts.plan, parts.curveBounds),
    riseDrop: format(parts.riseDrop),
    total: format(parts.total, parts.curveBounds),
    segments: parts.segments.map(({ value, curveBounds }) =>
      format(value, curveBounds),
    ),
    curveBound: parts.curveBounds
      ? formatCurveBound(parts.curveBounds.above, parts.scale.unit)
      : undefined,
  };
}
export function areaBreakdownLabels(m: Markup, pageScale?: Scale) {
  const parts = areaBreakdown(m, pageScale);
  const hasEllipses = hasEllipseCutoutGeometry(m);
  if (!parts) {
    const missing = label(m, pageScale);
    return {
      gross: missing,
      deduction: missing,
      net: missing,
      clippedFootprints: (m.cutouts ?? []).map(() => missing),
      netVolume: m.kind === "volume" ? missing : undefined,
      hasEllipses,
      curveOverestimate: undefined,
      volumeCurveOverestimate: undefined,
    };
  }
  const formatArea = (value: number) =>
    formatMeasurement({ value, unit: parts.scale.unit + "²" }, parts.scale);
  const estimate = hasEllipses ? "≈" : "";
  return {
    gross: formatArea(parts.gross),
    deduction: estimate + formatArea(parts.deduction),
    net: estimate + formatArea(parts.net),
    clippedFootprints: parts.clippedFootprints.map(
      (value, index) =>
        (Array.isArray(m.cutouts?.[index]) ? "" : "≈") + formatArea(value),
    ),
    netVolume:
      parts.netVolume === undefined
        ? undefined
        : estimate +
          formatMeasurement(
            {
              value: parts.netVolume,
              unit: parts.scale.unit + "³",
            },
            parts.scale,
          ),
    hasEllipses,
    curveOverestimate:
      parts.areaCurveBounds === undefined
        ? undefined
        : formatCurveBound(parts.areaCurveBounds.below, parts.scale.unit + "²"),
    volumeCurveOverestimate:
      parts.volumeCurveBounds === undefined
        ? undefined
        : formatCurveBound(
            parts.volumeCurveBounds.below,
            parts.scale.unit + "³",
          ),
  };
}
export function formatCurveBound(value: number, unit: string) {
  const options: Intl.NumberFormatOptions & { roundingMode: "ceil" } = {
    maximumSignificantDigits: 3,
    roundingMode: "ceil",
    notation:
      value > 0 && (value < 0.01 || value >= 1e6) ? "scientific" : "standard",
  };
  return `${new Intl.NumberFormat("en-US", options).format(value)} ${unit}`;
}
export function wallAreaLabels(m: Markup, pageScale?: Scale) {
  const parts = wallAreaBreakdown(m, pageScale);
  if (!parts) return null;
  const unit = parts.scale?.unit ?? "m";
  const format = (value: number | null, area: boolean) =>
    value === null || !Number.isFinite(value / units[unit] ** (area ? 2 : 1))
      ? (parts.issue?.label ?? "Unavailable")
      : formatMeasurement(
          {
            value: value / units[unit] ** (area ? 2 : 1),
            unit: unit + (area ? "²" : ""),
          },
          parts.scale,
        );
  return {
    run: format(parts.runMeters, false),
    height:
      parts.heightMeters === null
        ? "Set wall height"
        : format(parts.heightMeters, false),
    gross: format(parts.grossMetersSquared, true),
    deduction: format(parts.deductionMetersSquared, true),
    net: format(parts.netMetersSquared, true),
    openings: (m.wall?.openings ?? []).map(
      (opening) =>
        `${opening.name}: ${format(opening.widthMeters, false)} × ${format(opening.heightMeters, false)} × ${opening.count}`,
    ),
    issue: parts.issue,
  };
}
export function calibrate(a: Point, b: Point, real: number, unit: Unit): Scale {
  const d = distance(a, b);
  if (d < 1e-6 || !Number.isFinite(real) || real <= 0)
    throw new Error(
      "Choose two different points and enter a positive distance.",
    );
  return {
    metersPerPoint: (real * units[unit]) / d,
    unit,
    label: `Calibrated in ${unit}`,
  };
}
export function ratioScale(ratio: number, unit: Unit, userUnit = 1): Scale {
  if (!Number.isFinite(ratio) || ratio <= 0)
    throw new Error("Scale ratio must be positive.");
  return {
    metersPerPoint: ((ratio * 0.0254) / 72) * userUnit,
    unit,
    label: `1:${ratio}`,
  };
}
// Omitted calibration retains the legacy page-linked behavior. New measurements
// capture an explicit snapshot; scale-setting workflows freeze legacy links
// before changing defaults unless recalculation was requested.
export function markupScale(
  markup: Markup,
  pageScale?: Scale,
): Scale | undefined {
  return markup.calibration
    ? markup.calibration.kind === "unresolved"
      ? undefined
      : (markup.calibration.scale ?? undefined)
    : pageScale;
}
export function freezeCalibration(markup: Markup, project: Project): Markup {
  return !measurementKinds.has(markup.kind) || markup.calibration
    ? markup
    : {
        ...markup,
        calibration: {
          kind: "page",
          scale: project.scales[markup.page] ?? null,
        },
      };
}
export type ScaleScope =
  { kind: "auto" } | { kind: "page" } | { kind: "region"; id: string };
const pointInRegion = (p: Point, b: CropBox) =>
  p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height;
function segmentTouchesRegion(a: Point, b: Point, box: CropBox) {
  let lo = 0,
    hi = 1;
  for (const [origin, delta, min, max] of [
    [a.x, b.x - a.x, box.x, box.x + box.width],
    [a.y, b.y - a.y, box.y, box.y + box.height],
  ]) {
    if (delta === 0) {
      if (origin < min || origin > max) return false;
      continue;
    }
    const t1 = (min - origin) / delta,
      t2 = (max - origin) / delta;
    lo = Math.max(lo, Math.min(t1, t2));
    hi = Math.min(hi, Math.max(t1, t2));
    if (lo > hi) return false;
  }
  return true;
}
function boundaryTouchesRegion(points: Point[], box: CropBox, closed: boolean) {
  if (points.some((p) => pointInRegion(p, box))) return true;
  for (let i = 1; i < points.length; i++)
    if (segmentTouchesRegion(points[i - 1], points[i], box)) return true;
  return (
    closed &&
    points.length > 2 &&
    segmentTouchesRegion(points.at(-1)!, points[0], box)
  );
}
type RegionCandidate = {
  region?: ScaleRegion;
  bounds?: CropBox;
  id: string;
  reason?: string;
};
export function orderedScaleRegions(
  project: Project,
  page: number,
): RegionCandidate[] {
  const regions = project.scaleRegions.filter((r) => r.page === page);
  const entries = project.viewportSources[page]?.entries ?? [];
  const imported = new Set(
    entries.flatMap((e) => (e.regionId ? [e.regionId] : [])),
  );
  return [
    ...entries.flatMap<RegionCandidate>((e) => {
      if (e.pageDefault) return [];
      if (e.regionId) {
        const region = regions.find((r) => r.id === e.regionId);
        return region ? [{ region, bounds: region.bounds, id: region.id }] : [];
      }
      return [
        {
          bounds: e.bounds,
          id: `native:${page}:${e.index}`,
          reason: e.reason ?? "Viewport calibration unavailable",
          region: undefined,
        },
      ];
    }),
    ...regions
      .filter((r) => !imported.has(r.id))
      .map((region) => ({ region, bounds: region.bounds, id: region.id })),
  ];
}
export function calibrationForMarkup(
  project: Project,
  markup: Markup,
  scope: ScaleScope = { kind: "auto" },
): Calibration {
  if (scope.kind === "page")
    return { kind: "page", scale: project.scales[markup.page] ?? null };
  const regions = project.scaleRegions.filter((r) => r.page === markup.page);
  const snapshot = (r: ScaleRegion): Calibration => ({
    kind: "region",
    id: r.id,
    name: r.name,
    scale: r.scale,
  });
  if (scope.kind === "region") {
    const region = regions.find((r) => r.id === scope.id);
    return region
      ? snapshot(region)
      : { kind: "unresolved", reason: "missing", regionIds: [scope.id] };
  }
  const candidates = orderedScaleRegions(project, markup.page);
  if (project.regionSelection[markup.page] === "pdf") {
    const chosen = [...candidates]
      .reverse()
      .find((r) => !r.bounds || pointInRegion(markup.points[0], r.bounds));
    return chosen
      ? chosen.region
        ? snapshot(chosen.region)
        : { kind: "unresolved", reason: "unsupported", regionIds: [chosen.id] }
      : { kind: "page", scale: project.scales[markup.page] ?? null };
  }
  const closed = closesMarkupPath(markup);
  const filled = enclosesMarkupArea(markup.kind);
  const boxed =
    isBoxedTextKind(markup.kind) && markup.points.length > 1
      ? resolveBoxedText(markup.kind, markup.points)
      : null;
  if (boxed && !boxed.ok) throw new Error(boxed.message);
  const image =
    markup.kind === "image" && markup.points.length > 1
      ? imageFrame(markup.points)
      : null;
  if (image && !image.ok) throw new Error(image.message);
  const turned =
    markup.boxAngle !== undefined && markup.points.length > 1
      ? boxCorners(markup.points, markup.boxAngle)
      : null;
  const material = cutoutMaterial(markup);
  if (material && !material.ok) throw new Error(material.message);
  const remaining = material?.remaining;
  const localBounds = (bounds: CropBox) =>
    material?.origin
      ? {
          ...bounds,
          x: bounds.x - material.origin.x,
          y: bounds.y - material.origin.y,
        }
      : bounds;
  if (remaining?.length === 0)
    return { kind: "page", scale: project.scales[markup.page] ?? null };
  const arcs =
    markup.segmentArcs &&
    markup.points.slice(1).map((_, index) => {
      const arc = markupArc(markup, index);
      if (!arc && markup.segmentArcs?.[index])
        throw new Error(invalidArc.reason);
      return arc;
    });
  const touching = candidates.filter((r) => {
    if (!r.bounds) return true;
    const bounds = localBounds(r.bounds);
    const corner = { x: bounds.x, y: bounds.y };
    if (boxed)
      return (
        (boxed.leader &&
          segmentTouchesRegion(
            boxed.leader.tip,
            boxed.leader.attach,
            bounds,
          )) ||
        boundaryTouchesRegion(boxed.box.corners, bounds, true) ||
        polygonContains(boxed.box.corners, corner)
      );
    if (image)
      return (
        boundaryTouchesRegion(image.corners, bounds, true) ||
        polygonContains(image.corners, corner)
      );
    if (turned)
      return (
        boundaryTouchesRegion(turned, bounds, true) ||
        polygonContains(turned, corner)
      );
    if (remaining)
      return remaining.some(
        ([shell, ...holes]) =>
          boundaryTouchesRegion(shell, bounds, true) ||
          holes.some((ring) => boundaryTouchesRegion(ring, bounds, true)) ||
          (polygonContains(shell, corner) &&
            !holes.some((ring) => polygonContains(ring, corner))),
      );
    if (arcs)
      return arcs.some((arc, index) =>
        arc
          ? arcTouchesBox(arc, bounds)
          : segmentTouchesRegion(
              markup.points[index],
              markup.points[index + 1],
              bounds,
            ),
      );
    if (boundaryTouchesRegion(markup.points, bounds, closed)) return true;
    return (
      filled &&
      markup.points.length > 2 &&
      polygonContains(markup.points, corner)
    );
  });
  if (!touching.length)
    return { kind: "page", scale: project.scales[markup.page] ?? null };
  if (touching.some((r) => !r.region))
    return {
      kind: "unresolved",
      reason: "unsupported",
      regionIds: touching.map((r) => r.id),
    };
  if (touching.length > 1)
    return {
      kind: "unresolved",
      reason: "overlap",
      regionIds: touching.map((r) => r.id),
    };
  const region = touching[0].region!;
  const vertices = remaining
    ? remaining.flat(2)
    : boxed
      ? boxedTextBoundsPoints(boxed)
      : (image?.corners ?? turned ?? markup.points);
  const bounds = localBounds(region.bounds);
  return vertices.every((p) => pointInRegion(p, bounds)) &&
    (!arcs || arcs.every((arc) => !arc || arcInsideBox(arc, bounds)))
    ? snapshot(region)
    : { kind: "unresolved", reason: "crossing", regionIds: [region.id] };
}
export function axisRatioScale(
  horizontal: number,
  vertical: number,
  unit: Unit,
  userUnit: number,
  rotation: number,
): Scale {
  const h = ratioScale(horizontal, unit, userUnit),
    v = ratioScale(vertical, unit, userUnit);
  const swapped = Math.abs(rotation % 180) === 90;
  return {
    metersPerPoint: swapped ? v.metersPerPoint : h.metersPerPoint,
    metersPerPointY: swapped ? h.metersPerPoint : v.metersPerPoint,
    unit,
    label: "Separate X/Y scales",
  };
}
export type ScalePage = {
  page: number;
  label: string;
  userUnit: number;
  rotation: number;
};
export function scaleRatios(scale: Scale, userUnit: number, rotation: number) {
  const swapped = Math.abs(rotation % 180) === 90;
  const paper = (0.0254 / 72) * userUnit;
  const x = scale.metersPerPoint,
    y = scale.metersPerPointY ?? x;
  return {
    horizontal: (swapped ? y : x) / paper,
    vertical: (swapped ? x : y) / paper,
  };
}
export function scaleForPage(
  scale: Scale,
  source: Pick<ScalePage, "userUnit" | "rotation">,
  target: Pick<ScalePage, "userUnit" | "rotation">,
): Scale {
  const swapped = Math.abs((source.rotation - target.rotation) % 180) === 90;
  const factor = target.userUnit / source.userUnit;
  const x = scale.metersPerPoint,
    y = scale.metersPerPointY ?? x;
  return {
    ...scale,
    metersPerPoint: (swapped ? y : x) * factor,
    ...(scale.metersPerPointY !== undefined
      ? { metersPerPointY: (swapped ? x : y) * factor }
      : {}),
  };
}
export function calibrateAxis(
  base: Scale,
  a: Point,
  b: Point,
  real: number,
  unit: Unit,
  axis: "horizontal" | "vertical",
  rotation: number,
): Scale {
  const pdfX = (axis === "horizontal") !== (Math.abs(rotation % 180) === 90);
  const length = Math.abs(pdfX ? b.x - a.x : b.y - a.y);
  if (!Number.isFinite(real) || real <= 0 || length < 1e-6)
    throw new Error(
      "Select points separated along the chosen axis and enter a positive distance.",
    );
  const value = (real * units[unit]) / length;
  return {
    ...base,
    metersPerPointY: base.metersPerPointY ?? base.metersPerPoint,
    ...(pdfX ? { metersPerPoint: value } : { metersPerPointY: value }),
    unit,
    label: "Calibrated X/Y scales",
  };
}
export function updatePageScales(
  project: Project,
  scales: Record<number, Scale>,
  recalculate: boolean,
): Project {
  return {
    ...project,
    scales: { ...project.scales, ...scales },
    markups: project.markups.map((m) => {
      if (
        !Object.hasOwn(scales, m.page) ||
        !measurementKinds.has(m.kind) ||
        m.kind === "count"
      )
        return m;
      const frozen = freezeCalibration(m, project);
      return recalculate && (!m.calibration || m.calibration.kind === "page")
        ? { ...frozen, calibration: { kind: "page", scale: scales[m.page] } }
        : frozen;
    }),
  };
}
export function updateScaleRegion(
  project: Project,
  region: ScaleRegion,
  recalculate: boolean,
): Project {
  const next = {
    ...project,
    scaleRegions: project.scaleRegions.some((r) => r.id === region.id)
      ? project.scaleRegions.map((r) => (r.id === region.id ? region : r))
      : [...project.scaleRegions, region],
  };
  return {
    ...next,
    markups: project.markups.map((m) => {
      if (
        m.page !== region.page ||
        !measurementKinds.has(m.kind) ||
        m.kind === "count"
      )
        return m;
      const frozen = freezeCalibration(m, project);
      if (!recalculate) return frozen;
      if (m.calibration?.kind === "region" && m.calibration.id === region.id)
        return {
          ...frozen,
          calibration: {
            kind: "region",
            id: region.id,
            name: region.name,
            scale: region.scale,
          },
        };
      const calibration = calibrationForMarkup(next, m);
      return (calibration.kind === "region" && calibration.id === region.id) ||
        (calibration.kind === "unresolved" &&
          calibration.regionIds.includes(region.id))
        ? { ...frozen, calibration }
        : frozen;
    }),
  };
}
export function calibrationDescription(
  markup: Markup,
  pageScale?: Scale,
): string {
  const c = markup.calibration;
  if (c?.kind === "unresolved")
    return c.reason === "unsupported"
      ? "Native viewport calibration is unavailable; choose a scale explicitly"
      : c.reason === "missing"
        ? "The selected scale region is unavailable"
        : c.reason === "crossing"
          ? "Measurement crosses a scale-region boundary"
          : "Measurement touches multiple scale regions";
  const scale = markupScale(markup, pageScale);
  if (!scale) return "Missing page scale";
  return `${c?.kind === "region" ? c.name : c?.kind === "imported" ? "Imported calibration" : "Page scale"} · ${scale.label} · ${scale.unit}${c ? " (fixed)" : " (linked)"}`;
}
export function csvRows(rows: unknown[][]): string {
  const quote = (s: unknown) => {
    let v = String(s);
    if (/^[=+\-@\t\r]/.test(v)) v = "'" + v;
    return '"' + v.replaceAll('"', '""') + '"';
  };
  return rows.map((r) => r.map(quote).join(",")).join("\r\n");
}
const curveBoundsColumns = [
  "Curve bound below estimate before rounding (in Unit)",
  "Curve bound above estimate before rounding (in Unit)",
];
function quantityStatus(kind: Kind, quantity?: Quantity | null) {
  if (!quantity) return "";
  if (!quantity.curveBounds) return "Measured";
  return kind === "polyline"
    ? "Approximate (curved Polylength)"
    : "Approximate (ellipse cutout)";
}
/** Column groups of the markup register; the Markups list uses the same ids. */
export type MarkupColumn =
  | "subject"
  | "page"
  | "measurement"
  | "comment"
  | "author"
  | "date"
  | "status"
  | "layer";
type MarkupField = {
  column: MarkupColumn;
  title: string;
  value: (
    m: Markup,
    project: Project,
    resolved: ReturnType<typeof resolveMeasurement>,
  ) => unknown;
};
/** Register fields in their fixed export order. */
const markupFields: MarkupField[] = [
  { column: "page", title: "Page", value: (m, p) => pageNumber(p, m.page) },
  { column: "subject", title: "Type", value: (m) => m.kind },
  { column: "comment", title: "Label / comment", value: (m) => m.text },
  {
    column: "measurement",
    title: "Value",
    value: (_m, _p, r) => r.quantity?.value ?? "",
  },
  {
    column: "measurement",
    title: "Unit",
    value: (_m, _p, r) => r.quantity?.unit ?? "",
  },
  { column: "author", title: "Author", value: (m) => m.author },
  { column: "status", title: "Status", value: (m) => m.status },
  { column: "layer", title: "Layer", value: (m) => m.layer },
  { column: "date", title: "Created", value: (m) => m.created },
  { column: "subject", title: "Subject", value: (m) => m.subject ?? "" },
  {
    column: "measurement",
    title: "Calibration",
    value: (m, p) =>
      measurementKinds.has(m.kind) && m.kind !== "count"
        ? calibrationDescription(m, p.scales[m.page])
        : "",
  },
  {
    column: "measurement",
    title: "Quantity status",
    value: (m, _p, r) => r.issue?.reason ?? quantityStatus(m.kind, r.quantity),
  },
  {
    column: "measurement",
    title: curveBoundsColumns[0],
    value: (_m, _p, r) => r.quantity?.curveBounds?.below ?? "",
  },
  {
    column: "measurement",
    title: curveBoundsColumns[1],
    value: (_m, _p, r) => r.quantity?.curveBounds?.above ?? "",
  },
];
/**
 * The markup register as CSV. Without arguments it holds every included markup
 * and every field. `markups` gives the rows in the order to write them.
 * `columns` keeps only the fields of those column groups. Fields never change
 * their relative order, so a consumer can rely on it. Quantities are always the
 * unrounded values with their units.
 */
export function markupCSV(
  project: Project,
  markups: readonly Markup[] = includedMarkups(project),
  columns?: readonly MarkupColumn[],
): string {
  const fields = columns
    ? markupFields.filter((field) => columns.includes(field.column))
    : markupFields;
  return csvRows([
    fields.map((field) => field.title),
    ...markups.map((m) => {
      const resolved = resolveMeasurement(m, project.scales[m.page]);
      return fields.map((field) => field.value(m, project, resolved));
    }),
  ]);
}

export type QuantityTotal = {
  kind: Kind;
  layer: string;
  unit: string;
  value: number;
  markupIds: string[];
  curveBounds?: CurveBounds;
};
export function quantitySummary(project: Project, markups = project.markups) {
  const groups = new Map<string, QuantityTotal>();
  const excluded: {
    id: string;
    kind: Kind;
    layer: string;
    issue: QuantityIssue;
  }[] = [];
  for (const markup of markups) {
    if (!includesPage(project, markup.page)) continue;
    if (!measurementKinds.has(markup.kind) || markup.kind === "angle") continue;
    const { quantity: result, issue } = resolveMeasurement(
      markup,
      project.scales[markup.page],
    );
    if (issue)
      excluded.push({
        id: markup.id,
        kind: markup.kind,
        layer: markup.layer,
        issue,
      });
    if (!result) continue;
    const key = JSON.stringify([markup.kind, markup.layer, result.unit]);
    const existing = groups.get(key);
    if (existing) {
      existing.value += result.value;
      if (result.curveBounds)
        existing.curveBounds = {
          below: (existing.curveBounds?.below ?? 0) + result.curveBounds.below,
          above: (existing.curveBounds?.above ?? 0) + result.curveBounds.above,
        };
      existing.markupIds.push(markup.id);
    } else
      groups.set(key, {
        kind: markup.kind,
        layer: markup.layer,
        ...result,
        markupIds: [markup.id],
      });
  }
  return { totals: [...groups.values()], excluded };
}
export function quantityCSV(project: Project, markups = project.markups) {
  const summary = quantitySummary(project, markups);
  return csvRows([
    [
      "Type",
      "Layer",
      "Total",
      "Unit",
      "Markup count",
      "Markup IDs",
      "Coverage",
      ...curveBoundsColumns,
    ],
    ...summary.totals.map((row) => [
      row.kind,
      row.layer,
      row.value,
      row.unit,
      row.markupIds.length,
      row.markupIds.join(";"),
      quantityStatus(row.kind, row),
      row.curveBounds?.below ?? "",
      row.curveBounds?.above ?? "",
    ]),
    ...summary.excluded.map(({ id, kind, layer, issue }) => [
      kind,
      layer,
      "",
      "",
      1,
      id,
      issue.reason,
      "",
      "",
    ]),
  ]);
}

export function appearanceStyle(m: Markup) {
  const filled = ["area", "perimeter", "volume"].includes(m.kind);
  return {
    blendMode:
      m.kind === "text-highlight" ? ("multiply" as const) : ("normal" as const),
    stroke: m.color,
    width: m.width,
    opacity: m.opacity ?? 1,
    dash: m.dash ?? [],
    fill:
      m.fillColor ??
      (["highlight", "text-highlight"].includes(m.kind) || filled
        ? m.color
        : undefined),
    fillOpacity:
      m.fillOpacity ??
      (["highlight", "text-highlight"].includes(m.kind)
        ? 0.25
        : filled
          ? 0.1
          : 1),
  };
}

export function mapCutoutPoints(
  cutout: Cutout,
  map: (point: Point) => Point,
): Cutout {
  return Array.isArray(cutout)
    ? cutout.map(map)
    : {
        ...cutout,
        center: map(cutout.center),
        axisA: map(cutout.axisA),
        axisB: map(cutout.axisB),
      };
}
// The map must be a similarity of the sheet: a turned box keeps its right
// angles and takes the turn into its stored angle.
export function mapMarkupPoints(markup: Markup, map: (point: Point) => Point) {
  const boxAngle = storesBoxAngle(markup.kind)
    ? mapBoxAngle(markup.boxAngle, map)
    : undefined;
  const mapped = markup.points.map(map);
  return {
    points:
      markup.kind === "callout"
        ? [mapped[0], ...squareFrameCorners(mapped.slice(1))]
        : markup.kind === "text-box" || markup.kind === "image"
          ? squareFrameCorners(mapped)
          : mapped,
    ...((boxAngle !== undefined || markup.boxAngle !== undefined) && {
      boxAngle,
    }),
    ...(markup.textAngle !== undefined && {
      textAngle: mapTextAngle(markup.textAngle, map),
    }),
    ...(markup.cutouts && {
      cutouts: markup.cutouts.map((cutout) => mapCutoutPoints(cutout, map)),
    }),
    ...(markup.segmentArcs && {
      segmentArcs: Object.fromEntries(
        Object.entries(markup.segmentArcs).map(([index, arc]) => [
          index,
          { ...arc, midpoint: map(arc.midpoint) },
        ]),
      ),
    }),
  };
}

// Axis-aligned PDF viewport transforms can rotate/reflect coordinates and change
// user-space units. Rebase fixed calibration once along with the geometry.
export function transformMarkupCoordinates(
  markup: Markup,
  matrix: number[],
): Markup {
  validateMarkupTransform(matrix);
  const [a, b, c, d, e, f] = matrix;
  const original = markup.calibration;
  let calibration = original;
  if (original?.kind === "unresolved")
    calibration = { ...original, regionIds: [] };
  else if (original) {
    const scale = original.scale;
    calibration = {
      kind: "imported",
      scale: scale ? transformScale(scale, matrix) : null,
    };
  }
  return markupSchema.parse({
    ...markup,
    calibration,
    ...(markup.captionPlacements && {
      captionPlacements: transformCaptionPlacements(
        markup.captionPlacements,
        matrix,
      ),
    }),
    ...mapMarkupPoints(markup, (p) => ({
      x: a * p.x + c * p.y + e,
      y: b * p.x + d * p.y + f,
    })),
  });
}

function validateMarkupTransform(matrix: number[]) {
  const [a, b, c, d] = matrix;
  if (
    matrix.length !== 6 ||
    !matrix.every(Number.isFinite) ||
    !(
      (a !== 0 && d !== 0 && b === 0 && c === 0) ||
      (b !== 0 && c !== 0 && a === 0 && d === 0)
    )
  )
    throw new Error(
      "Markup transfer requires an orthogonal PDF page transform.",
    );
}
export function transformScale(scale: Scale, matrix: number[]): Scale {
  validateMarkupTransform(matrix);
  const [a, b, c, d] = matrix;
  return scaleSchema.parse({
    ...scale,
    metersPerPoint:
      a !== 0
        ? scale.metersPerPoint / Math.abs(a)
        : (scale.metersPerPointY ?? scale.metersPerPoint) / Math.abs(c),
    metersPerPointY:
      b !== 0
        ? scale.metersPerPoint / Math.abs(b)
        : (scale.metersPerPointY ?? scale.metersPerPoint) / Math.abs(d),
  });
}
