import { PDFDocument, PDFName, PDFNumber, degrees } from "pdf-lib";
import { emptyProject, type Markup } from "../../src/model";
import {
  setAnnotationMetadata,
  inspectAnnotations,
} from "../../src/annotation-data";
export async function cropFixture() {
  const pdf = await PDFDocument.create();
  const marks: Markup[] = [];
  for (let i = 0; i < 4; i++) {
    const p = pdf.addPage([480, 360]);
    p.setMediaBox(40, 60, 480, 360);
    p.setCropBox(60, 80, 440, 320);
    p.setRotation(degrees(i * 90));
    p.node.set(PDFName.of("UserUnit"), PDFNumber.of(1.5));
    p.drawText(`CROP SOURCE ${i + 1}`, { x: 150, y: 250, size: 14 });
    const mark: Markup = {
      id: `length-${i}`,
      page: i,
      kind: "length",
      points: [
        { x: 150, y: 180 },
        { x: 250, y: 180 },
      ],
      color: "#d94841",
      width: 2,
      text: `Dimension ${i + 1}`,
      author: "Reviewer",
      status: "Open",
      layer: "General",
      created: "2026-11-28",
      depthMeters: 0,
    };
    marks.push(mark);
    if (i === 0) {
      const native = pdf.context.obj({
        Type: "Annot",
        Subtype: "Line",
        L: [150, 180, 250, 180],
        Rect: [145, 170, 255, 190],
        C: [1, 0, 0],
      });
      await setAnnotationMetadata(native, pdf.context, mark, {
        metersPerPoint: 0.01,
        unit: "m",
        label: "Calibrated",
      });
      p.node.addAnnot(pdf.context.register(native));
    }
  }
  const source = await pdf.save(),
    { project } = await inspectAnnotations(source, "crop-source.pdf");
  project.markups.push(...marks.slice(1));
  for (let i = 0; i < 4; i++)
    project.scales[i] = {
      metersPerPoint: 0.01,
      unit: "m",
      label: "Calibrated",
    };
  project.markups.push({
    ...marks[0],
    id: "outside",
    kind: "count",
    points: [{ x: 50, y: 65 }],
    text: "Outside crop",
  });
  return { source, project, empty: emptyProject("empty.pdf") };
}
