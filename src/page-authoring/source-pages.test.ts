import { expect, test } from "vitest";
import { PDFDocument } from "pdf-lib";
import { emptyProject, projectSchema, sourcePageDescription } from "../model";
import { saveProject, loadProject } from "../project";
import { sourceFingerprint } from "../digest";

test("legacy contiguous sources migrate once and repeated pages retain original provenance", async () => {
  const original = await PDFDocument.create();
  original.addPage([200, 300]);
  original.addPage([400, 500]);
  const bytes = await original.save();
  const digest = await sourceFingerprint(bytes);
  const legacy = {
    ...emptyProject("two.pdf"),
    version: 9,
    documentDigest: digest,
    sourceDocuments: [
      { id: "source", name: "two.pdf", digest, pageStart: 0, pageCount: 2 },
    ],
  };
  const project = projectSchema.parse(legacy);
  expect(project.version).toBe(20);
  expect(project.pageSources).toEqual([
    { sourceId: "source", page: 0 },
    { sourceId: "source", page: 1 },
  ]);
  expect(project.sourceDocuments![0]).not.toHaveProperty("pageStart");
  original.addPage([400, 500]);
  const working = await original.save();
  project.documentDigest = await sourceFingerprint(working);
  project.pageSources!.push({ sourceId: "source", page: 1 });
  project.pageOrder = [2, 0, 1];
  const saved = await saveProject(project, working, { source: bytes });
  const reopened = await loadProject(saved.buffer as ArrayBuffer);
  expect(reopened.project).toEqual(project);
  expect(reopened.originals.source).toEqual(bytes);
  expect(sourcePageDescription(reopened.project, 2)).toBe("two.pdf · page 2");
  expect(projectSchema.parse(project)).toEqual(project);
  expect(() =>
    projectSchema.parse({
      ...legacy,
      sourceDocuments: [{ ...legacy.sourceDocuments[0], pageStart: 1 }],
    }),
  ).toThrow(/original source ranges/);
});

test("source associations reject unknown originals, out-of-range pages, incomplete maps and forged legacy data", async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage();
  const bytes = await pdf.save(),
    digest = await sourceFingerprint(bytes);
  const project = {
    ...emptyProject("one.pdf"),
    documentDigest: digest,
    sourceDocuments: [{ id: "source", name: "one.pdf", digest, pageCount: 1 }],
    pageSources: [{ sourceId: "source", page: 0 }],
  };
  for (const pageSources of [
    undefined,
    [],
    [{ sourceId: "missing", page: 0 }],
    [{ sourceId: "source", page: 1 }],
  ])
    expect(projectSchema.safeParse({ ...project, pageSources }).success).toBe(
      false,
    );
  expect(projectSchema.safeParse({ ...project, version: 9 }).success).toBe(
    false,
  );
  await expect(
    saveProject(
      {
        ...project,
        pageSources: [...project.pageSources, ...project.pageSources],
      },
      bytes,
      { source: bytes },
    ),
  ).rejects.toThrow(/working PDF pages/);
});
