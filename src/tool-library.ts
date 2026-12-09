import { hasImageCrop } from "./image-markup/geometry";
import { hasBoxRotation } from "./box-rotation/geometry";
import { hasTextAngle } from "./text-rotation/geometry";
import {
  collectImageAssets,
  hasImageMarkup,
  imageAssetsIssue,
  imageAssetsSchema,
  type ImageAssets,
} from "./image-markup/assets";
import { isTextMarkupKind } from "./text-markup";
import { isBoxedTextKind } from "./callout/markup";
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
  usesWallArea,
  hasRiseDropField,
  isRadialMeasurementKind,
  requiresCalibrationSnapshot,
  scaleSchema,
  transformScale,
  transformMarkupCoordinates,
  calibrationForMarkup,
  cutoutMaterial,
  type Markup,
  type Project,
  type Point,
  type ScaleScope,
} from "./model";
import { groupIssues, remapGroups } from "./markup-groups";
import {
  captureMarkups,
  placePaperMarkups,
  type Frame,
} from "./markup-editing";
export function drawingOnlyToolKind(kind: Markup["kind"]) {
  return kind === "image" || isBoxedTextKind(kind) || isTextMarkupKind(kind);
}
export const savedToolSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().trim().min(1),
    mode: z.enum(["drawing", "properties"]),
    markups: z.array(markupSchema).min(1),
  })
  .superRefine((tool, ctx) => {
    if (
      tool.mode === "properties" &&
      (tool.markups.length !== 1 ||
        tool.markups[0].groupPath ||
        drawingOnlyToolKind(tool.markups[0].kind))
    )
      ctx.addIssue({
        code: "custom",
        message:
          "Groups, collections, text annotations, boxed text and images require drawing mode.",
      });
    if (
      tool.markups.some((m) => m.page !== 0) ||
      new Set(tool.markups.map((m) => m.id)).size !== tool.markups.length
    )
      ctx.addIssue({
        code: "custom",
        message:
          "Saved tools require unique markup identities in paper coordinates.",
      });
    if (
      tool.markups.some(
        (m) => requiresCalibrationSnapshot(m.kind) && !m.calibration,
      )
    )
      ctx.addIssue({
        code: "custom",
        message: "Saved measurements require calibration snapshots.",
      });
    for (const message of groupIssues(tool.markups))
      ctx.addIssue({ code: "custom", message });
  });
export type SavedTool = z.infer<typeof savedToolSchema>;
export const toolSetSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().trim().min(1),
    tools: z.array(savedToolSchema),
    baseline: scaleSchema.optional(),
    scaleEnabled: z.boolean().default(false),
  })
  .refine(
    (set) => !set.scaleEnabled || !!set.baseline,
    "Set a baseline before enabling scaling.",
  );
