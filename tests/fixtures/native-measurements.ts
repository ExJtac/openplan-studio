import {
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFHexString,
  degrees,
} from "pdf-lib";
export async function nativeMeasurementFixture() {
  const pdf = await PDFDocument.create();
  const format = (U: string, C: number) => ({ U: PDFHexString.fromText(U), C });
  for (let index = 0; index < 2; index++) {
    const page = pdf.addPage([600, 400]);
    page.setMediaBox(20, 30, 600, 400);
    page.setCropBox(30, 40, 580, 380);
    page.setRotation(degrees(index * 90));
    page.node.set(PDFName.of("UserUnit"), PDFNumber.of(index + 1));
    page.drawText(`NATIVE MEASUREMENTS ${index + 1}`, {
      x: 60,
      y: 380,
      size: 14,
    });
    const metric = {
      Type: "Measure",
      Subtype: "RL",
      R: PDFHexString.fromText("0.05 m / PDF unit"),
      X: [format("m", 0.05)],
      D: [format("m", 1)],
      A: [format("m²", 1)],
    };
    const annotations = [
      {
        Subtype: "Line",
        IT: "LineDimension",
        L: [70, 300, 100, 340],
        Rect: [50, 270, 150, 370],
        LE: ["ClosedArrow", "ClosedArrow"],
        LL: 12,
        LLE: 3,
        LLO: 2,
        Cap: true,
        CP: "Top",
        CO: [2, 3],
        Contents: PDFHexString.fromText("Survey diagonal"),
        Measure: {
          Type: "Measure",
          Subtype: "RL",
          R: PDFHexString.fromText("Independent axes"),
          X: [format("ft", 0.1)],
          Y: [format("in", 2.4)],
          CYX: 1 / 12,
          D: [{ ...format("ft", 1), F: "F", D: 16 }],
          A: [format("sq ft", 1)],
        },
      },
      {
        Subtype: "PolyLine",
        IT: "PolyLineDimension",
        Vertices: [300, 320, 400, 320, 400, 260],
        Rect: [290, 250, 410, 330],
        Measure: metric,
        Contents: PDFHexString.fromText("Cable route"),
      },
      {
        Subtype: "PolyLine",
        IT: "PolyLineDimension",
        Vertices: [70, 160, 170, 160, 170, 210, 70, 210, 70, 160],
        Rect: [60, 150, 180, 220],
        Measure: metric,
        Contents: PDFHexString.fromText("Closed route"),
      },
      {
        Subtype: "Polygon",
        IT: "PolygonDimension",
        Vertices: [300, 160, 400, 160, 400, 210, 300, 210],
        Rect: [290, 150, 410, 220],
        Measure: metric,
        Contents: PDFHexString.fromText("Slab quantity"),
      },
      {
        Subtype: "Line",
        IT: "LineDimension",
        L: [70, 80, 170, 80],
        Rect: [60, 70, 180, 90],
        Contents: PDFHexString.fromText("Uncalibrated detail"),
      },
      {
        Subtype: "Line",
        IT: "LineDimension",
        L: [300, 80, 400, 80],
        Rect: [290, 70, 410, 90],
        Measure: { Subtype: "GEO" },
        Contents: PDFHexString.fromText("Geographic measure"),
      },
    ];
    for (const annotation of annotations)
      page.node.addAnnot(
        pdf.context.register(
          pdf.context.obj({
            Type: "Annot",
            F: 4,
            C: [0.1, 0.3, 0.8],
            BS: { W: 1.5 },
            T: PDFHexString.fromText("Surveyor"),
            ...annotation,
          }),
        ),
      );
  }
  return pdf.save();
}
