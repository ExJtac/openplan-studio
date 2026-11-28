import { sourceFingerprint } from "./digest";
import {
  PDFDocument,
  PDFDict,
  PDFArray,
  PDFRef,
  PDFStream,
  PDFName,
  PDFNumber,
  PDFString,
  PDFHexString,
  type PDFObject,
  type PDFContext,
} from "pdf-lib";
import { z } from "zod";
import { annotationInventory } from "./annotation-inventory";
import {
  emptyProject,
  markupSchema,
  scaleSchema,
  type AnnotationSource,
  type Project,
  type Markup,
  type Scale,
  markupScale,
} from "./model";
const metadataKey = PDFName.of("OpenPlan");
const metadataV1 = z
  .object({
    format: z.literal("openplan-annotation"),
    version: z.literal(1),
    markup: markupSchema,
    scale: scaleSchema.omit({ metersPerPointY: true }).strict().optional(),
    fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .refine(
    (v) => v.markup.calibration === undefined,
    "Version 1 annotations cannot contain calibration snapshots.",
  );
const metadataV2 = z.object({
  format: z.literal("openplan-annotation"),
  version: z.literal(2),
  markup: markupSchema.refine(
    (m) => m.calibration !== undefined,
    "Annotation calibration snapshot is required.",
  ),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
});
const metadataSchema = z.union([metadataV1, metadataV2]);
// Bind private editable data to the actual PDF fields and appearance. Reference numbers
// are dereferenced, so ordinary object renumbering does not invalidate a document.
export async function annotationFingerprint(
  dict: PDFDict,
  context: PDFContext,
) {
  const stack = new Set<PDFObject>();
  const visit = async (
    value: PDFObject | undefined,
    root = false,
  ): Promise<unknown> => {
    if (!value) return null;
    if (value instanceof PDFRef) return visit(context.lookup(value));
    if (stack.has(value))
      throw new Error("Linked annotation structure needs a native editor.");
    stack.add(value);
    try {
      if (value instanceof PDFStream) {
        const data: Record<string, unknown> = {};
        for (const [key, item] of [...value.dict.entries()].sort(([a], [b]) =>
          a.asString().localeCompare(b.asString()),
        ))
          if (key.asString() !== "/Length")
            data[key.asString()] = await visit(item);
        return {
          stream: await sourceFingerprint(value.getContents()),
          dictionary: data,
        };
      }
      if (value instanceof PDFDict) {
        const data: Record<string, unknown> = {};
        for (const [key, item] of [...value.entries()].sort(([a], [b]) =>
          a.asString().localeCompare(b.asString()),
        )) {
          if (root && ["/OpenPlan", "/P"].includes(key.asString())) continue;
          data[key.asString()] = await visit(item);
        }
        return data;
      }
      if (value instanceof PDFArray) {
        const items = [];
        for (let i = 0; i < value.size(); i++)
          items.push(await visit(value.get(i)));
        return items;
      }
      if (value instanceof PDFNumber) return { number: value.asNumber() };
      if (value instanceof PDFString || value instanceof PDFHexString)
        return { text: value.decodeText() };
      return { value: value.toString() };
    } finally {
      stack.delete(value);
    }
  };
  return sourceFingerprint(
    new TextEncoder().encode(JSON.stringify(await visit(dict, true))),
  );
}
export async function setAnnotationMetadata(
  dict: PDFDict,
  context: PDFContext,
  markup: Markup,
  scale?: Scale,
) {
  const fingerprint = await annotationFingerprint(dict, context);
  dict.set(
    metadataKey,
    PDFHexString.fromText(
      JSON.stringify({
        format: "openplan-annotation",
        version: 2,
        markup: {
          ...markup,
          calibration: markup.calibration ?? {
            kind: "imported",
            scale: markupScale(markup, scale) ?? null,
          },
        },
        fingerprint,
      }),
    ),
  );
}
export type AnnotationCoverage = {
  editable: number;
  preserved: number;
  reasons: string[];
  incomplete?: boolean;
};
export async function inspectAnnotations(
  source: Uint8Array,
  name: string,
): Promise<{ project: Project; coverage: AnnotationCoverage }> {
  const project = emptyProject(name),
    coverage: AnnotationCoverage = { editable: 0, preserved: 0, reasons: [] };
  let pdf: PDFDocument;
  try {
    pdf = await PDFDocument.load(source);
  } catch {
    coverage.reasons.push(
      "Annotation import is unavailable for this PDF; the original document is retained.",
    );
    return { project, coverage };
  }
  const inventory = annotationInventory(pdf),
    entries = inventory.entries;
  coverage.reasons.push(...inventory.issues);
  if (inventory.issues.length) coverage.incomplete = true;
  const linked = new Set<string>();
  for (const entry of entries)
    if (entry.dict)
      for (const key of ["IRT", "Parent", "Popup"]) {
        const target = entry.dict.get(PDFName.of(key));
        if (target instanceof PDFRef) linked.add(target.toString());
      }
  const candidates: {
    page: number;
    ref: PDFRef;
    dict: PDFDict;
    markup: Markup;
    scale?: Scale;
    fingerprint: string;
  }[] = [];
  for (const entry of entries) {
    if (!entry.dict) {
      coverage.preserved++;
      continue;
    }
    try {
      const raw = entry.dict.get(metadataKey);
      if (!(raw instanceof PDFString || raw instanceof PDFHexString)) {
        coverage.preserved++;
        continue;
      }
      if (!(entry.ref instanceof PDFRef) || linked.has(entry.ref.toString()))
        throw new Error(
          "Linked or direct annotations remain in the original PDF.",
        );
      const parsed = metadataSchema.safeParse(JSON.parse(raw.decodeText()));
      if (!parsed.success)
        throw new Error("Unrecognized OpenPlan annotation data was preserved.");
      const fingerprint = await annotationFingerprint(entry.dict, pdf.context);
      if (fingerprint !== parsed.data.fingerprint)
        throw new Error(
          "An externally modified annotation was preserved in the PDF; its private editable data was not reused.",
        );
      const markup: Markup =
        parsed.data.version === 1
          ? {
              ...parsed.data.markup,
              calibration: {
                kind: "imported",
                scale: parsed.data.scale ?? null,
              },
            }
          : parsed.data.markup;
      candidates.push({
        ...entry,
        dict: entry.dict,
        ref: entry.ref,
        markup,
        scale: markupScale(markup),
        fingerprint,
      });
    } catch (error) {
      coverage.preserved++;
      coverage.reasons.push(
        error instanceof Error
          ? error.message
          : "An annotation could not be imported and was preserved.",
      );
    }
  }
  const scales = new Map<number, Set<string>>();
  for (const c of candidates) {
    const values = scales.get(c.page) ?? new Set();
    values.add(JSON.stringify(c.scale ?? null));
    scales.set(c.page, values);
  }
  const ids = new Set<string>();
  for (const c of candidates) {
    const id = ids.has(c.markup.id) ? crypto.randomUUID() : c.markup.id;
    ids.add(id);
    project.markups.push({ ...c.markup, id, page: c.page });
    project.annotationSources.push({
      page: c.page,
      ref: c.ref.toString(),
      digest: c.fingerprint,
    });
    if (c.scale && scales.get(c.page)!.size === 1)
      project.scales[c.page] = c.scale;
    coverage.editable++;
  }
  if ([...scales.values()].some((values) => values.size > 1))
    coverage.reasons.push(
      "Different annotation calibrations were retained per markup; a shared page scale was not inferred.",
    );
  coverage.reasons = [...new Set(coverage.reasons)];
  return { project, coverage };
}
async function verifyAnnotationSources(
  pdf: PDFDocument,
  sources: AnnotationSource[],
  source?: Uint8Array,
) {
  // Validate every identity before mutating this in-memory projection.
  const verified: { annotations: PDFArray; index: number }[] = [];
  const documentDigest = sources.some((s) => s.scope === "document")
    ? source
      ? await sourceFingerprint(source)
      : null
    : null;
  for (const source of sources) {
    const page = pdf.getPages()[source.page];
    const annotations = page?.node.Annots();
    if (!annotations)
      throw new Error(
        "An imported annotation is missing from the project source PDF.",
      );
    let index = -1;
    for (let i = 0; i < annotations.size(); i++)
      if (annotations.get(i).toString() === source.ref) {
        index = i;
        break;
      }
    const dict =
      index < 0 ? undefined : pdf.context.lookup(annotations.get(index));
    if (
      !(dict instanceof PDFDict) ||
      (source.scope === "document"
        ? documentDigest
        : await annotationFingerprint(dict, pdf.context)) !== source.digest
    )
      throw new Error(
        "The project source annotation identity or content has changed. Open the source PDF separately to review it.",
      );
    verified.push({ annotations, index });
  }
  return verified;
}
export async function validateImportedAnnotations(
  pdf: PDFDocument,
  sources: AnnotationSource[],
  source: Uint8Array,
) {
  await verifyAnnotationSources(pdf, sources, source);
}
export async function removeImportedAnnotations(
  pdf: PDFDocument,
  sources: AnnotationSource[],
  source?: Uint8Array,
) {
  const verified = await verifyAnnotationSources(pdf, sources, source);
  for (const { annotations, index } of verified.sort(
    (a, b) => b.index - a.index,
  ))
    annotations.remove(index);
}
