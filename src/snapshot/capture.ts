import {
  AnnotationMode,
  PermissionFlag,
  type PDFDocumentProxy,
} from "pdfjs-dist";
import {
  paintPaperMarkups,
  prepareMarkupAppearance,
  type ViewBounds,
} from "../appearance";
import {
  admitImageBytes,
  maxImageBytes,
  supportedImageDimensions,
} from "../image-markup/assets";
import { sheetMarkups } from "../markup-editing";
import type { Project } from "../model";

export const snapshotResolutions = [72, 150, 300] as const;
export type SnapshotResolution = (typeof snapshotResolutions)[number];
export type SnapshotOptions = {
  dpi: SnapshotResolution;
  includeMarkups: boolean;
};

export function snapshotRasterSize(
  region: ViewBounds,
  dpi: SnapshotResolution,
) {
  const width = Math.ceil((region.width * dpi) / 72);
  const height = Math.ceil((region.height * dpi) / 72);
  if (!supportedImageDimensions(width, height))
    throw new Error(
      "The snapshot must fit within 8,192 pixels per side and 16 megapixels. Choose a smaller region or lower resolution.",
    );
  return { width, height };
}

export async function captureSnapshot(
  doc: PDFDocumentProxy,
  project: Project,
  page: number,
  region: ViewBounds,
  options: SnapshotOptions,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const permissions = await doc.getPermissions();
  signal.throwIfAborted();
  if (permissions && !permissions.has(PermissionFlag.COPY))
    throw new Error(
      "The source PDF does not allow copying content for snapshots.",
    );

  const sheet = await doc.getPage(page + 1);
  signal.throwIfAborted();
  const view = sheet.getViewport({
    scale: 1,
    rotation: (sheet.rotate + (project.rotations[page] ?? 0)) % 360,
  });
  if (
    !Object.values(region).every(Number.isFinite) ||
    region.x < 0 ||
    region.y < 0 ||
    region.width <= 0 ||
    region.height <= 0 ||
    region.width > view.width - region.x ||
    region.height > view.height - region.y
  )
    throw new Error("Draw the snapshot region inside the visible sheet.");

  const { width, height } = snapshotRasterSize(region, options.dpi);
  const canvas = document.createElement("canvas");
  try {
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { alpha: false });
    if (!context)
      throw new Error("The snapshot canvas could not be allocated.");
    const sx = width / region.width,
      sy = height / region.height;
    const transform = [sx, 0, 0, sy, -region.x * sx, -region.y * sy];
    const task = sheet.render({
      canvas,
      viewport: view,
      intent: "display",
      annotationMode: AnnotationMode.ENABLE,
      transform,
      background: "white",
    });
    const cancel = () => task.cancel();
    signal.addEventListener("abort", cancel, { once: true });
    try {
      await task.promise;
    } catch (error) {
      signal.throwIfAborted();
      throw error;
    } finally {
      signal.removeEventListener("abort", cancel);
    }
    signal.throwIfAborted();
    if (options.includeMarkups) {
      context.setTransform(
        ...(transform as [number, number, number, number, number, number]),
      );
      try {
        const marks = sheetMarkups(project, page);
        await prepareMarkupAppearance(marks);
        await paintPaperMarkups(context, marks, view, {
          region,
          scale: project.scales[page],
          assets: project.imageAssets,
          signal,
        });
      } catch (error) {
        signal.throwIfAborted();
        throw new Error(
          `Visible OpenPlan markups could not be included. Fix the reported markup or turn off Include visible OpenPlan markups. ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    const png = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) =>
          blob
            ? resolve(blob)
            : reject(new Error("The snapshot could not be encoded as PNG.")),
        "image/png",
      );
    });
    signal.throwIfAborted();
    if (png.size > maxImageBytes)
      throw new Error(
        "The snapshot PNG exceeds 8 MiB. Choose a smaller region or lower resolution.",
      );
    const bytes = new Uint8Array(await png.arrayBuffer());
    signal.throwIfAborted();
    const admitted = await admitImageBytes(bytes);
    signal.throwIfAborted();
    const corners = [
      [region.x, region.y],
      [region.x + region.width, region.y],
      [region.x, region.y + region.height],
    ].map(([x, y]) => {
      const [px, py] = view.convertToPdfPoint(x, y);
      return { x: px, y: py };
    });
    return { ...admitted, points: corners, view };
  } finally {
    canvas.width = canvas.height = 0;
  }
}
