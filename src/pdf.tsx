import { createRevisionPageResolver } from "./model";
import { exportViewports } from "./pdf-viewports";
import {
  GlobalWorkerOptions,
  getDocument,
  type PDFDocumentProxy,
} from "pdfjs-dist";
import worker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { PDFDocument, StandardFonts, rgb, degrees, BlendMode } from "pdf-lib";
import { orderedPages, appearanceStyle, type Project } from "./model";
import { organizePDFPages } from "./page-export";
import {
  renderMarkupSVG,
  svgPNG,
  appearanceBounds,
  prepareMarkupAppearance,
} from "./appearance";
import { appendAnnotations } from "./annotation-export";
import { removeImportedAnnotations } from "./annotation-data";
import { applyPageCrops } from "./page-crop";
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
export async function exportPDF(
  source: Uint8Array,
  project: Project,
  renderDoc: PDFDocumentProxy,
  mode: "flattened" | "annotations" = "flattened",
  selection?: number[],
) {
  const pdf = await PDFDocument.load(source);
  await removeImportedAnnotations(pdf, project.annotationSources, source);
  applyPageCrops(pdf, project.crops);
  const activePages = orderedPages(project, pdf.getPageCount());
  const order = selection ?? activePages;
  if (order.some((i) => !activePages.includes(i)))
    throw new Error(
      "Only included sheets can be exported. Restore an excluded sheet first.",
    );
  const viewportWarnings = await exportViewports(pdf, source, project, order);
  for (const i of order) {
    const page = pdf.getPage(i),
      viewPage = await renderDoc.getPage(i + 1);
    const rotation = (viewPage.rotate + (project.rotations[i] ?? 0)) % 360;
    page.setRotation(degrees(rotation));
    const marks = project.markups.filter(
      (m) => m.page === i && !project.hiddenLayers.includes(m.layer),
    );
    if (!marks.length) continue;
    const view = viewPage.getViewport({ scale: 1, rotation });
    if (mode === "annotations") {
      await appendAnnotations(
        pdf,
        page,
        marks,
        view,
        viewPage.userUnit,
        project.scales[i],
        project.imageAssets,
      );
      continue;
    }
    await prepareMarkupAppearance(marks);
    // Composite each appearance in document order. Isolating highlights in one
    // page-wide transparent image would lose their blend with the underlying PDF.
    for (const markup of marks) {
      const full = appearanceBounds(markup, view, project.scales[i]);
      const x = Math.max(0, full.x),
        y = Math.max(0, full.y);
      const right = Math.min(view.width, full.x + full.width),
        bottom = Math.min(view.height, full.y + full.height);
      if (right <= x || bottom <= y) continue;
      const bounds = { x, y, width: right - x, height: bottom - y };
      const svg = await renderMarkupSVG(
        markup,
        view,
        project.scales[i],
        bounds,
        project.imageAssets,
      );
      const png = await pdf.embedPng(
        await svgPNG(
          svg,
          bounds.width,
          bounds.height,
          16_000_000 / marks.length,
        ),
      );
      const origin = view.convertToPdfPoint(x, bottom),
        next = view.convertToPdfPoint(right, bottom);
      const rad = Math.atan2(next[1] - origin[1], next[0] - origin[0]);
      page.drawImage(png, {
        x: origin[0],
        y: origin[1],
        width: bounds.width / viewPage.userUnit,
        height: bounds.height / viewPage.userUnit,
        rotate: degrees((rad * 180) / Math.PI),
        blendMode:
          appearanceStyle(markup).blendMode === "multiply"
            ? BlendMode.Multiply
            : BlendMode.Normal,
      });
    }
  }
  const resolveRevision = createRevisionPageResolver(project);
  const pageReport = organizePDFPages(
    pdf,
    order,
    await renderDoc.getPageLabels(),
    new Map(
      pdf.getPages().flatMap((_, index) => {
        const target = resolveRevision(index);
        return target !== null && target !== index && order.includes(target)
          ? [[index, target] as [number, number]]
          : [];
      }),
    ),
  );
  return { bytes: await pdf.save(), pageReport, viewportWarnings };
}
