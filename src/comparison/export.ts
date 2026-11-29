import {
  PDFDocument,
  PDFName,
  PDFHexString,
  PDFNumber,
  PDFOperator,
  PDFOperatorNames,
  pushGraphicsState,
  popGraphicsState,
  concatTransformationMatrix,
  BlendMode,
} from "pdf-lib";
import { overlayBounds, pdfPlacement, type Matrix } from "./geometry";
import { canvasPNG, tint, type SheetRaster } from "./render";
import type { RegistrationResult } from "./registration";

export type ExportLayer = {
  name: string;
  raster: SheetRaster;
  matrix: Matrix;
  color: string;
  opacity: number;
  visible: boolean;
  automaticAlignment?: RegistrationResult;
  source: {
    name: string;
    page: number;
    additionalRotation: number;
    markups: boolean;
  };
};
export async function exportOverlay(layers: ExportLayer[]) {
  const bounds = overlayBounds(
    layers.map((l) => ({ paper: l.raster.paper, matrix: l.matrix })),
  );
  const unit = Math.max(1, bounds.width / 14400, bounds.height / 14400);
  if (unit > 75000)
    throw new Error(
      "The aligned paper exceeds the PDF page-size range. Reduce the offsets or scale.",
    );
  const pdf = await PDFDocument.create(),
    page = pdf.addPage([bounds.width / unit, bounds.height / unit]);
  page.node.set(PDFName.of("UserUnit"), PDFNumber.of(unit));
  const refs = layers.map((l) =>
    pdf.context.register(
      pdf.context.obj({ Type: "OCG", Name: PDFHexString.fromText(l.name) }),
    ),
  );
  pdf.catalog.set(
    PDFName.of("OCProperties"),
    pdf.context.obj({
      OCGs: refs,
      D: {
        Name: PDFHexString.fromText("Drawing overlays"),
        Order: refs,
        ON: refs.filter((_, i) => layers[i].visible),
        OFF: refs.filter((_, i) => !layers[i].visible),
      },
    }),
  );
  const properties = pdf.context.obj(
    Object.fromEntries(refs.map((ref, i) => [`Drawing${i + 1}`, ref])),
  );
  page.node.set(
    PDFName.of("Resources"),
    pdf.context.obj({ Properties: properties }),
  );
  for (let i = 0; i < layers.length; i++) {
    const layer = layers[i],
      canvas = tint(layer.raster, layer.color);
    let bytes: Uint8Array;
    try {
      bytes = await canvasPNG(canvas);
    } finally {
      canvas.width = canvas.height = 1;
    }
    const image = await pdf.embedPng(bytes);
    const matrix = pdfPlacement(layer.matrix, layer.raster.paper, bounds).map(
      (v) => v / unit,
    ) as Matrix;
    page.pushOperators(
      PDFOperator.of(PDFOperatorNames.BeginMarkedContentSequence, [
        PDFName.of("OC"),
        PDFName.of(`Drawing${i + 1}`),
      ]),
      pushGraphicsState(),
      concatTransformationMatrix(...matrix),
    );
    page.drawImage(image, {
      x: 0,
      y: 0,
      width: layer.raster.paper.width,
      height: layer.raster.paper.height,
      opacity: layer.opacity,
      blendMode: BlendMode.Multiply,
    });
    page.pushOperators(
      popGraphicsState(),
      PDFOperator.of(PDFOperatorNames.EndMarkedContent),
    );
  }
  pdf.setTitle("OpenPlan drawing overlay");
  pdf.setCreator("OpenPlan Studio");
  pdf.setSubject(
    "Raster appearance overlay with independently switchable PDF layers. Source drawings and calibrations are unchanged; recalibrate before measuring this comparison.",
  );
  await pdf.attach(
    new TextEncoder().encode(
      JSON.stringify(
        {
          format: "openplan-overlay-recipe",
          version: 1,
          coordinates: "physical PDF points, top-left origin",
          bounds,
          layers: layers.map(({ raster, ...l }) => ({
            ...l,
            paper: raster.paper,
            sourceView: raster.sourceView,
            resolution: {
              width: raster.width,
              height: raster.height,
              dpi: raster.dpi,
            },
          })),
        },
        null,
        2,
      ),
    ),
    "overlay-recipe.json",
    {
      mimeType: "application/json",
      description:
        "Source sheet names, alignment, colors and effective raster resolution; source PDFs are not embedded.",
    },
  );
  return pdf.save();
}
