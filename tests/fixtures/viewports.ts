import {
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFHexString,
  degrees,
} from "pdf-lib";
export async function viewportFixture() {
  const pdf = await PDFDocument.create();
  for (let i = 0; i < 2; i++) {
    const p = pdf.addPage([600, 400]);
    p.setMediaBox(20, 30, 600, 400);
    p.setCropBox(30, 40, 580, 380);
    p.setRotation(degrees(i * 90));
    p.node.set(PDFName.of("UserUnit"), PDFNumber.of(i + 1));
    p.drawText(`VIEWPORT SHEET ${i + 1}`, { x: 60, y: 380, size: 14 });
    const format = (unit: string, C: number) => ({
      Type: "NumberFormat",
      U: PDFHexString.fromText(unit),
      C,
      F: "F",
      D: 16,
    });
    const a = pdf.context.obj({
      Type: "Viewport",
      Name: PDFHexString.fromText("Architectural detail"),
      BBox: [50, 50, 350, 250],
      Measure: {
        Type: "Measure",
        Subtype: "RL",
        R: PDFHexString.fromText("Independent feet / inches"),
        X: [format("ft", 0.1)],
        Y: [format("in", 2.4)],
        CYX: 1 / 12,
        D: [format("ft", 1)],
        A: [format("sq ft", 1)],
      },
    });
    const b = pdf.context.obj({
      Type: "Viewport",
      Name: PDFHexString.fromText("Metric detail"),
      BBox: [150, 100, 450, 300],
      Measure: {
        Type: "Measure",
        Subtype: "RL",
        R: PDFHexString.fromText("0.02 meters per PDF unit"),
        X: [format("m", 0.02)],
        D: [format("m", 1)],
        A: [format("m²", 1)],
      },
    });
    const unsupported = pdf.context.obj({
      Type: "Viewport",
      Name: PDFHexString.fromText("Geographic region"),
      BBox: [400, 250, 550, 350],
      Measure: { Subtype: "GEO", GCS: { Type: "GEOGCS", EPSG: 4326 } },
    });
    p.node.set(
      PDFName.of("VP"),
      pdf.context.obj([
        pdf.context.register(a),
        pdf.context.register(b),
        pdf.context.register(unsupported),
      ]),
    );
  }
  return pdf.save();
}
