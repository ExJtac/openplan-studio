import { remapGroups } from "./markup-groups";
import {
  PDFDocument,
  PDFObjectCopier,
  PDFPage,
  PDFPageLeaf,
  PDFDict,
  PDFArray,
  PDFRef,
  PDFName,
  PDFNumber,
  PDFBool,
  PDFHexString,
  type PDFObject,
} from "pdf-lib";
import {
  inspectAnnotations,
  annotationFingerprint,
  validateImportedAnnotations,
} from "./annotation-data";
import { sourceFingerprint } from "./digest";
import {
  orderedPages,
  projectSchema,
  validateProjectPages,
  type Project,
} from "./model";
import { validateSourceFiles, type DocumentSnapshot } from "./project";
import {
  readNamedDestinations,
  resolveDestinationArray,
  isNamedDestination,
  visitPDFDictionaries,
} from "./pdf-destinations";
import { mergeAcroForm } from "./pdf-form-merge";

export type IncomingPDF = { name: string; bytes: Uint8Array };
export type CombinedDocument = {
  snapshot: DocumentSnapshot;
  addedPages: number;
  warnings: string[];
  names: string[];
};

function resolveLocalLinks(pdf: PDFDocument) {
  const destinations = readNamedDestinations(pdf),
    pages = pdf.getPages();
  const pageRefs = new Set(pages.map((p) => p.ref.toString()));
  const disabled = new Set<PDFObject>();
  let unresolved = 0;
  const apply = (dict: PDFDict, key: PDFName, action = false) => {
    const raw = dict.get(key),
      destination = resolveDestinationArray(pdf, raw, destinations);
    if (destination?.size()) {
      const target = destination.get(0);
      if (
        target instanceof PDFNumber &&
        Number.isInteger(target.asNumber()) &&
        pages[target.asNumber()]
      )
        destination.set(0, pages[target.asNumber()].ref);
      const ref = destination.get(0);
      if (ref instanceof PDFRef && pageRefs.has(ref.toString())) {
        dict.set(key, destination);
        return;
      }
    }
    unresolved++;
    // An unresolved donor name must never resolve accidentally to a recipient's name.
    if (isNamedDestination(raw)) {
      if (action) disabled.add(dict);
      else dict.delete(key);
    }
  };
  visitPDFDictionaries(pdf, (dict) => {
    if (dict.has(PDFName.of("Dest"))) apply(dict, PDFName.of("Dest"));
    if (
      dict.get(PDFName.of("S")) === PDFName.of("GoTo") &&
      dict.has(PDFName.of("D"))
    )
      apply(dict, PDFName.of("D"), true);
  });
  visitPDFDictionaries(pdf, (dict) => {
    for (const [key, raw] of dict.entries()) {
      const value = raw instanceof PDFRef ? pdf.context.lookup(raw) : raw;
      if (value && disabled.has(value)) dict.delete(key);
      else if (value instanceof PDFArray)
        for (let i = value.size() - 1; i >= 0; i--) {
          const child = pdf.context.lookup(value.get(i));
          if (child && disabled.has(child)) value.remove(i);
        }
    }
  });
  return unresolved;
}

function appendOutlines(
  target: PDFDocument,
  source: PDFDocument,
  copier: PDFObjectCopier,
  name: string,
) {
  const raw = source.catalog.get(PDFName.of("Outlines"));
  if (!raw) return;
  const copied = copier.copy(raw),
    group = target.context.lookup(copied, PDFDict);
  if (!group.has(PDFName.of("First"))) return;
  const groupRef =
    copied instanceof PDFRef ? copied : target.context.register(group);
  let rootRef = target.catalog.get(PDFName.of("Outlines"));
  let root = rootRef ? target.context.lookup(rootRef, PDFDict) : undefined;
  if (!root) {
    root = target.context.obj({ Type: "Outlines" });
    rootRef = target.context.register(root);
    target.catalog.set(PDFName.of("Outlines"), rootRef);
  }
  if (!(rootRef instanceof PDFRef)) {
    rootRef = target.context.register(root);
    target.catalog.set(PDFName.of("Outlines"), rootRef);
  }
  group.delete(PDFName.of("Type"));
  group.set(PDFName.of("Title"), PDFHexString.fromText(name));
  group.set(PDFName.of("Parent"), rootRef);
  const last = root.get(PDFName.of("Last"));
  if (last) {
    target.context.lookup(last, PDFDict).set(PDFName.of("Next"), groupRef);
    group.set(PDFName.of("Prev"), last);
  } else root.set(PDFName.of("First"), groupRef);
  root.set(PDFName.of("Last"), groupRef);
  root.set(
    PDFName.of("Count"),
    PDFNumber.of(
      (root.lookupMaybe(PDFName.of("Count"), PDFNumber)?.asNumber() ?? 0) +
        1 +
        Math.max(
          0,
          group.lookupMaybe(PDFName.of("Count"), PDFNumber)?.asNumber() ?? 0,
        ),
    ),
  );
}

