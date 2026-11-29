import { PDFDocument } from "pdf-lib";
import { z } from "zod";
import { orderedPages, type CropBox, type Project } from "../model";
import { pageCropGeometry, cropWithinMedia } from "../page-crop";
import type { DocumentSnapshot } from "../project";
import { prepareRenderingSource } from "../rendering-source";
import { paperFrame, paperBoxToPDF, transformBox } from "./paper-geometry";

export const paperMarginsSchema = z.object({
  left: z.number().finite().nonnegative(),
  top: z.number().finite().nonnegative(),
  right: z.number().finite().nonnegative(),
  bottom: z.number().finite().nonnegative(),
});
export type PaperMargins = z.infer<typeof paperMarginsSchema>;
export type BatchCropOptions =
  { mode: "margins"; margins: PaperMargins } | { mode: "source" | "media" };
export async function prepareBatchCrop(
  base: DocumentSnapshot,
  selected: number[],
) {
  const pdf = await PDFDocument.load(base.pdf);
  const order = orderedPages(base.project, pdf.getPageCount());
  if (
    !selected.length ||
    new Set(selected).size !== selected.length ||
    selected.some((p) => !order.includes(p))
  )
    throw new Error(
      "Select included sheets to crop, with each sheet selected once.",
    );
  const sheets = order
    .filter((p) => selected.includes(p))
    .map((page) => {
      const sheet = pdf.getPage(page),
        { media, source } = pageCropGeometry(sheet);
      const current = cropWithinMedia(
        base.project.crops[page] ?? source,
        media,
      );
      const frame = paperFrame(sheet, media, base.project.rotations[page]);
      const visible = transformBox(current, frame.transform);
      return {
        page,
        media,
        source,
        current,
        frame,
        margins: {
          left: Math.max(0, visible.x),
          top: Math.max(0, visible.y),
          right: Math.max(0, frame.width - visible.x - visible.width),
          bottom: Math.max(0, frame.height - visible.y - visible.height),
        },
      };
    });
  const crops = { ...base.project.crops };
  for (const sheet of sheets) crops[sheet.page] = sheet.media;
  const preview = await prepareRenderingSource(base.pdf, {
    ...base.project,
    crops,
  });
  return { base, sheets, preview: preview.bytes };
}
export type BatchCropPreparation = Awaited<ReturnType<typeof prepareBatchCrop>>;
export function reviewBatchCrop(
  prepared: BatchCropPreparation,
  options: BatchCropOptions,
) {
  const margins =
    options.mode === "margins"
      ? paperMarginsSchema.parse(options.margins)
      : null;
  return prepared.sheets.map((sheet) => {
    let crop: CropBox;
    if (margins) {
      const width = sheet.frame.width - margins.left - margins.right,
        height = sheet.frame.height - margins.top - margins.bottom;
      if (width <= 0 || height <= 0)
        return {
          ...sheet,
          error: "Margins must leave a visible sheet area.",
          crop: null,
        };
      crop = cropWithinMedia(
        paperBoxToPDF(
          { x: margins.left, y: margins.top, width, height },
          sheet.frame,
        ),
        sheet.media,
      );
    } else crop = options.mode === "source" ? sheet.source : sheet.media;
    return { ...sheet, crop, error: null };
  });
}
export function applyBatchCrop(
  prepared: BatchCropPreparation,
  options: BatchCropOptions,
): DocumentSnapshot {
  const reviewed = reviewBatchCrop(prepared, options);
  if (reviewed.some((s) => s.error))
    throw new Error(
      "Some selected sheets have invalid margins. Adjust the margins before applying the batch.",
    );
  const crops: Project["crops"] = { ...prepared.base.project.crops };
  for (const sheet of reviewed) {
    if (options.mode === "source") delete crops[sheet.page];
    else crops[sheet.page] = sheet.crop!;
  }
  return { ...prepared.base, project: { ...prepared.base.project, crops } };
}
