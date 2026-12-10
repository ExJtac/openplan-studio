import type { ImageAssets } from "../image-markup/assets";
import { MarkupShape } from "../MarkupShape";
import type { Markup, Point, Scale } from "../model";

// Transient paint only: the pointer preview is never selectable or persisted.
export function ToolPlacementPreview({
  markups,
  imageAssets,
  projectPoint,
  scale,
}: {
  markups: Markup[];
  imageAssets?: ImageAssets;
  projectPoint: (p: Point) => Point;
  scale?: Scale;
}) {
  return (
    <g
      data-testid="tool-placement-preview"
      className="tool-placement-preview"
      aria-hidden="true"
    >
      {markups.map((m, index) => (
        // Placement mints new identities on every pointer move.
        <MarkupShape
          key={index}
          markup={m}
          imageAssets={imageAssets}
          projectPoint={projectPoint}
          scale={scale}
        />
      ))}
    </g>
  );
}
