import type { Frame } from "../markup-editing";
import type { ImageAssets } from "../image-markup/assets";
import type { Markup, Point, Project, ScaleScope } from "../model";
import { placeTool, type SavedTool, type ToolSet } from "../tool-library";

// What a click at the pointer would place, or why the click would be refused.
// The preview borrows the placement owner, so it never drifts from the result.
export type ToolPlacementPreview =
  | { ok: true; markups: Markup[]; imageAssets?: ImageAssets }
  | { ok: false; reason: string };

export function previewToolPlacement(
  saved: { tool: SavedTool; set: ToolSet; imageAssets?: ImageAssets },
  project: Project,
  frame: Frame,
  page: number,
  pointer: Point,
  scope: ScaleScope,
): ToolPlacementPreview {
  try {
    return {
      ok: true,
      markups: placeTool(
        saved.tool,
        saved.set,
        project,
        frame,
        page,
        pointer,
        scope,
      ),
      imageAssets: saved.imageAssets,
    };
  } catch (error) {
    return {
      ok: false,
      reason:
        error instanceof Error
          ? error.message
          : "The tool cannot be placed here.",
    };
  }
}
