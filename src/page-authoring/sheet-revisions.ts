import { PDFDocument } from "pdf-lib";
import { z } from "zod";
import {
  combinePDFs,
  type IncomingPDF,
  type CombinedDocument,
} from "../pdf-combine";
import { annotationInventory } from "../annotation-inventory";
import { remapGroups } from "../markup-groups";
import {
  freezeCalibration,
  orderedPages,
  projectSchema,
  transformMarkupCoordinates,
  transformScale,
  type Project,
} from "../model";
import { validateSourceFiles, type DocumentSnapshot } from "../project";
import { revisionFrame, revisionTransform } from "./revision-geometry";

export type RevisionPreparation = {
  base: DocumentSnapshot;
  combined: CombinedDocument;
  current: number[];
  incoming: number[];
};
export const revisionOptionsSchema = z.object({
  pairs: z
    .array(
      z.object({
        previous: z.number().int().nonnegative(),
        revised: z.number().int().nonnegative(),
      }),
    )
    .min(1),
  copyMarkups: z.boolean(),
  scales: z.enum(["revised", "previous"]),
  alignment: z.enum(["paper", "coordinates"]),
});
export type RevisionOptions = z.infer<typeof revisionOptionsSchema>;
export async function prepareSheetRevisions(
  base: DocumentSnapshot,
  files: IncomingPDF[],
  selected: number[],
): Promise<RevisionPreparation> {
  const count = (await PDFDocument.load(base.pdf)).getPageCount();
  const order = orderedPages(base.project, count);
  if (
    !selected.length ||
    new Set(selected).size !== selected.length ||
    selected.some((page) => !order.includes(page))
  )
    throw new Error(
      "Select included sheets to replace, with each sheet selected once.",
    );
  const current = order.filter((page) => selected.includes(page));
  const combined = await combinePDFs(base, files, current.at(-1)!);
  return {
    base,
    combined,
    current,
    incoming: Array.from({ length: combined.addedPages }, (_, i) => count + i),
  };
}
// Only unique labels can suggest a pairing. Ambiguous labels stay unmatched so
// the review cannot silently assign a revision to the wrong drawing.
export function matchRevisionPages(
  current: number[],
  incoming: number[],
  labels: (string | null)[],
  mode: "order" | "labels",
) {
  if (mode === "order")
    return current.flatMap((previous, i) =>
      incoming[i] === undefined ? [] : [{ previous, revised: incoming[i] }],
    );
  const key = (page: number) => labels[page]?.trim() ?? "";
  const currents = new Map<string, number>(),
    candidates = new Map<string, number[]>();
  for (const page of current)
    currents.set(key(page), (currents.get(key(page)) ?? 0) + 1);
  for (const page of incoming)
    candidates.set(key(page), [...(candidates.get(key(page)) ?? []), page]);
  return current.flatMap((previous) => {
    const label = key(previous),
      matches = candidates.get(label);
    return label && currents.get(label) === 1 && matches?.length === 1
      ? [{ previous, revised: matches[0] }]
      : [];
  });
}
export async function applySheetRevisions(
  prepared: RevisionPreparation,
  raw: RevisionOptions,
) {
  const options = revisionOptionsSchema.parse(raw);
  const previous = new Set(options.pairs.map((pair) => pair.previous)),
    revised = new Set(options.pairs.map((pair) => pair.revised));
  if (
    previous.size !== options.pairs.length ||
    revised.size !== options.pairs.length ||
    options.pairs.some(
      (pair) =>
        !prepared.current.includes(pair.previous) ||
        !prepared.incoming.includes(pair.revised),
    )
  )
    throw new Error(
      "Pair each current and revised sheet at most once, using the reviewed documents.",
    );
  const { snapshot } = prepared.combined;
  const pdf = await PDFDocument.load(snapshot.pdf);
  const project: Project = structuredClone(snapshot.project),
    warnings = new Set(prepared.combined.warnings);
  const inventory = annotationInventory(pdf);
  const outside: number[] = [];
  for (const pair of options.pairs) {
    const from = revisionFrame(
        pdf.getPage(pair.previous),
        prepared.base.project,
        pair.previous,
      ),
      to = revisionFrame(pdf.getPage(pair.revised), project, pair.revised);
    const matrix = revisionTransform(from, to, options.alignment);
    if (
      Math.abs(from.width - to.width) > 0.01 ||
      Math.abs(from.height - to.height) > 0.01
    )
      warnings.add(
        "Some revised sheets have different physical paper dimensions. Markups are not stretched to fit; review their placement before applying.",
      );
    if (options.copyMarkups) {
      const copies = remapGroups(
        structuredClone(
          prepared.base.project.markups.filter((m) => m.page === pair.previous),
        ),
      ).map((mark) => ({
        ...transformMarkupCoordinates(
          freezeCalibration(mark, prepared.base.project),
          matrix,
        ),
        id: crypto.randomUUID(),
        page: pair.revised,
      }));
      project.markups.push(...copies);
      const frame = to.transform;
      if (
        copies.some((mark) =>
          mark.points.some(({ x, y }) => {
            const px = frame[0] * x + frame[2] * y + frame[4],
              py = frame[1] * x + frame[3] * y + frame[5];
            return (
              px < -1e-7 ||
              py < -1e-7 ||
              px > to.width + 1e-7 ||
              py > to.height + 1e-7
            );
          }),
        )
      )
        outside.push(pair.revised);
      const bound = new Set(
        project.annotationSources
          .filter((s) => s.page === pair.previous)
          .map((s) => s.ref),
      );
      if (
        inventory.entries.some(
          (entry) =>
            entry.page === pair.previous &&
            !bound.has(entry.ref?.toString() ?? ""),
        )
      )
        warnings.add(
          "Previous sheets contain native PDF annotations. They remain on those recoverable sheets; this transfer copies editable OpenPlan markups. Convert supported native markups before replacement when they must move to the revision.",
        );
    }
    if (options.scales === "previous") {
      const scale = prepared.base.project.scales[pair.previous];
      if (scale) project.scales[pair.revised] = transformScale(scale, matrix);
      else delete project.scales[pair.revised];
      project.scaleRegions = project.scaleRegions.filter(
        (r) => r.page !== pair.revised,
      );
      for (const region of prepared.base.project.scaleRegions.filter(
        (r) => r.page === pair.previous,
      )) {
        const { x, y, width, height } = region.bounds;
        const corners = [
          [x, y],
          [x + width, y],
          [x, y + height],
          [x + width, y + height],
        ].map(([x, y]) => ({
          x: matrix[0] * x + matrix[2] * y + matrix[4],
          y: matrix[1] * x + matrix[3] * y + matrix[5],
        }));
        const xs = corners.map((p) => p.x),
          ys = corners.map((p) => p.y);
        project.scaleRegions.push({
          ...region,
          id: crypto.randomUUID(),
          page: pair.revised,
          bounds: {
            x: Math.min(...xs),
            y: Math.min(...ys),
            width: Math.max(...xs) - Math.min(...xs),
            height: Math.max(...ys) - Math.min(...ys),
          },
          scale: transformScale(region.scale, matrix),
        });
      }
      project.regionSelection[pair.revised] = "strict";
      if (
        prepared.base.project.viewportSources[pair.previous]?.entries.some(
          (entry) => entry.reason,
        )
      )
        warnings.add(
          "Unsupported native viewport systems remain on previous sheets. Only editable scales and regions are transferred; unresolved measurements stay unresolved.",
        );
    }
  }
  project.sheetRevisions.push(
    ...options.pairs.map((pair) => ({
      ...pair,
      created: new Date().toISOString(),
      copiedMarkups: options.copyMarkups,
      alignment: options.alignment,
      scales: options.scales,
    })),
  );
  const replacements = new Map(
    options.pairs.map((pair) => [pair.previous, pair.revised]),
  );
  project.pageOrder = orderedPages(
    prepared.base.project,
    prepared.incoming[0],
  ).map((page) => replacements.get(page) ?? page);
  if (outside.length)
    warnings.add(
      `${outside.length} revised ${outside.length === 1 ? "sheet has" : "sheets have"} copied markup points outside the visible paper. They remain in the project and quantities.`,
    );
  if (inventory.issues.length)
    warnings.add(
      "Some native PDF annotations could not be inventoried. Review the archived original files for complete annotation coverage.",
    );
  warnings.add(
    "Links and bookmarks to excluded superseded sheets follow the latest included revision. Exported destinations fit that revision to the page; their previous exact zoom and position are not retained.",
  );
  const result = {
    project: projectSchema.parse(project),
    pdf: snapshot.pdf,
    originals: snapshot.originals,
  };
  await validateSourceFiles(result.project, result.pdf, result.originals);
  return {
    snapshot: result,
    pairs: options.pairs,
    warnings: [...warnings],
    outside,
    unused: prepared.incoming.filter((page) => !revised.has(page)),
  };
}