function appendPageLabels(
  target: PDFDocument,
  source: PDFDocument,
  copier: PDFObjectCopier,
  offset: number,
) {
  const collect = (
    pdf: PDFDocument,
    raw: PDFObject | undefined,
    seen = new Set<PDFObject>(),
  ): [number, PDFObject][] => {
    if (!raw) return [];
    const node = pdf.context.lookup(raw, PDFDict);
    if (seen.has(node)) throw new Error("The PDF page-label tree is cyclic.");
    seen.add(node);
    const entries: [number, PDFObject][] = [];
    const nums = node.lookupMaybe(PDFName.of("Nums"), PDFArray);
    if (nums) {
      if (nums.size() % 2)
        throw new Error("The PDF page-label ranges are malformed.");
      for (let i = 0; i < nums.size(); i += 2) {
        const index = nums.lookup(i, PDFNumber).asNumber();
        if (
          !Number.isInteger(index) ||
          index < 0 ||
          index >= pdf.getPageCount()
        )
          throw new Error("A PDF page-label range lies outside its document.");
        entries.push([index, nums.get(i + 1)]);
      }
    }
    const kids = node.lookupMaybe(PDFName.of("Kids"), PDFArray);
    if (kids)
      for (let i = 0; i < kids.size(); i++)
        entries.push(...collect(pdf, kids.get(i), seen));
    return entries;
  };
  const existing = collect(
    target,
    target.catalog.get(PDFName.of("PageLabels")),
  );
  const incoming = collect(
    source,
    source.catalog.get(PDFName.of("PageLabels")),
  );
  const values = new Map<number, PDFObject>(existing);
  if (!values.has(0)) values.set(0, target.context.obj({ S: "D", St: 1 }));
  values.set(offset, target.context.obj({ S: "D", St: 1 }));
  for (const [index, label] of incoming)
    values.set(offset + index, copier.copy(label));
  target.catalog.set(
    PDFName.of("PageLabels"),
    target.context.obj({
      Nums: [...values].sort(([a], [b]) => a - b).flatMap(([i, v]) => [i, v]),
    }),
  );
}

function appendOptionalContent(
  target: PDFDocument,
  source: PDFDocument,
  copier: PDFObjectCopier,
  name: string,
) {
  const incoming = source.catalog.lookupMaybe(
    PDFName.of("OCProperties"),
    PDFDict,
  );
  if (!incoming) return [];
  const groups = incoming.lookup(PDFName.of("OCGs"), PDFArray);
  const config = incoming.lookupMaybe(PDFName.of("D"), PDFDict);
  let destination = target.catalog.lookupMaybe(
    PDFName.of("OCProperties"),
    PDFDict,
  );
  if (!destination) {
    destination = target.context.obj({ OCGs: [], D: { BaseState: "ON" } });
    target.catalog.set(PDFName.of("OCProperties"), destination);
  }
  const destGroups = destination.lookup(PDFName.of("OCGs"), PDFArray);
  const existingGroups = Array.from({ length: destGroups.size() }, (_, i) =>
    destGroups.get(i),
  );
  let defaults = destination.lookupMaybe(PDFName.of("D"), PDFDict);
  if (!defaults) {
    defaults = target.context.obj({ BaseState: "ON" });
    destination.set(PDFName.of("D"), defaults);
  }
  const append = (key: string, value: PDFObject) => {
    let list = defaults!.lookupMaybe(PDFName.of(key), PDFArray);
    if (!list) {
      list = target.context.obj(key === "Order" ? existingGroups : []);
      defaults!.set(PDFName.of(key), list);
    }
    list.push(value);
  };
  const on = config?.lookupMaybe(PDFName.of("ON"), PDFArray),
    off = config?.lookupMaybe(PDFName.of("OFF"), PDFArray);
  const refs = (list: PDFArray | undefined) =>
    new Set(
      list
        ? Array.from({ length: list.size() }, (_, i) => list.get(i).toString())
        : [],
    );
  const onRefs = refs(on),
    offRefs = refs(off);
  for (let i = 0; i < groups.size(); i++) {
    const original = groups.get(i),
      copy = copier.copy(original);
    destGroups.push(copy);
    const visible = offRefs.has(original.toString())
      ? false
      : onRefs.has(original.toString())
        ? true
        : config?.get(PDFName.of("BaseState")) !== PDFName.of("OFF");
    append(visible ? "ON" : "OFF", copy);
  }
  for (const key of ["AS", "RBGroups", "Locked"]) {
    const values = config?.lookupMaybe(PDFName.of(key), PDFArray);
    if (values)
      for (let i = 0; i < values.size(); i++)
        append(key, copier.copy(values.get(i)));
  }
  const order = config?.lookupMaybe(PDFName.of("Order"), PDFArray) ?? groups;
  append(
    "Order",
    target.context.obj([
      PDFHexString.fromText(name),
      ...Array.from({ length: order.size() }, (_, i) =>
        copier.copy(order.get(i)),
      ),
    ]),
  );
  const warnings: string[] = [];
  if (incoming.has(PDFName.of("Configs")))
    warnings.push(
      "Alternate optional-content configurations remain in the original PDF; default on/off layer states are combined.",
    );
  if (config?.has(PDFName.of("Intent")))
    warnings.push(
      "This PDF uses a custom optional-content intent; review layer visibility in the combined document.",
    );
  return warnings;
}

