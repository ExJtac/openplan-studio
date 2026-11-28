import { PDFDocument, type PDFPage } from "pdf-lib";
import { cropBoxSchema, type CropBox, type Project } from "./model";
import { removeImportedAnnotations } from "./annotation-data";

function normalizedPDFBox(box: CropBox): CropBox {
  const x2 = box.x + box.width,
    y2 = box.y + box.height;
  return cropBoxSchema.parse({
    x: Math.min(box.x, x2),
    y: Math.min(box.y, y2),
    width: Math.abs(box.width),
    height: Math.abs(box.height),
  });
}
export function pageCropGeometry(page: PDFPage) {
  const media = normalizedPDFBox(page.getMediaBox());
  const crop = normalizedPDFBox(page.getCropBox());
  const x = Math.max(media.x, crop.x),
    y = Math.max(media.y, crop.y);
  const width = Math.min(media.x + media.width, crop.x + crop.width) - x;
  const height = Math.min(media.y + media.height, crop.y + crop.height) - y;
  // Match PDF.js's visible box: normalized intersection, or MediaBox when empty.
  const source = width > 0 && height > 0 ? { x, y, width, height } : media;
  return { media, source };
}
export function cropWithinMedia(value: CropBox, media: CropBox): CropBox {
  const crop = cropBoxSchema.parse(value),
    tolerance = 1e-7;
  const right = crop.x + crop.width,
    top = crop.y + crop.height;
  if (
    crop.x < media.x - tolerance ||
    crop.y < media.y - tolerance ||
    right > media.x + media.width + tolerance ||
    top > media.y + media.height + tolerance
  )
    throw new Error("The crop must stay inside the sheet's media boundary.");
  const x = Math.max(media.x, crop.x),
    y = Math.max(media.y, crop.y);
  return cropBoxSchema.parse({
    x,
    y,
    width: Math.min(right, media.x + media.width) - x,
    height: Math.min(top, media.y + media.height) - y,
  });
}
export function validatedPageCrops(pdf: PDFDocument, crops: Project["crops"]) {
  return Object.entries(crops).map(([key, value]) => {
    const index = Number(key);
    if (
      !/^(0|[1-9]\d*)$/.test(key) ||
      !Number.isSafeInteger(index) ||
      index >= pdf.getPageCount()
    )
      throw new Error("The crop references a page outside its source PDF.");
    return {
      page: pdf.getPage(index),
      crop: cropWithinMedia(value, pageCropGeometry(pdf.getPage(index)).media),
    };
  });
}
export function applyPageCrops(pdf: PDFDocument, crops: Project["crops"]) {
  for (const { page, crop } of validatedPageCrops(pdf, crops))
    page.setCropBox(crop.x, crop.y, crop.width, crop.height);
}
export async function prepareCropPreview(
  source: Uint8Array,
  project: Project,
  pageIndex: number,
) {
  const pdf = await PDFDocument.load(source);
  const page = pdf.getPage(pageIndex),
    geometry = pageCropGeometry(page);
  await removeImportedAnnotations(pdf, project.annotationSources, source);
  const { media } = geometry;
  page.setCropBox(media.x, media.y, media.width, media.height);
  return { bytes: await pdf.save(), ...geometry };
}
