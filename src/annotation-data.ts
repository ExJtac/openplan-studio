import { hasImageCrop } from "./image-markup/geometry";
import { hasBoxRotation } from "./box-rotation/geometry";
import { hasTextAngle } from "./text-rotation/geometry";
import {
  hasImageMarkup,
  collectImageAssets,
  type ImageAsset,
} from "./image-markup/assets";
import { readPDFImageAsset } from "./image-markup/pdf-assets";
import { prepareImage } from "./image-markup/rendition";
import { isTextMarkupKind } from "./text-markup";
import { isBoxedTextKind } from "./callout/markup";
import { groupIssues, normalizeGroups, remapGroups } from "./markup-groups";
import { importViewports } from "./pdf-viewports";
import { sourceFingerprint } from "./digest";
import { fingerprintPDFObject } from "./pdf-fingerprint";
import {
  PDFDocument,
  PDFDict,
  PDFArray,
  PDFRef,
  PDFName,
  PDFString,
  PDFHexString,
  type PDFContext,
} from "pdf-lib";
import { z } from "zod";
import { annotationInventory } from "./annotation-inventory";
import {
  emptyProject,
  markupSchema,
  hasCutoutField,
  hasAdvancedCutoutGeometry,
  hasEllipseCutoutGeometry,
  hasSegmentArcField,
  hasCalloutGeometry,
  hasTextBoxGeometry,
  isDedicatedArc,
  usesWallArea,
  hasRiseDropField,
  isRadialMeasurementKind,
  scaleSchema,
  type AnnotationSource,
  type Project,
  type Markup,
  type Scale,
  markupScale,
} from "./model";
const metadataKey = PDFName.of("OpenPlan");
const metadataV17Markup = markupSchema.refine(
  (m) => !hasTextAngle(m),
  "Turned text notes require metadata version 18.",
);
const metadataV16Markup = metadataV17Markup.refine(
  (m) => !hasBoxRotation(m),
  "Rotated boxes require metadata version 17.",
);
const metadataV15Markup = metadataV16Markup.refine(
  (m) => !hasImageCrop(m),
  "Image crops require metadata version 16.",
);
const metadataV14Markup = metadataV15Markup.refine(
  (m) => !hasImageMarkup(m),
  "Images require metadata version 15.",
);
const metadataV13Markup = metadataV14Markup.refine(
  (m) => !hasTextBoxGeometry(m),
  "Text boxes require metadata version 14.",
);
const metadataV12Markup = metadataV13Markup.refine(
  (m) => !hasCalloutGeometry(m),
  "Callout markups require metadata version 13.",
);
const metadataV11Markup = metadataV12Markup.refine(
  (m) => !isDedicatedArc(m),
  "Arc markups require metadata version 12.",
);
const metadataV10Markup = metadataV11Markup.refine(
  (m) => !hasSegmentArcField(m),
  "Curved Polylength requires metadata version 11.",
);
const metadataV9Markup = metadataV10Markup.refine(
  (m) => !hasEllipseCutoutGeometry(m),
  "Ellipse cutouts require metadata version 10.",
);
const metadataV8Markup = metadataV9Markup.refine(
  (m) => !hasAdvancedCutoutGeometry(m),
  "Overlapping, touching or edge-crossing cutouts require metadata version 9.",
);
const metadataV7Markup = metadataV8Markup.refine(
  (m) => !usesWallArea(m),
  "Wall area measurements require metadata version 8.",
);
const metadataV6Markup = metadataV7Markup.refine(
  (m) => !hasCutoutField(m),
  "Measurement cutouts require metadata version 7.",
);
const metadataV5Markup = metadataV6Markup.refine(
  (m) => !hasRiseDropField(m),
  "Polylength rise/drop requires metadata version 6.",
);
const metadataV4Markup = metadataV5Markup.refine(
  (m) => !isRadialMeasurementKind(m.kind),
  "Radius and diameter measurements require metadata version 5.",
);
const legacyMarkupSchema = metadataV4Markup.refine(
  (m) => !isTextMarkupKind(m.kind),
  "Text annotations require metadata version 4.",
);
const metadataV1 = z
  .object({
    format: z.literal("openplan-annotation"),
    version: z.literal(1),
    markup: legacyMarkupSchema,
    scale: scaleSchema.omit({ metersPerPointY: true }).strict().optional(),
    fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .refine(
    (v) =>
      v.markup.calibration === undefined && v.markup.groupPath === undefined,
    "Version 1 annotations cannot contain calibration snapshots or groups.",
  );
const metadataV18 = z.object({
  format: z.literal("openplan-annotation"),
  version: z.literal(18),
  markup: markupSchema.refine(
    (m) => m.calibration !== undefined,
    "Annotation calibration snapshot is required.",
  ),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
});
const metadataV17 = metadataV18.extend({
  version: z.literal(17),
  markup: metadataV17Markup.refine(
    (m) => m.calibration !== undefined,
    "Annotation calibration snapshot is required.",
  ),
});
const metadataV16 = metadataV17.extend({
  version: z.literal(16),
  markup: metadataV16Markup.refine(
    (m) => m.calibration !== undefined,
    "Annotation calibration snapshot is required.",
  ),
});
const metadataV15 = metadataV16.extend({
  version: z.literal(15),
  markup: metadataV15Markup.refine(
    (m) => m.calibration !== undefined,
    "Annotation calibration snapshot is required.",
  ),
});
const metadataV14 = metadataV15.extend({
  version: z.literal(14),
  markup: metadataV14Markup.refine(
    (m) => m.calibration !== undefined,
    "Annotation calibration snapshot is required.",
  ),
});
const metadataV13 = metadataV14.extend({
  version: z.literal(13),
  markup: metadataV13Markup.refine(
    (m) => m.calibration !== undefined,
    "Annotation calibration snapshot is required.",
  ),
});
const metadataV12 = metadataV13.extend({
  version: z.literal(12),
  markup: metadataV12Markup.refine(
    (m) => m.calibration !== undefined,
    "Annotation calibration snapshot is required.",
  ),
});
const metadataV11 = metadataV13.extend({
  version: z.literal(11),
  markup: metadataV11Markup.refine(
    (m) => m.calibration !== undefined,
    "Annotation calibration snapshot is required.",
  ),
});
const metadataV10 = metadataV12.extend({
  version: z.literal(10),
  markup: metadataV10Markup.refine(
    (m) => m.calibration !== undefined,
    "Annotation calibration snapshot is required.",
  ),
});
const metadataV9 = metadataV12.extend({
  version: z.literal(9),
  markup: metadataV9Markup.refine(
    (m) => m.calibration !== undefined,
    "Annotation calibration snapshot is required.",
  ),
});
const metadataV8 = metadataV12.extend({
  version: z.literal(8),
  markup: metadataV8Markup.refine(
    (m) => m.calibration !== undefined,
    "Annotation calibration snapshot is required.",
  ),
});
const metadataV7 = metadataV12.extend({
  version: z.literal(7),
  markup: metadataV7Markup.refine(
    (m) => m.calibration !== undefined,
    "Annotation calibration snapshot is required.",
  ),
});
const metadataV6 = metadataV12.extend({
  version: z.literal(6),
  markup: metadataV6Markup.refine(
    (m) => m.calibration !== undefined,
    "Annotation calibration snapshot is required.",
  ),
});
const metadataV5 = metadataV12.extend({
  version: z.literal(5),
  markup: metadataV5Markup.refine(
    (m) => m.calibration !== undefined,
    "Annotation calibration snapshot is required.",
  ),
});
const metadataV4 = metadataV12.extend({
  version: z.literal(4),
  markup: metadataV4Markup.refine(
    (m) => m.calibration !== undefined,
    "Annotation calibration snapshot is required.",
  ),
});
const metadataV3 = metadataV4.extend({
  version: z.literal(3),
  markup: legacyMarkupSchema.refine(
    (m) => m.calibration !== undefined,
    "Annotation calibration snapshot is required.",
  ),
});
const metadataV2 = metadataV3
  .extend({ version: z.literal(2) })
  .refine(
    (v) => v.markup.groupPath === undefined,
    "Version 2 annotations cannot contain groups.",
  );
const metadataSchema = z.union([
  metadataV1,
  metadataV2,
  metadataV3,
  metadataV4,
  metadataV5,
  metadataV6,
  metadataV7,
  metadataV8,
  metadataV9,
  metadataV10,
  metadataV11,
  metadataV12,
  metadataV13,
  metadataV14,
  metadataV15,
  metadataV16,
  metadataV17,
  metadataV18,
]);
const contributesScaleEvidence = (kind: Markup["kind"]) =>
  kind !== "image" && kind !== "arc" && !isBoxedTextKind(kind);
// Bind private editable data to the actual PDF fields and appearance. Reference numbers
// are dereferenced, so ordinary object renumbering does not invalidate a document.
export async function annotationFingerprint(
  dict: PDFDict,
  context: PDFContext,
) {
  return fingerprintPDFObject(dict, context, ["/OpenPlan", "/P"]);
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
        version: 18,
        markup: {
          ...markup,
          calibration: !contributesScaleEvidence(markup.kind)
            ? { kind: "imported", scale: null }
            : (markup.calibration ?? {
                kind: "imported",
                scale: markupScale(markup, scale) ?? null,
              }),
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
  const { project, coverage } = await inspectOriginal(source, name);
  return { project, coverage };
}

// The opening path can reuse this parse to prepare the display copy. Never
// attach the mutable PDFDocument to the project or keep it in application state.
export async function inspectOriginal(source: Uint8Array, name: string) {
  const project = emptyProject(name),
    coverage: AnnotationCoverage = { editable: 0, preserved: 0, reasons: [] };
  let pdf: PDFDocument;
  try {
    pdf = await PDFDocument.load(source);
  } catch {
    coverage.reasons.push(
      "Annotation import is unavailable for this PDF; the original document is retained.",
    );
    return { project, coverage, pdf: null };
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
    pageScaleEvidence?: Scale | null;
    fingerprint: string;
  }[] = [];
  const imageAssets: Record<string, ImageAsset> = {};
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
      const imageId = markup.kind === "image" ? markup.imageAssetId : undefined;
      let imageAsset: ImageAsset | undefined;
      if (imageId) {
        if (
          entry.dict.get(PDFName.of("Subtype")) !== PDFName.of("Stamp") ||
          entry.dict.get(PDFName.of("Name")) !== PDFName.of("OpenPlanImage")
        )
          throw new Error(
            "The Image annotation does not match its PDF Stamp. The PDF appearance was preserved.",
          );
        imageAsset = await readPDFImageAsset(entry.dict, pdf.context, imageId);
      }
      const fingerprint = await annotationFingerprint(entry.dict, pdf.context);
      if (fingerprint !== parsed.data.fingerprint)
        throw new Error(
          "An externally modified annotation was preserved in the PDF; its private editable data was not reused.",
        );
      if (imageId && imageAsset && !imageAssets[imageId]) {
        const next = collectImageAssets(
          [...Object.keys(imageAssets), imageId].map((imageAssetId) => ({
            imageAssetId,
          })),
          imageAssets,
          { [imageId]: imageAsset },
        );
        await prepareImage(imageId, imageAsset);
        Object.assign(imageAssets, next);
      }
      candidates.push({
        ...entry,
        dict: entry.dict,
        ref: entry.ref,
        markup,
        pageScaleEvidence: contributesScaleEvidence(markup.kind)
          ? (markupScale(markup) ?? null)
          : undefined,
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
  if (Object.keys(imageAssets).length)
    project.imageAssets = Object.freeze(imageAssets);
  const scales = new Map<number, Set<string>>();
  for (const c of candidates) {
    if (c.pageScaleEvidence === undefined) continue;
    const values = scales.get(c.page) ?? new Set();
    values.add(JSON.stringify(c.pageScaleEvidence));
    scales.set(c.page, values);
  }
  const ids = new Set<string>();
  const pageMarkupIds = new Set<string>(),
    ambiguousGroupPages = new Set<number>();
  for (const c of candidates) {
    const key = JSON.stringify([c.page, c.markup.id]);
    if (pageMarkupIds.has(key)) ambiguousGroupPages.add(c.page);
    pageMarkupIds.add(key);
    const id = ids.has(c.markup.id) ? crypto.randomUUID() : c.markup.id;
    ids.add(id);
    project.markups.push({ ...c.markup, id, page: c.page });
    project.annotationSources.push({
      page: c.page,
      ref: c.ref.toString(),
      digest: c.fingerprint,
    });
    if (c.pageScaleEvidence && scales.get(c.page)?.size === 1)
      project.scales[c.page] = c.pageScaleEvidence;
    coverage.editable++;
  }
  const groupIds = new Set<string>();
  for (const page of new Set(project.markups.map((m) => m.page))) {
    let marks = project.markups.filter((m) => m.page === page);
    if (groupIssues(marks).length || ambiguousGroupPages.has(page)) {
      coverage.reasons.push(
        "Inconsistent or ambiguous group relationships were omitted; the individual markups remain editable.",
      );
      marks = marks.map(({ groupPath: _path, ...m }) => m);
    } else {
      marks = normalizeGroups(marks);
      if (marks.some((m) => m.groupPath?.some((g) => groupIds.has(g.id))))
        marks = remapGroups(marks);
    }
    for (const m of marks)
      for (const g of m.groupPath ?? []) groupIds.add(g.id);
    const byId = new Map(marks.map((m) => [m.id, m]));
    project.markups = project.markups.map((m) => byId.get(m.id) ?? m);
  }
  if ([...scales.values()].some((values) => values.size > 1))
    coverage.reasons.push(
      "Different annotation calibrations were retained per markup; a shared page scale was not inferred.",
    );
  coverage.reasons.push(...(await importViewports(pdf, source, project)));
  coverage.reasons = [...new Set(coverage.reasons)];
  return { project, coverage, pdf };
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
