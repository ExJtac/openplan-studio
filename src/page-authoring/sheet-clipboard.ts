import {
  PDFDocument,
  PDFDict,
  PDFName,
  PDFNumber,
  PDFObjectCopier,
  PDFPage,
  PDFPageLeaf,
} from "pdf-lib";
import { removeImportedAnnotations } from "../annotation-data";
import { collectImageAssets } from "../image-markup/assets";
import {
  emptyProject,
  orderedPages,
  scaleForPage,
  updatePageScales,
  type Scale,
  type ScalePage,
} from "../model";
import { organizePDFPages } from "../page-export";
import { combinePDFs, resolveLocalLinks } from "../pdf-combine";
import { validateSourceFiles, type DocumentSnapshot } from "../project";
import { bindWorkingPDF } from "./source-pages";

type Frame = Pick<ScalePage, "rotation" | "userUnit">;
export type PasteScale = "keep" | "missing" | "all";
export type SheetClip = Awaited<ReturnType<typeof copySheets>>;

// The workspace owns one detached selection. Never put a project's archive or
// its other sheets on the system clipboard or into the receiving project.
export async function copySheets(
  snapshot: DocumentSnapshot,
  selection: number[],
  labels?: string[] | null,
) {
  const { project, pdf, originals } = snapshot;
  await validateSourceFiles(project, pdf, originals);
  const source = await PDFDocument.load(pdf);
  const chosen = new Set(selection);
  const order = orderedPages(project, source.getPageCount()).filter((page) =>
    chosen.has(page),
  );
  if (!order.length || order.length !== selection.length)
    throw new Error("Choose one or more included pages, each only once.");
  // Live markups supersede their imported PDF appearances, including deletions.
  await removeImportedAnnotations(source, project.annotationSources, pdf);
  const unresolved = resolveLocalLinks(source);
  const { disabledDestinations } = organizePDFPages(source, order, labels);
  const output = await PDFDocument.create();
  const copier = PDFObjectCopier.for(source.context, output.context);
  const name =
    project.name.replace(/\.(pdf|ops)$/i, "") + " — copied pages.pdf";
  const edits = emptyProject(name);
  const frames: Frame[] = [];
  let widgets = false;
  for (const [index, original] of order.entries()) {
    const sheet = source.getPage(index);
    const ref = copier.copy(sheet.ref);
    const node = output.context.lookup(ref);
    if (!(node instanceof PDFPageLeaf))
      throw new Error("The selected page is invalid.");
    node.delete(PDFName.of("StructParents"));
    const annotations = node.Annots();
    for (let i = 0; i < (annotations?.size() ?? 0); i++) {
      const annotation = annotations!.lookup(i, PDFDict);
      annotation.delete(PDFName.of("StructParent"));
      widgets ||=
        annotation.get(PDFName.of("Subtype")) === PDFName.of("Widget");
    }
    output.addPage(PDFPage.of(node, ref, output));
    const unit =
      sheet.node.lookupMaybe(PDFName.of("UserUnit"), PDFNumber)?.asNumber() ??
      1;
    frames.push({
      userUnit: Number.isFinite(unit) && unit > 0 ? unit : 1,
      rotation: sheet.getRotation().angle + (project.rotations[original] ?? 0),
    });
    for (const key of [
      "rotations",
      "crops",
      "scales",
      "regionSelection",
      "viewportSources",
    ] as const) {
      const value = project[key][original];
      if (value !== undefined)
        Object.assign(edits[key], { [index]: structuredClone(value) });
    }
  }
  for (const key of [
    "PageLabels",
    "OCProperties",
    ...(widgets ? ["AcroForm"] : []),
  ]) {
    const value = source.catalog.get(PDFName.of(key));
    if (value) output.catalog.set(PDFName.of(key), copier.copy(value));
  }
  // Cross-page form and annotation references can pull in unselected pages.
  if (
    output.context
      .enumerateIndirectObjects()
      .filter(([, obj]) => obj instanceof PDFPageLeaf).length !== order.length
  )
    throw new Error(
      "A shared form or annotation refers to another sheet. Select the linked sheets together to copy them.",
    );
  const indexByPage = new Map(order.map((page, i) => [page, i]));
  edits.markups = structuredClone(
    project.markups.filter((m) => chosen.has(m.page)),
  ).map((m) => ({ ...m, page: indexByPage.get(m.page)! }));
  edits.scaleRegions = structuredClone(
    project.scaleRegions.filter((r) => chosen.has(r.page)),
  ).map((r) => ({ ...r, page: indexByPage.get(r.page)! }));
  edits.hiddenLayers = project.hiddenLayers.filter((layer) =>
    edits.markups.some((m) => m.layer === layer),
  );
  edits.imageAssets = collectImageAssets(edits.markups, project.imageAssets);
  const bytes = await output.save({ updateFieldAppearances: false });
  await bindWorkingPDF(edits, bytes);
  const warnings: string[] = [];
  if (disabledDestinations || unresolved)
    warnings.push(
      "Links to omitted or unresolved destinations may be unavailable.",
    );
  return { name, bytes, edits, frames, warnings, sourceName: project.name };
}

export async function pasteSheets(
  base: DocumentSnapshot,
  after: number,
  clip: SheetClip,
  mode: PasteScale,
  destination: Frame,
  before = false,
) {
  let edits = structuredClone(clip.edits);
  const scale = base.project.scales[after];
  if (mode !== "keep" && scale) {
    const defaults: Record<number, Scale> = {};
    clip.frames.forEach((frame, page) => {
      if (mode === "all" || !edits.scales[page])
        defaults[page] = scaleForPage(scale, destination, frame);
    });
    // Set defaults for future measurements without changing existing takeoffs.
    edits = updatePageScales(edits, defaults, false);
  }
  const result = await combinePDFs(
    base,
    [{ name: clip.name, bytes: clip.bytes, sheetEdits: edits }],
    after,
  );
  const first = result.snapshot.project.pageSources!.length - result.addedPages;
  if (before) {
    const order = result.snapshot.project.pageOrder!;
    const index = order.indexOf(after);
    const inserted = order.splice(index + 1, result.addedPages);
    order.splice(index, 0, ...inserted);
  }
  return { ...result, first, warnings: [...clip.warnings, ...result.warnings] };
}
