import { sourceFingerprint } from "../digest";
import type { Project } from "../model";
import type { DocumentSnapshot, SourceFiles } from "../project";

// Called on the mutable operation draft; the input snapshot stays untouched.
export async function archiveInitialSource(
  project: Project,
  originals: SourceFiles,
  current: DocumentSnapshot,
  pageCount: number,
) {
  if (project.sourceDocuments) return;
  const id = crypto.randomUUID();
  originals[id] = current.pdf;
  project.sourceDocuments = [
    {
      id,
      name: project.name,
      digest: await sourceFingerprint(current.pdf),
      pageCount,
    },
  ];
  project.pageSources = Array.from({ length: pageCount }, (_, page) => ({
    sourceId: id,
    page,
  }));
}

export async function bindWorkingPDF(project: Project, pdf: Uint8Array) {
  const digest = await sourceFingerprint(pdf);
  project.documentDigest = digest;
  for (const binding of Object.values(project.viewportSources))
    binding.digest = digest;
  project.annotationSources = project.annotationSources.map((source) =>
    source.scope === "document" ? { ...source, digest } : source,
  );
}