export type ToolSet = z.infer<typeof toolSetSchema>;
export const toolLibrarySchema = z
  .object({
    format: z.literal("openplan-tools"),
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
    ]),
    sets: z.array(toolSetSchema).min(1),
    imageAssets: imageAssetsSchema.optional(),
  })
  .superRefine((library, ctx) => {
    const tools = library.sets.flatMap((s) => s.tools);
    const marks = tools.flatMap((tool) => tool.markups);
    if (library.version < 16 && marks.some(hasTextAngle))
      ctx.addIssue({
        code: "custom",
        message: "Turned text notes require tool library version 16.",
      });
    if (library.version < 15 && marks.some(hasBoxRotation))
      ctx.addIssue({
        code: "custom",
        message: "Rotated boxes require tool library version 15.",
      });
    if (library.version < 14 && marks.some(hasImageCrop))
      ctx.addIssue({
        code: "custom",
        message: "Image crops require tool library version 14.",
      });
    if (
      library.version < 13 &&
      (library.imageAssets !== undefined || marks.some(hasImageMarkup))
    )
      ctx.addIssue({
        code: "custom",
        message: "Images require tool library version 13.",
      });
    const assetIssue = imageAssetsIssue(marks, library.imageAssets);
    if (assetIssue) ctx.addIssue({ code: "custom", message: assetIssue });
    if (
      library.version < 12 &&
      tools.some((tool) => tool.markups.some(hasTextBoxGeometry))
    )
      ctx.addIssue({
        code: "custom",
        message: "Text boxes require tool library version 12.",
      });
    if (
      library.version < 11 &&
      tools.some((tool) => tool.markups.some(hasCalloutGeometry))
    )
      ctx.addIssue({
        code: "custom",
        message: "Callout markups require tool library version 11.",
      });
    if (
      library.version < 10 &&
      tools.some((tool) => tool.markups.some(isDedicatedArc))
    )
      ctx.addIssue({
        code: "custom",
        message: "Arc markups require tool library version 10.",
      });
    if (
      library.version < 9 &&
      tools.some((tool) => tool.markups.some(hasSegmentArcField))
    )
      ctx.addIssue({
        code: "custom",
        message: "Curved Polylength requires tool library version 9.",
      });
    if (
      library.version < 8 &&
      tools.some((tool) => tool.markups.some(hasEllipseCutoutGeometry))
    )
      ctx.addIssue({
        code: "custom",
        message: "Ellipse cutouts require tool library version 8.",
      });
    if (
      library.version < 6 &&
      tools.some((tool) => tool.markups.some(usesWallArea))
    )
      ctx.addIssue({
        code: "custom",
        message: "Wall area measurements require tool library version 6.",
      });
    if (
      library.version < 5 &&
      tools.some((tool) => tool.markups.some(hasCutoutField))
    )
      ctx.addIssue({
        code: "custom",
        message: "Measurement cutouts require tool library version 5.",
      });
    if (
      library.version >= 5 &&
      library.version < 7 &&
      tools.some((tool) => tool.markups.some(hasAdvancedCutoutGeometry))
    )
      ctx.addIssue({
        code: "custom",
        message:
          "Overlapping, touching or edge-crossing cutouts require tool library version 7.",
      });
    if (
      library.version < 4 &&
      tools.some((tool) => tool.markups.some(hasRiseDropField))
    )
      ctx.addIssue({
        code: "custom",
        message: "Polylength rise/drop requires tool library version 4.",
      });
    if (
      library.version < 3 &&
      tools.some((tool) =>
        tool.markups.some((m) => isRadialMeasurementKind(m.kind)),
      )
    )
      ctx.addIssue({
        code: "custom",
        message: "Radius and diameter measurements require library version 3.",
      });
    if (
      library.version === 1 &&
      tools.some((t) => t.markups.some((m) => isTextMarkupKind(m.kind)))
    )
      ctx.addIssue({
        code: "custom",
        message: "Text annotations require library version 2.",
      });
    if (new Set(library.sets.map((s) => s.id)).size !== library.sets.length)
      ctx.addIssue({ code: "custom", message: "Tool set IDs must be unique." });
    if (new Set(tools.map((t) => t.id)).size !== tools.length)
      ctx.addIssue({ code: "custom", message: "Tool IDs must be unique." });
  })
  .transform((library) => ({ ...library, version: 16 as const }));
export type ToolLibrary = z.infer<typeof toolLibrarySchema>;
export const toolLibraryKey = "openplan.tool-library.v1";
export function emptyToolLibrary(): ToolLibrary {
  return {
    format: "openplan-tools",
    version: 16,
    sets: [
      {
        id: crypto.randomUUID(),
        name: "My tools",
        tools: [],
        scaleEnabled: false,
      },
    ],
  };
}
export function readToolLibrary(storage: Pick<Storage, "getItem">) {
  const raw = storage.getItem(toolLibraryKey);
  return raw === null
    ? emptyToolLibrary()
    : toolLibrarySchema.parse(JSON.parse(raw));
}
export function writeToolLibrary(
  storage: Pick<Storage, "setItem">,
  library: ToolLibrary,
) {
  const valid = toolLibrarySchema.parse(library);
  try {
    storage.setItem(toolLibraryKey, JSON.stringify(valid));
  } catch (error) {
    if (error instanceof DOMException && error.name === "QuotaExceededError")
      throw new Error(
        "The tool library is full. Export or remove tools, or choose a smaller image, then try again.",
      );
    throw error;
  }
  return valid;
}
export function parseToolLibrary(text: string) {
  try {
    return toolLibrarySchema.parse(JSON.parse(text));
  } catch {
    throw new Error(
      "This is not a supported OpenPlan tool library. Choose an exported .optools.json file.",
    );
  }
}
export function mergeToolLibraries(
  library: ToolLibrary,
  incoming: ToolLibrary,
): ToolLibrary {
  const sets = [
    ...library.sets,
    ...incoming.sets.map((set) => ({
      ...set,
      id: crypto.randomUUID(),
      tools: set.tools.map(cloneTool),
    })),
  ];
  return toolLibrarySchema.parse(
    libraryWithSets(library, sets, incoming.imageAssets),
  );
}

