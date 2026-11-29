import {
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFString,
  type PDFDocument,
  type PDFObject,
} from "pdf-lib";
import { z } from "zod";
import {
  cropBoxSchema,
  scaleSchema,
  type Project,
  type CropBox,
  type Scale,
  type ScaleRegion,
  type ViewportSource,
} from "./model";
import { sourceFingerprint } from "./digest";
import { fingerprintPDFObject } from "./pdf-fingerprint";
import { readMeasure, measureDictionary } from "./pdf-measure";
const key = PDFName.of("OpenPlanScaleRegions");
const metadataSchema = z
  .object({
    format: z.literal("openplan-viewports"),
    version: z.literal(1),
    fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
    policy: z.enum(["strict", "pdf"]),
    regions: z.array(
      z.object({
        index: z.number().int().nonnegative(),
        id: z.string().min(1),
        name: z.string().min(1),
        scale: scaleSchema,
      }),
    ),
    pageDefaultIndex: z.number().int().nonnegative().optional(),
    pageScale: scaleSchema.optional(),
  })
  .refine(
    (v) =>
      new Set(v.regions.map((r) => r.index)).size === v.regions.length &&
      new Set(v.regions.map((r) => r.id)).size === v.regions.length &&
      (v.pageDefaultIndex === undefined) === (v.pageScale === undefined) &&
      !v.regions.some((r) => r.index === v.pageDefaultIndex),
    "Inconsistent viewport metadata.",
  );
