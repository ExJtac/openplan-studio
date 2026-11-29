import { PDFDocument, PDFName, PDFNumber } from "pdf-lib";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { openPDF } from "../pdf";
import { appendAnnotations } from "../annotation-export";
import type { DocumentResources } from "../documents/session";
import { exportOverlay, type ExportLayer } from "./export";
import {
  differenceMarkups,
  differenceRows,
  type DifferenceReviews,
} from "./difference-review";
import type { DifferenceResult } from "./difference";

export async function exportDifferences(
  layers: ExportLayer[],
  result: DifferenceResult,
  reviews: DifferenceReviews,
  created: string,
  resources: DocumentResources<PDFDocumentProxy>,
) {
  // Reuse the same overlay geometry and standard editable annotation exporter.
  // A new comparison PDF never modifies either source or inherits its scale.
  await resources.dispose();
  const data = await exportOverlay(layers),
    pdf = await PDFDocument.load(data);
  const document = resources.own(await openPDF(data));
  try {
    const page = pdf.getPage(0),
      rendered = await document.getPage(1),
      view = rendered.getViewport({ scale: 1 });
    const unit = page.node.lookup(PDFName.of("UserUnit"), PDFNumber).asNumber();
    const marks = differenceMarkups(
      result,
      reviews,
      created,
      Array.from({ length: result.regions.length / 5 }, (_, i) => i),
    ).map((mark) => ({
      ...mark,
      points: mark.points.map((p) => ({ x: p.x / unit, y: p.y / unit })),
    }));
    await appendAnnotations(pdf, page, marks, view, unit);
    pdf.setTitle("OpenPlan drawing differences");
    pdf.setSubject(
      "Candidate visual differences on aligned raster drawings. Review clouds are editable; source PDFs are unchanged. Recalibrate before measuring.",
    );
    await pdf.attach(
      new TextEncoder().encode(
        JSON.stringify(
          {
            format: "openplan-difference-report",
            version: 1,
            created,
            coordinates:
              "physical PDF points, top-left origin in alignment reference frame",
            bounds: result.bounds,
            resolution: {
              width: result.width,
              height: result.height,
              dpi: result.dpi,
            },
            settings: result.settings,
            changedPixels: result.changedPixels,
            analyzedPixels: result.analyzedPixels,
            filteredPixels: result.filteredPixels,
            drawings: layers.map(({ raster, ...l }) => ({
              ...l,
              sourceView: raster.sourceView,
              paper: raster.paper,
              dpi: raster.dpi,
            })),
            regions: differenceRows(result, reviews),
          },
          null,
          2,
        ),
      ),
      "difference-report.json",
      {
        mimeType: "application/json",
        description:
          "Detection settings, source geometry, changed regions, review status and notes. Original PDFs are not embedded.",
      },
    );
    return await pdf.save();
  } finally {
    await resources.release(document);
  }
}