export function libraryWithSets(
  library: ToolLibrary,
  sets: ToolSet[],
  incoming?: ImageAssets,
): ToolLibrary {
  const marks = sets.flatMap((set) =>
    set.tools.flatMap((tool) => tool.markups),
  );
  const { imageAssets: currentAssets, ...metadata } = library;
  const imageAssets = collectImageAssets(marks, currentAssets, incoming);
  return { ...metadata, sets, ...(imageAssets && { imageAssets }) };
}
export function cloneTool(tool: SavedTool): SavedTool {
  return {
    ...tool,
    id: crypto.randomUUID(),
    markups: remapGroups(tool.markups).map((m) => ({
      ...m,
      id: crypto.randomUUID(),
    })),
  };
}
export function saveTool(
  name: string,
  project: Project,
  marks: Markup[],
  frame: Frame,
): SavedTool {
  return savedToolSchema.parse({
    id: crypto.randomUUID(),
    name,
    mode:
      marks.length === 1 &&
      !marks[0].groupPath &&
      !drawingOnlyToolKind(marks[0].kind)
        ? "properties"
        : "drawing",
    markups: captureMarkups(project, marks, frame),
  });
}
export function toolProperties(tool: SavedTool) {
  const m = tool.markups[0];
  return {
    color: m.color,
    width: m.width,
    opacity: m.opacity,
    fillColor: m.fillColor,
    fillOpacity: m.fillOpacity,
    dash: m.dash,
    subject: m.subject,
    showCaption: m.showCaption,
    showLabel: m.showLabel,
    showSegments: m.showSegments,
    layer: m.layer,
    depthMeters: m.depthMeters,
  };
}
export function placeTool(
  tool: SavedTool,
  set: ToolSet,
  project: Project,
  frame: Frame,
  page: number,
  anchor: Point,
  scope: ScaleScope,
): Markup[] {
  const [a, b, c, d, e, f] = frame.transform;
  const paperAnchor = {
    x: a * anchor.x + c * anchor.y + e,
    y: b * anchor.x + d * anchor.y + f,
  };
  let marks = tool.markups;
  let target: ReturnType<typeof calibrationForMarkup> | undefined;
  if (set.scaleEnabled) {
    if (!set.baseline)
      throw new Error(
        "Set a tool-set baseline before matching the drawing scale.",
      );
    target = calibrationForMarkup(
      project,
      {
        ...marks[0],
        page,
        points: [anchor],
        cutouts: undefined,
        segmentArcs: undefined,
      },
      scope,
    );
    if (target.kind === "unresolved" || !target.scale)
      throw new Error(
        "The placement point has no unambiguous scale. Select a page or region scale, or turn off Match drawing scale.",
      );
    const scale = transformScale(target.scale, frame.transform);
    const sx = set.baseline.metersPerPoint / scale.metersPerPoint,
      sy =
        (set.baseline.metersPerPointY ?? set.baseline.metersPerPoint) /
        (scale.metersPerPointY ?? scale.metersPerPoint);
    marks = marks.map((m) =>
      transformMarkupCoordinates(m, [sx, 0, 0, sy, 0, 0]),
    );
  }
  const placed = placePaperMarkups(marks, frame, page, paperAnchor);
  if (target && target.kind !== "unresolved" && target.scale) {
    for (const m of placed) {
      const material = cutoutMaterial(m);
      if (material?.ok && !material.remaining.length) continue;
      const resolved = calibrationForMarkup(project, m, scope);
      if (
        resolved.kind === "unresolved" ||
        !resolved.scale ||
        resolved.scale.metersPerPoint !== target.scale.metersPerPoint ||
        (resolved.scale.metersPerPointY ?? resolved.scale.metersPerPoint) !==
          (target.scale.metersPerPointY ?? target.scale.metersPerPoint)
      )
        throw new Error(
          "The scaled tool crosses different or unresolved scales. Choose an explicit page or region scale, or turn off Match drawing scale.",
        );
    }
  }
  return placed;
}