export async function combinePDFs(
  current: DocumentSnapshot,
  files: IncomingPDF[],
  afterSourcePage: number,
): Promise<CombinedDocument> {
  if (!files.length) throw new Error("Choose at least one PDF to insert.");
  await validateSourceFiles(current.project, current.pdf, current.originals);
  const target = await PDFDocument.load(current.pdf);
  validateProjectPages(current.project, target.getPageCount());
  await validateImportedAnnotations(
    target,
    current.project.annotationSources,
    current.pdf,
  );
  const originalCount = target.getPageCount(),
    order = orderedPages(current.project, originalCount);
  const position = order.indexOf(afterSourcePage);
  if (position < 0)
    throw new Error("The insertion position is not an included sheet.");
  const project: Project = structuredClone(current.project),
    originals = { ...current.originals };
  if (!project.sourceDocuments) {
    const id = crypto.randomUUID();
    originals[id] = current.pdf;
    project.sourceDocuments = [
      {
        id,
        name: project.name,
        digest: await sourceFingerprint(current.pdf),
        pageStart: 0,
        pageCount: originalCount,
      },
    ];
  }
  const warnings: string[] = [];
  let signedBase = false;
  visitPDFDictionaries(target, (d) => {
    if (
      d.get(PDFName.of("FT")) === PDFName.of("Sig") ||
      d.get(PDFName.of("Type")) === PDFName.of("Sig")
    )
      signedBase = true;
  });
  if (signedBase)
    warnings.push(
      "The current document contains signature data. Its signatures do not authenticate the combined PDF; the signed original is kept intact.",
    );
  let partialStructure = target.catalog.has(PDFName.of("StructTreeRoot"));
  const ids = new Set(project.markups.map((m) => m.id));
  for (const file of files) {
    const source = await PDFDocument.load(file.bytes);
    const count = source.getPageCount();
    if (!count) throw new Error(`${file.name} has no PDF pages.`);
    const imported = await inspectAnnotations(file.bytes, file.name);
    warnings.push(
      ...imported.coverage.reasons.map((reason) => `${file.name}: ${reason}`),
    );
    const unresolved = resolveLocalLinks(source);
    if (unresolved)
      warnings.push(
        `${file.name}: ${unresolved} unresolved local destinations could not be carried across by name; review navigation in the original PDF.`,
      );
    await source.flush();
    const copier = PDFObjectCopier.for(source.context, target.context);
    const offset = target.getPageCount(),
      id = crypto.randomUUID();
    const taggedSource = source.catalog.has(PDFName.of("StructTreeRoot"));
    partialStructure ||= taggedSource;
    for (const page of source.getPages()) {
      const ref = copier.copy(page.ref);
      const node = target.context.lookup(ref);
      if (!(node instanceof PDFPageLeaf))
        throw new Error("The copied PDF page has an invalid object type.");
      // Donor parent-tree indices belong to its structure tree, not the recipient's.
      node.delete(PDFName.of("StructParents"));
      const annotations = node.Annots();
      if (annotations)
        for (let i = 0; i < annotations.size(); i++) {
          const annotation = target.context.lookup(annotations.get(i));
          if (annotation instanceof PDFDict)
            annotation.delete(PDFName.of("StructParent"));
        }
      target.addPage(PDFPage.of(node, ref, target));
    }
    appendOutlines(target, source, copier, file.name);
    appendPageLabels(target, source, copier, offset);
    warnings.push(
      ...appendOptionalContent(target, source, copier, file.name).map(
        (s) => `${file.name}: ${s}`,
      ),
    );
    const groupName =
      file.name.replace(/\.[^.]+$/, "").replace(/\./g, "_") +
      ` [${id.slice(0, 8)}]`;
    warnings.push(
      ...mergeAcroForm(
        target,
        source,
        copier,
        groupName,
        "OP" + id.replaceAll("-", ""),
      ).map((s) => `${file.name}: ${s}`),
    );
    const catalogNames = source.catalog.lookupMaybe(
      PDFName.of("Names"),
      PDFDict,
    );
    if (
      catalogNames?.has(PDFName.of("EmbeddedFiles")) ||
      source.catalog.has(PDFName.of("AF"))
    )
      warnings.push(
        `${file.name}: document attachments remain in its archived original; they are not added to the combined attachment list yet.`,
      );
    if (
      catalogNames?.has(PDFName.of("JavaScript")) ||
      source.catalog.has(PDFName.of("OpenAction")) ||
      source.catalog.has(PDFName.of("AA"))
    )
      warnings.push(
        `${file.name}: document startup actions and document-level scripts remain in its original PDF.`,
      );
    const regionIds = new Map<string, string>();
    const existingRegions = new Set(project.scaleRegions.map((r) => r.id));
    for (const r of imported.project.scaleRegions) {
      const regionId = existingRegions.has(r.id) ? crypto.randomUUID() : r.id;
      existingRegions.add(regionId);
      regionIds.set(r.id, regionId);
      project.scaleRegions.push({ ...r, id: regionId, page: offset + r.page });
    }
    for (const [page, binding] of Object.entries(
      imported.project.viewportSources,
    ))
      project.viewportSources[offset + Number(page)] = {
        ...binding,
        entries: binding.entries.map((e) => ({
          ...e,
          ...(e.regionId
            ? { regionId: regionIds.get(e.regionId) ?? e.regionId }
            : {}),
        })),
      };
    for (const [page, policy] of Object.entries(
      imported.project.regionSelection,
    ))
      project.regionSelection[offset + Number(page)] = policy;
    for (const m of remapGroups(imported.project.markups)) {
      const markupId = ids.has(m.id) ? crypto.randomUUID() : m.id;
      ids.add(markupId);
      const calibration = m.calibration;
      project.markups.push({
        ...m,
        id: markupId,
        page: offset + m.page,
        ...(calibration?.kind === "region" && regionIds.has(calibration.id)
          ? {
              calibration: {
                ...calibration,
                id: regionIds.get(calibration.id)!,
              },
            }
          : {}),
        ...(calibration?.kind === "unresolved"
          ? {
              calibration: {
                ...calibration,
                regionIds: calibration.regionIds.map(
                  (id) => regionIds.get(id) ?? id,
                ),
              },
            }
          : {}),
      });
    }
    for (const [page, scale] of Object.entries(imported.project.scales))
      project.scales[offset + Number(page)] = scale;
    for (const record of imported.project.annotationSources) {
      const [object, generation] = record.ref.split(" ").map(Number);
      const ref = copier.copy(PDFRef.of(object, generation));
      project.annotationSources.push({
        page: offset + record.page,
        ref: ref.toString(),
        digest: await annotationFingerprint(
          target.context.lookup(ref, PDFDict),
          target.context,
        ),
      });
    }
    originals[id] = file.bytes;
    project.sourceDocuments.push({
      id,
      name: file.name,
      digest: await sourceFingerprint(file.bytes),
      pageStart: offset,
      pageCount: count,
    });
  }
  if (partialStructure) {
    let info = target.catalog.lookupMaybe(PDFName.of("MarkInfo"), PDFDict);
    if (!info) {
      info = target.context.obj({});
      target.catalog.set(PDFName.of("MarkInfo"), info);
    }
    info.set(PDFName.of("Marked"), PDFBool.False);
    info.set(PDFName.of("Suspects"), PDFBool.True);
    warnings.push(
      "Complete accessibility tagging is not merged yet. Donor structure indices are removed to prevent incorrect tag associations; original tagged PDFs stay intact.",
    );
  }
  const addedPages = target.getPageCount() - originalCount;
  project.pageOrder = [
    ...order.slice(0, position + 1),
    ...Array.from({ length: addedPages }, (_, i) => originalCount + i),
    ...order.slice(position + 1),
  ];
  const pdf = await target.save(),
    digest = await sourceFingerprint(pdf);
  project.documentDigest = digest;
  for (const binding of Object.values(project.viewportSources))
    binding.digest = digest;
  project.annotationSources = project.annotationSources.map((s) =>
    s.scope === "document" ? { ...s, digest } : s,
  );
  return {
    snapshot: { project: projectSchema.parse(project), pdf, originals },
    addedPages,
    warnings: [...new Set(warnings)],
    names: files.map((f) => f.name),
  };
}
