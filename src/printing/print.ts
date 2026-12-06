import type { ImageAssets } from "../image-markup/assets";
import {
  AnnotationMode,
  PermissionFlag,
  type PageViewport,
  type PDFDocumentProxy,
} from "pdfjs-dist";
import {
  checkPrintJobBudget,
  printRasterSize,
  type PrintRequest,
  type PrintResolution,
  type PrintResult,
} from "../../electron/print-contract.mjs";
import {
  appearanceBounds,
  renderMarkupSVG,
  prepareMarkupAppearance,
} from "../appearance";
import {
  appearanceStyle,
  orderedPages,
  type Markup,
  type Project,
  type Scale,
} from "../model";

export type PrintOptions = {
  dpi: PrintResolution;
  range: "current" | "selected" | "all";
  selected: readonly number[];
};

export function printSheetOrder(
  project: Project,
  pageCount: number,
  currentPage: number,
  options: Pick<PrintOptions, "range" | "selected">,
) {
  const included = orderedPages(project, pageCount);
  if (options.range === "all") return included;
  const requested = new Set(
    options.range === "current" ? [currentPage] : options.selected,
  );
  const sheets = included.filter((page) => requested.has(page));
  if (!sheets.length || sheets.length !== requested.size)
    throw new Error("Choose at least one included sheet to print.");
  return sheets;
}

export async function permittedPrintDpi(
  doc: Pick<PDFDocumentProxy, "getPermissions">,
) {
  const permissions = await doc.getPermissions();
  if (!permissions) return 300;
  if (!permissions.has(PermissionFlag.PRINT))
    throw new Error("The source PDF does not allow printing.");
  return permissions.has(PermissionFlag.PRINT_HIGH_QUALITY) ? 300 : 150;
}

async function addVisibleMarkups(
  context: CanvasRenderingContext2D,
  markups: Markup[],
  scale: Scale | undefined,
  view: PageViewport,
  assets?: ImageAssets,
  signal?: AbortSignal,
) {
  for (const markup of markups) {
    signal?.throwIfAborted();
    const bounds = appearanceBounds(markup, view, scale);
    const x = Math.max(0, bounds.x),
      y = Math.max(0, bounds.y),
      width = Math.min(view.width, bounds.x + bounds.width) - x,
      height = Math.min(view.height, bounds.y + bounds.height) - y;
    if (width <= 0 || height <= 0) continue;
    const svg = await renderMarkupSVG(
      markup,
      view,
      scale,
      { x, y, width, height },
      assets,
    );
    signal?.throwIfAborted();
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      signal?.throwIfAborted();
      context.globalCompositeOperation =
        appearanceStyle(markup).blendMode === "multiply"
          ? "multiply"
          : "source-over";
      context.drawImage(image, x, y, width, height);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

export async function printDocumentSheets(
  doc: PDFDocumentProxy,
  project: Project,
  currentPage: number,
  options: PrintOptions,
  submit: (request: PrintRequest) => Promise<PrintResult>,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  const order = printSheetOrder(project, doc.numPages, currentPage, options);
  const maxDpi = await permittedPrintDpi(doc);
  if (options.dpi > maxDpi)
    throw new Error(`The source PDF limits printing to ${maxDpi} dpi.`);
  const plan = [];
  let pixels = 0;
  for (const index of order) {
    const page = await doc.getPage(index + 1);
    signal?.throwIfAborted();
    const rotation = (page.rotate + (project.rotations[index] ?? 0)) % 360;
    const view = page.getViewport({ scale: 1, rotation });
    const size = printRasterSize(view.width, view.height, options.dpi);
    pixels += size.pixelWidth * size.pixelHeight;
    checkPrintJobBudget(pixels, 0);
    plan.push({ index, page, view, ...size });
  }

  const optionalContentConfigPromise = Promise.resolve(
    await doc.getOptionalContentConfig({ intent: "print" }),
  );
  const printAnnotationStorage = await doc.annotationStorage.print;
  const markupsByPage = new Map(order.map((index) => [index, [] as Markup[]]));
  const hiddenLayers = new Set(project.hiddenLayers);
  for (const markup of project.markups)
    if (!hiddenLayers.has(markup.layer))
      markupsByPage.get(markup.page)?.push(markup);
  await prepareMarkupAppearance([...markupsByPage.values()].flat());
  signal?.throwIfAborted();
  const canvas = document.createElement("canvas");
  const sheets: PrintRequest["sheets"] = [];
  let bytes = 0;
  for (const { index, page, view, pixelWidth, pixelHeight } of plan) {
    signal?.throwIfAborted();
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
    const context = canvas.getContext("2d", { alpha: false });
    if (!context)
      throw new Error("The drawing could not allocate a print canvas.");
    const sx = pixelWidth / view.width,
      sy = pixelHeight / view.height;
    const task = page.render({
      canvas,
      viewport: view,
      intent: "print",
      annotationMode: AnnotationMode.ENABLE_STORAGE,
      optionalContentConfigPromise,
      printAnnotationStorage,
      transform: [sx, 0, 0, sy, 0, 0],
      background: "white",
    });
    const cancelRender = () => task.cancel();
    signal?.addEventListener("abort", cancelRender, { once: true });
    try {
      await task.promise;
      signal?.throwIfAborted();
      context.setTransform(sx, 0, 0, sy, 0, 0);
      await addVisibleMarkups(
        context,
        markupsByPage.get(index)!,
        project.scales[index],
        view,
        project.imageAssets,
        signal,
      );
      const png = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (blob) =>
            blob
              ? resolve(blob)
              : reject(
                  new Error("The sheet could not be encoded for printing."),
                ),
          "image/png",
        ),
      );
      signal?.throwIfAborted();
      bytes += png.size;
      checkPrintJobBudget(pixels, bytes);
      sheets.push({
        width: view.width,
        height: view.height,
        png: new Uint8Array(await png.arrayBuffer()),
      });
    } catch (error) {
      signal?.throwIfAborted();
      throw error;
    } finally {
      signal?.removeEventListener("abort", cancelRender);
      canvas.width = canvas.height = 1;
    }
  }
  signal?.throwIfAborted();
  return submit({ dpi: options.dpi, sheets });
}
