import { PDFDict, PDFDocument, PDFRef } from "pdf-lib";
import {
  annotationFingerprint,
  validateImportedAnnotations,
} from "../annotation-data";
import { remapGroups } from "../markup-groups";
import { orderedPages, projectSchema } from "../model";
import { validateSourceFiles, type DocumentSnapshot } from "../project";
import { archiveInitialSource, bindWorkingPDF } from "./source-pages";
import { copyPDFPages } from "./copy-pdf-pages";

export async function duplicateSheets(
  current: DocumentSnapshot,
  selected: number[],
) {
  await validateSourceFiles(current.project, current.pdf, current.originals);
  const pdf = await PDFDocument.load(current.pdf),
    originalCount = pdf.getPageCount();
  await validateImportedAnnotations(
    pdf,
    current.project.annotationSources,
    current.pdf,
  );
  const order = orderedPages(current.project, originalCount);
  if (
    !selected.length ||
    new Set(selected).size !== selected.length ||
    selected.some((page) => !order.includes(page))
  )
    throw new Error(
      "Select included sheets to duplicate, with each sheet selected once.",
    );
  const pages = order.filter((page) => selected.includes(page));
  const project = structuredClone(current.project),
    originals = { ...current.originals };
  await archiveInitialSource(project, originals, current, originalCount);
  const result = copyPDFPages(pdf, pages);
  for (let i = 0; i < pages.length; i++) {
    const original = pages[i],
      page = result.indices[i];
    project.pageSources!.push({ ...project.pageSources![original] });
    const regions = new Map<string, string>();
    for (const region of current.project.scaleRegions.filter(
      (r) => r.page === original,
    )) {
      const id = crypto.randomUUID();
      regions.set(region.id, id);
      project.scaleRegions.push({ ...structuredClone(region), page, id });
    }
    for (const markup of remapGroups(
      structuredClone(
        current.project.markups.filter((m) => m.page === original),
      ),
    )) {
      const calibration = markup.calibration;
      if (calibration?.kind === "region")
        calibration.id = regions.get(calibration.id) ?? calibration.id;
      if (calibration?.kind === "unresolved")
        calibration.regionIds = calibration.regionIds.map(
          (id) => regions.get(id) ?? id,
        );
      project.markups.push({ ...markup, page, id: crypto.randomUUID() });
    }
    for (const key of [
      "scales",
      "rotations",
      "crops",
      "regionSelection",
    ] as const) {
      const value = current.project[key][original];
      if (value !== undefined)
        Object.assign(project[key], { [page]: structuredClone(value) });
    }
    const binding = current.project.viewportSources[original];
    if (binding)
      project.viewportSources[page] = {
        ...structuredClone(binding),
        entries: binding.entries.map((entry) => ({
          ...structuredClone(entry),
          ...(entry.regionId
            ? { regionId: regions.get(entry.regionId) ?? entry.regionId }
            : {}),
        })),
      };
    for (const source of current.project.annotationSources.filter(
      (s) => s.page === original,
    )) {
      const [object, generation] = source.ref.split(" ").map(Number);
      const ref = result.refs.get(PDFRef.of(object, generation));
      if (!ref)
        throw new Error(
          "An editable annotation was not copied to its new sheet.",
        );
      project.annotationSources.push({
        ...source,
        page,
        ref: ref.toString(),
        digest:
          source.scope === "document"
            ? source.digest
            : await annotationFingerprint(
                pdf.context.lookup(ref, PDFDict),
                pdf.context,
              ),
      });
    }
  }
  const position = order.indexOf(pages.at(-1)!);
  project.pageOrder = [
    ...order.slice(0, position + 1),
    ...result.indices,
    ...order.slice(position + 1),
  ];
  const bytes = await pdf.save({ updateFieldAppearances: false });
  await bindWorkingPDF(project, bytes);
  const snapshot = {
    project: projectSchema.parse(project),
    pdf: bytes,
    originals,
  };
  await validateSourceFiles(snapshot.project, bytes, originals);
  await validateImportedAnnotations(
    pdf,
    snapshot.project.annotationSources,
    bytes,
  );
  return { snapshot, pages: result.indices, warnings: result.warnings };
}
export type DuplicatedSheets = Awaited<ReturnType<typeof duplicateSheets>>;
