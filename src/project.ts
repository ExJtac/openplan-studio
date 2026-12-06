import { validateViewportSources } from "./pdf-viewports";
import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import { projectSchema, validateProjectPages, type Project } from "./model";
import { sourceFingerprint } from "./digest";
import { validatedPageCrops } from "./page-crop";
import { verifyImageAssets } from "./image-markup/assets";
export type SourceFiles = Record<string, Uint8Array>;
export type DocumentSnapshot = {
  project: Project;
  pdf: Uint8Array;
  originals: SourceFiles;
};
export async function validateSourceFiles(
  project: Project,
  pdf: Uint8Array,
  originals: SourceFiles,
) {
  projectSchema.parse(project);
  await verifyImageAssets(project.imageAssets);
  // Unmodified originals may be encrypted. Archiving their bytes does not
  // require the editing library; the viewer validates their page references.
  if (
    project.pageSources ||
    Object.keys(project.crops).length ||
    Object.keys(project.viewportSources).length
  ) {
    const parsed = await PDFDocument.load(pdf);
    validatedPageCrops(parsed, project.crops);
    await validateViewportSources(parsed, pdf, project);
    validateProjectPages(project, parsed.getPageCount());
  }
  if (
    project.documentDigest &&
    (await sourceFingerprint(pdf)) !== project.documentDigest
  )
    throw new Error(
      "The working PDF does not match the combined project's recorded digest.",
    );
  for (const source of project.sourceDocuments ?? []) {
    const bytes = Object.hasOwn(originals, source.id)
      ? originals[source.id]
      : undefined;
    if (!bytes || (await sourceFingerprint(bytes)) !== source.digest)
      throw new Error(
        `Original source PDF is missing or changed: ${source.name}`,
      );
    if ((await PDFDocument.load(bytes)).getPageCount() !== source.pageCount)
      throw new Error(
        `Original source page count does not match: ${source.name}`,
      );
  }
}
export async function saveProject(
  project: Project,
  pdf: Uint8Array,
  originals: SourceFiles = {},
) {
  await validateSourceFiles(project, pdf, originals);
  const zip = new JSZip();
  zip.file("project.json", JSON.stringify(project, null, 2));
  zip.file("document.pdf", pdf);
  for (const source of project.sourceDocuments ?? [])
    zip.file(`sources/${source.id}.pdf`, originals[source.id]);
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}
export async function loadProject(bytes: ArrayBuffer) {
  const zip = await JSZip.loadAsync(bytes);
  const meta = zip.file("project.json"),
    doc = zip.file("document.pdf");
  if (!meta || !doc)
    throw new Error("This project must contain project.json and document.pdf.");
  const project = projectSchema.parse(JSON.parse(await meta.async("string")));
  const pdf = await doc.async("uint8array");
  const originals: SourceFiles = Object.create(null);
  for (const source of project.sourceDocuments ?? []) {
    const file = zip.file(`sources/${source.id}.pdf`);
    if (!file)
      throw new Error(`Original source PDF is missing: ${source.name}`);
    originals[source.id] = await file.async("uint8array");
  }
  await validateSourceFiles(project, pdf, originals);
  return { project, pdf, originals };
}
export async function download(
  bytes: Uint8Array | string,
  name: string,
  type: string,
) {
  const blob = new Blob(
    [typeof bytes === "string" ? bytes : new Uint8Array(bytes)],
    { type },
  );
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
