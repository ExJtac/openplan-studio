import { validateViewportSources } from "./pdf-viewports";
import { PDFDocument } from "pdf-lib";
import type { Project } from "./model";
import { removeImportedAnnotations } from "./annotation-data";
import { annotationInventory } from "./annotation-inventory";
import { applyPageCrops } from "./page-crop";
export async function prepareRenderingSource(
  source: Uint8Array,
  project: Project,
) {
  let pdf: PDFDocument;
  const hasCrops = Object.keys(project.crops).length > 0;
  try {
    pdf = await PDFDocument.load(source);
  } catch (error) {
    if (
      project.annotationSources.length ||
      hasCrops ||
      Object.keys(project.viewportSources).length
    )
      throw error;
    return {
      bytes: source,
      nativeCount: null,
      reasons: [
        "Native annotation inventory is unavailable for this document.",
      ],
    };
  }
  await validateViewportSources(pdf, source, project);
  if (project.annotationSources.length)
    await removeImportedAnnotations(pdf, project.annotationSources, source);
  applyPageCrops(pdf, project.crops);
  const inventory = annotationInventory(pdf);
  return {
    bytes:
      project.annotationSources.length || hasCrops ? await pdf.save() : source,
    nativeCount: inventory.issues.length ? null : inventory.entries.length,
    reasons: inventory.issues,
  };
}
