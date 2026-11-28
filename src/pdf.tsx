import {
  GlobalWorkerOptions,
  getDocument,
  type PDFDocumentProxy,
} from "pdfjs-dist";
import worker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { PDFDocument, StandardFonts, rgb, degrees } from "pdf-lib";
import { renderToStaticMarkup } from "react-dom/server";
import type { Project } from "./model";
import { MarkupShape } from "./MarkupShape";
GlobalWorkerOptions.workerSrc = worker;
export async function openPDF(bytes: Uint8Array) {
  const task = getDocument({
    data: bytes.slice(),
    cMapUrl: new URL("pdfjs/cmaps/", document.baseURI).href,
    cMapPacked: true,
    standardFontDataUrl: new URL("pdfjs/standard_fonts/", document.baseURI)
      .href,
    wasmUrl: new URL("pdfjs/wasm/", document.baseURI).href,
    iccUrl: new URL("pdfjs/iccs/", document.baseURI).href,
  });
  try {
    return await task.promise;
  } catch (error) {
    await task.destroy();
    throw error;
  }
}
export async function demoPDF() {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const p = pdf.addPage([1000, 720]);
  const ink = rgb(0.2, 0.27, 0.3),
    gray = rgb(0.5, 0.57, 0.59);
  p.drawText("NORTH / HOUSE", {
    x: 55,
    y: 663,
    size: 24,
    font: bold,
    color: ink,
  });
  p.drawText("GROUND FLOOR PLAN    /    A-101", {
    x: 55,
    y: 640,
    size: 10,
    font,
    color: gray,
  });
  const rect = (x: number, y: number, w: number, h: number, width = 2) =>
    p.drawRectangle({
      x,
      y,
      width: w,
      height: h,
      borderWidth: width,
      borderColor: ink,
    });
  rect(65, 120, 720, 470, 4);
  rect(65, 350, 260, 240);
  rect(325, 350, 200, 240);
  rect(525, 350, 260, 240);
  rect(65, 120, 260, 230);
  rect(525, 120, 260, 230);
  rect(345, 180, 150, 65, 1);
  const room = (text: string, x: number, y: number) => {
    p.drawText(text, { x, y, size: 13, font: bold, color: ink });
  };
  room("LIVING ROOM", 130, 465);
  room("KITCHEN", 380, 465);
  room("PRIMARY SUITE", 590, 465);
  room("STUDIO", 150, 225);
  room("ENTRY", 385, 290);
  room("BEDROOM", 610, 225);
  for (const [x, y] of [
    [65, 410],
    [65, 190],
    [785, 410],
    [785, 190],
  ])
    p.drawRectangle({
      x: x - 3,
      y,
      width: 6,
      height: 75,
      color: rgb(0.85, 0.94, 0.95),
      borderColor: gray,
      borderWidth: 1,
    });
  p.drawLine({
    start: { x: 65, y: 95 },
    end: { x: 785, y: 95 },
    thickness: 1,
    color: gray,
  });
  p.drawText("40'-0\"", { x: 400, y: 78, size: 10, font, color: gray });
  p.drawText("REFERENCE DRAWING", {
    x: 815,
    y: 580,
    size: 10,
    font: bold,
    color: ink,
  });
  p.drawText("Demo only - not for construction", {
    x: 815,
    y: 560,
    size: 8,
    font,
    color: gray,
  });
  p.drawText("Scale: 1:48", { x: 815, y: 530, size: 10, font, color: ink });
  p.drawText("OPENPLAN STUDIO  /  SAMPLE PROJECT", {
    x: 55,
    y: 35,
    size: 9,
    font,
    color: gray,
  });
  const p2 = pdf.addPage([720, 540]);
  p2.drawText("DRAWING NOTES", {
    x: 50,
    y: 470,
    size: 24,
    font: bold,
    color: ink,
  });
  [
    "1. Verify dimensions against current issued drawings.",
    "2. Calibrate the page before taking measurements.",
    "3. Keep editable project files with the source PDF.",
  ].forEach((s, i) =>
    p2.drawText(s, { x: 50, y: 410 - i * 30, size: 12, font, color: ink }),
  );
  return pdf.save();
}
async function svgPNG(svg: string, width: number, height: number) {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement("canvas");
    const factor = Math.min(2, Math.sqrt(16_000_000 / (width * height)));
    canvas.width = Math.ceil(width * factor);
    canvas.height = Math.ceil(height * factor);
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) =>
          b
            ? resolve(b)
            : reject(new Error("Could not render markup overlay.")),
        "image/png",
      ),
    );
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}
export async function exportPDF(
  source: Uint8Array,
  project: Project,
  renderDoc: PDFDocumentProxy,
) {
  const pdf = await PDFDocument.load(source);
  for (let i = 0; i < pdf.getPageCount(); i++) {
    const page = pdf.getPage(i),
      viewPage = await renderDoc.getPage(i + 1);
    const rotation = (viewPage.rotate + (project.rotations[i] ?? 0)) % 360;
    page.setRotation(degrees(rotation));
    const marks = project.markups.filter(
      (m) => m.page === i && !project.hiddenLayers.includes(m.layer),
    );
    if (!marks.length) continue;
    const view = viewPage.getViewport({ scale: 1, rotation });
    const projectPoint = (p: { x: number; y: number }) => {
      const [x, y] = view.convertToViewportPoint(p.x, p.y);
      return { x, y };
    };
    const svg = renderToStaticMarkup(
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width={view.width}
        height={view.height}
        viewBox={`0 0 ${view.width} ${view.height}`}
        fontFamily="sans-serif"
      >
        {marks.map((m) => (
          <MarkupShape
            key={m.id}
            markup={m}
            projectPoint={projectPoint}
            scale={project.scales[i]}
          />
        ))}
      </svg>,
    );
    const png = await pdf.embedPng(await svgPNG(svg, view.width, view.height));
    const origin = view.convertToPdfPoint(0, view.height);
    const next = view.convertToPdfPoint(view.width, view.height);
    const rad = Math.atan2(next[1] - origin[1], next[0] - origin[0]);
    page.drawImage(png, {
      x: origin[0],
      y: origin[1],
      width: view.width / viewPage.userUnit,
      height: view.height / viewPage.userUnit,
      rotate: degrees((rad * 180) / Math.PI),
    });
  }
  return pdf.save();
}