function sameBounds(a: CropBox | undefined, b: CropBox | undefined) {
  return a && b
    ? a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
    : a === b;
}
function sameScale(a: Scale, b: Scale) {
  return (
    a.metersPerPoint === b.metersPerPoint &&
    (a.metersPerPointY ?? a.metersPerPoint) ===
      (b.metersPerPointY ?? b.metersPerPoint) &&
    a.unit === b.unit &&
    a.label === b.label
  );
}
function title(value: PDFObject | undefined) {
  return value instanceof PDFString || value instanceof PDFHexString
    ? value.decodeText()
    : undefined;
}
function bounds(value: PDFObject | undefined) {
  if (!(value instanceof PDFArray) || value.size() !== 4)
    throw new Error("Viewport rectangle is missing or malformed.");
  const values = Array.from({ length: 4 }, (_, i) => {
    const n = value.lookup(i);
    if (!(n instanceof PDFNumber))
      throw new Error("Viewport rectangle is not numeric.");
    return n.asNumber();
  });
  return cropBoxSchema.parse({
    x: Math.min(values[0], values[2]),
    y: Math.min(values[1], values[3]),
    width: Math.abs(values[2] - values[0]),
    height: Math.abs(values[3] - values[1]),
  });
}
async function readPage(pdf: PDFDocument, page: number) {
  const node = pdf.getPage(page).node;
  const raw = node.lookup(PDFName.of("VP")) ?? node.get(PDFName.of("VP"));
  const notes: string[] = [];
  let meta: z.infer<typeof metadataSchema> | undefined;
  const privateValue = node.lookup(key);
  if (privateValue)
    try {
      const parsed = metadataSchema.parse(
        JSON.parse(title(privateValue) ?? ""),
      );
      if (parsed.fingerprint !== (await fingerprintPDFObject(raw, pdf.context)))
        throw new Error("changed");
      if (
        !(raw instanceof PDFArray) ||
        parsed.regions.some((r) => r.index >= raw.size()) ||
        (parsed.pageDefaultIndex ?? -1) >= raw.size()
      )
        throw new Error("missing");
      meta = parsed;
    } catch {
      notes.push(
        "Changed or unsupported OpenPlan viewport metadata was ignored; native viewport rules are used.",
      );
    }
  const entries: ViewportSource["entries"] = [],
    regions: ScaleRegion[] = [];
  if (raw === undefined)
    return { entries, regions, notes, raw, meta, array: true };
  if (!(raw instanceof PDFArray)) {
    entries.push({
      index: 0,
      name: "Native viewport collection",
      reason: "The PDF viewport collection is not an array.",
    });
    return { entries, regions, notes, raw, meta, array: false };
  }
  for (let index = 0; index < raw.size(); index++) {
    const entry: ViewportSource["entries"][number] = {
      index,
      name: `Viewport ${index + 1}`,
    };
    entries.push(entry);
    try {
      const dict = raw.lookup(index);
      if (!(dict instanceof PDFDict))
        throw new Error("Viewport dictionary is unavailable.");
      entry.name =
        meta?.regions.find((r) => r.index === index)?.name ??
        (title(dict.lookup(PDFName.of("Name"))) || entry.name);
      entry.bounds = bounds(dict.lookup(PDFName.of("BBox")));
      const measure = dict.lookup(PDFName.of("Measure"));
      if (!(measure instanceof PDFDict))
        throw new Error("Viewport has no usable measurement dictionary.");
      const parsed = readMeasure(measure);
      if (parsed.displayNormalized)
        notes.push(
          `Viewport measurements display in decimal ${parsed.scale.unit} units; original PDF unit formatting is retained unless the scale is edited.`,
        );
      if (meta?.pageDefaultIndex === index) {
        entry.pageDefault = true;
        continue;
      }
      const saved = meta?.regions.find((r) => r.index === index);
      const region: ScaleRegion = {
        id: saved?.id ?? crypto.randomUUID(),
        page,
        name: entry.name,
        bounds: { ...entry.bounds },
        scale: saved?.scale ?? parsed.scale,
      };
      entry.regionId = region.id;
      regions.push(region);
    } catch (e) {
      entry.reason =
        e instanceof Error ? e.message : "Viewport is unavailable.";
    }
  }
  return { entries, regions, notes, raw, meta, array: true };
}
export async function importViewports(
  pdf: PDFDocument,
  source: Uint8Array,
  project: Project,
) {
  let digest: string | undefined;
  const notes: string[] = [];
  const ids = new Set(project.scaleRegions.map((r) => r.id));
  for (let page = 0; page < pdf.getPageCount(); page++) {
    const parsed = await readPage(pdf, page);
    if (parsed.raw === undefined) continue;
    for (const region of parsed.regions) {
      if (ids.has(region.id)) {
        const previous = region.id;
        region.id = crypto.randomUUID();
        parsed.entries.find((e) => e.regionId === previous)!.regionId =
          region.id;
        project.markups = project.markups.map((m) =>
          m.page !== page
            ? m
            : m.calibration?.kind === "region" && m.calibration.id === previous
              ? { ...m, calibration: { ...m.calibration, id: region.id } }
              : m.calibration?.kind === "unresolved"
                ? {
                    ...m,
                    calibration: {
                      ...m.calibration,
                      regionIds: m.calibration.regionIds.map((id) =>
                        id === previous ? region.id : id,
                      ),
                    },
                  }
                : m,
        );
      }
      ids.add(region.id);
      project.scaleRegions.push(region);
    }
    project.viewportSources[page] = {
      digest: (digest ??= await sourceFingerprint(source)),
      array: parsed.array,
      entries: parsed.entries,
    };
    project.regionSelection[page] = parsed.meta?.policy ?? "pdf";
    if (parsed.meta?.pageScale && parsed.entries.some((e) => e.pageDefault))
      project.scales[page] = parsed.meta.pageScale;
    notes.push(
      ...parsed.notes.map((n) => `Page ${page + 1}: ${n}`),
      ...parsed.entries
        .filter((e) => e.reason)
        .map((e) => `Page ${page + 1}, ${e.name}: ${e.reason}`),
    );
  }
  return [...new Set(notes)];
}
export async function validateViewportSources(
  pdf: PDFDocument,
  source: Uint8Array,
  project: Project,
) {
  if (!Object.keys(project.viewportSources).length) return;
  const digest = await sourceFingerprint(source);
  for (const [page, binding] of Object.entries(project.viewportSources)) {
    const parsed =
      Number(page) < pdf.getPageCount()
        ? await readPage(pdf, Number(page))
        : undefined;
    if (
      binding.digest !== digest ||
      !parsed ||
      parsed.raw === undefined ||
      binding.array !== parsed.array ||
      binding.entries.length !== parsed.entries.length ||
      binding.entries.some(
        (e, i) =>
          Boolean(e.regionId) !== Boolean(parsed.entries[i].regionId) ||
          Boolean(e.pageDefault) !== Boolean(parsed.entries[i].pageDefault) ||
          !sameBounds(e.bounds, parsed.entries[i].bounds),
      )
    )
      throw new Error(
        "The source PDF viewport identity or content has changed. Open the PDF separately to review its scales.",
      );
  }
}
export async function exportViewports(
  pdf: PDFDocument,
  source: Uint8Array,
  project: Project,
  selection: number[],
) {
  await validateViewportSources(pdf, source, project);
  const warnings: string[] = [];
  for (const page of selection) {
    const sheet = pdf.getPage(page),
      binding = project.viewportSources[page];
    const parsed = await readPage(pdf, page);
    const regions = project.scaleRegions.filter((r) => r.page === page),
      pageScale = project.scales[page];
    if (parsed.raw !== undefined && !parsed.array)
      throw new Error(
        `Page ${page + 1} has a malformed viewport collection. Its original PDF is retained; repair the viewport collection before exporting this sheet.`,
      );
    if (!regions.length && !binding && !pageScale) continue;
    const values: PDFObject[] = [];
    const exported: {
      index: number;
      id: string;
      name: string;
      scale: ScaleRegion["scale"];
    }[] = [];
    let pageDefaultIndex: number | undefined;
    if (pageScale) {
      const b = sheet.getMediaBox();
      pageDefaultIndex = 0;
      values.push(
        pdf.context.register(
          pdf.context.obj({
            Type: "Viewport",
            Name: PDFHexString.fromText("Page default"),
            BBox: [b.x, b.y, b.x + b.width, b.y + b.height],
            Measure: measureDictionary(pdf.context, pageScale),
          }),
        ),
      );
    }
    const imported = new Set<string>();
    const append = (
      region: ScaleRegion,
      original?: PDFObject,
      baseline?: ScaleRegion,
    ) => {
      exported.push({
        index: values.length,
        id: region.id,
        name: region.name,
        scale: region.scale,
      });
      if (
        original &&
        baseline &&
        baseline.name === region.name &&
        sameBounds(baseline.bounds, region.bounds) &&
        sameScale(baseline.scale, region.scale)
      ) {
        values.push(original);
        return;
      }
      const old = original ? pdf.context.lookup(original) : undefined;
      const dict =
        old instanceof PDFDict
          ? old.clone(pdf.context)
          : pdf.context.obj({ Type: "Viewport" });
      const b = region.bounds;
      dict.set(
        PDFName.of("BBox"),
        pdf.context.obj([b.x, b.y, b.x + b.width, b.y + b.height]),
      );
      dict.set(PDFName.of("Name"), PDFHexString.fromText(region.name));
      if (!baseline || !sameScale(baseline.scale, region.scale))
        dict.set(
          PDFName.of("Measure"),
          measureDictionary(pdf.context, region.scale),
        );
      values.push(pdf.context.register(dict));
    };
    if (parsed.raw instanceof PDFArray)
      for (let index = 0; index < parsed.raw.size(); index++) {
        const original = parsed.raw.get(index),
          entry = binding?.entries[index];
        if (entry?.pageDefault) continue;
        if (entry?.regionId) {
          imported.add(entry.regionId);
          const region = regions.find((r) => r.id === entry.regionId);
          if (region)
            append(
              region,
              original,
              parsed.regions.find(
                (r) => r.id === parsed.entries[index].regionId,
              ),
            );
        } else values.push(original);
      }
    for (const region of regions) if (!imported.has(region.id)) append(region);
    const array = pdf.context.obj(values);
    sheet.node.set(PDFName.of("VP"), array);
    const policy = project.regionSelection[page] ?? "strict";
    sheet.node.set(
      key,
      PDFHexString.fromText(
        JSON.stringify({
          format: "openplan-viewports",
          version: 1,
          fingerprint: await fingerprintPDFObject(array, pdf.context),
          policy,
          regions: exported,
          ...(pageDefaultIndex !== undefined
            ? { pageDefaultIndex, pageScale }
            : {}),
        }),
      ),
    );
    if (policy === "strict" && regions.length)
      warnings.push(
        "PDF viewers use viewport order and the first measurement point. Reopening in OpenPlan retains your boundary-checking rule.",
      );
  }
  return [...new Set(warnings)];
}
