import {
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFString,
  type PDFDocument,
  type PDFObject,
} from "pdf-lib";

// Retain page objects and their references so native annotations, forms and
// destinations on retained sheets keep their identity. This is not redaction.
export function organizePDFPages(
  pdf: PDFDocument,
  order: number[],
  labels?: string[] | null,
) {
  const pages = pdf.getPages();
  if (
    !order.length ||
    new Set(order).size !== order.length ||
    order.some((i) => !Number.isInteger(i) || i < 0 || i >= pages.length)
  )
    throw new Error(
      "Select at least one distinct source sheet within the document.",
    );
  if (order.length === pages.length && order.every((p, i) => p === i))
    return { disabledDestinations: 0, unresolvedDestinations: 0 };
  const included = new Set(order.map((i) => pages[i].ref.toString()));
  const all = new Set(pages.map((p) => p.ref.toString()));
  const named = new Map<string, PDFObject>();
  const decodeName = (v: PDFObject | undefined) =>
    v instanceof PDFName
      ? v.decodeText()
      : v instanceof PDFString || v instanceof PDFHexString
        ? v.decodeText()
        : null;
  const resolve = (v: PDFObject | undefined): PDFObject | undefined =>
    v instanceof PDFRef ? pdf.context.lookup(v) : v;
  const names = resolve(pdf.catalog.get(PDFName.of("Names")));
  const destTree =
    names instanceof PDFDict
      ? resolve(names.get(PDFName.of("Dests")))
      : undefined;
  const seenTrees = new Set<PDFObject>();
  const readNames = (raw: PDFObject | undefined) => {
    const node = resolve(raw);
    if (!(node instanceof PDFDict) || seenTrees.has(node))
      throw new Error(
        "The PDF destination name tree is malformed; page organization cannot preserve it.",
      );
    seenTrees.add(node);
    const entries = resolve(node.get(PDFName.of("Names")));
    if (entries !== undefined) {
      if (!(entries instanceof PDFArray) || entries.size() % 2)
        throw new Error("The PDF destination names are malformed.");
      for (let i = 0; i < entries.size(); i += 2) {
        const key = decodeName(resolve(entries.get(i)));
        if (key === null || named.has(key))
          throw new Error("The PDF has ambiguous destination names.");
        named.set(key, entries.get(i + 1));
      }
    }
    const kids = resolve(node.get(PDFName.of("Kids")));
    if (kids !== undefined) {
      if (!(kids instanceof PDFArray))
        throw new Error("The PDF destination tree children are malformed.");
      for (let i = 0; i < kids.size(); i++) readNames(kids.get(i));
    }
  };
  if (destTree !== undefined) readNames(destTree);
  const oldDests = resolve(pdf.catalog.get(PDFName.of("Dests")));
  if (oldDests instanceof PDFDict)
    for (const [key, value] of oldDests.entries()) {
      if (named.has(key.decodeText()))
        throw new Error("The PDF has ambiguous legacy destination names.");
      named.set(key.decodeText(), value);
    }
  type Result = "included" | "excluded" | "unknown";
  const destinations = new Map<PDFObject, Result>();
  const destination = (
    raw: PDFObject | undefined,
    stack = new Set<PDFObject>(),
  ): Result => {
    const value = resolve(raw);
    if (!value || stack.has(value)) return "unknown";
    const cached = destinations.get(value);
    if (cached) return cached;
    stack.add(value);
    let result: Result = "unknown";
    const key = decodeName(value);
    if (key !== null) result = destination(named.get(key), stack);
    else if (value instanceof PDFDict)
      result = destination(value.get(PDFName.of("D")), stack);
    else if (value instanceof PDFArray && value.size()) {
      let target = value.get(0);
      // Some older writers use page indices for local destinations. Normalize
      // them to stable references before the page tree changes.
      if (target instanceof PDFNumber) {
        const index = target.asNumber();
        if (Number.isInteger(index) && index >= 0 && index < pages.length) {
          target = pages[index].ref;
          value.set(0, target);
        }
      }
      if (target instanceof PDFRef && all.has(target.toString()))
        result = included.has(target.toString()) ? "included" : "excluded";
    }
    stack.delete(value);
    destinations.set(value, result);
    return result;
  };
  let disabledDestinations = 0,
    unresolvedDestinations = 0;
  const check = (owner: PDFDict, key: PDFName) => {
    const result = destination(owner.get(key));
    if (result === "excluded") {
      owner.delete(key);
      disabledDestinations++;
    } else if (result === "unknown") unresolvedDestinations++;
  };
  const disabledActions = new Set<PDFObject>();
  const visited = new Set<PDFObject>();
  const visit = (value: PDFObject) => {
    if (visited.has(value)) return;
    visited.add(value);
    if (value instanceof PDFDict) {
      if (value.has(PDFName.of("Dest"))) check(value, PDFName.of("Dest"));
      if (
        value.get(PDFName.of("S")) === PDFName.of("GoTo") &&
        value.has(PDFName.of("D"))
      ) {
        const result = destination(value.get(PDFName.of("D")));
        if (result === "excluded") {
          disabledActions.add(value);
          disabledDestinations++;
        } else if (result === "unknown") unresolvedDestinations++;
      }
      for (const [, child] of value.entries())
        if (!(child instanceof PDFRef)) visit(child);
    } else if (value instanceof PDFArray)
      for (let i = 0; i < value.size(); i++) {
        const child = value.get(i);
        if (!(child instanceof PDFRef)) visit(child);
      }
  };
  for (const [, object] of pdf.context.enumerateIndirectObjects())
    visit(object);
  // Remove references to disabled actions instead of leaving invalid action dictionaries.
  // Their original dictionaries remain part of the retained source data.
  visited.clear();
  const removeDisabled = (value: PDFObject) => {
    if (visited.has(value)) return;
    visited.add(value);
    if (value instanceof PDFDict) {
      for (const [key, child] of value.entries()) {
        const resolved = resolve(child);
        if (resolved && disabledActions.has(resolved)) value.delete(key);
        else if (!(child instanceof PDFRef)) removeDisabled(child);
      }
    } else if (value instanceof PDFArray) {
      for (let i = value.size() - 1; i >= 0; i--) {
        const child = value.get(i),
          resolved = resolve(child);
        if (resolved && disabledActions.has(resolved)) value.remove(i);
        else if (!(child instanceof PDFRef)) removeDisabled(child);
      }
    }
  };
  for (const [, object] of pdf.context.enumerateIndirectObjects())
    removeDisabled(object);
  const openAction = resolve(pdf.catalog.get(PDFName.of("OpenAction")));
  if (openAction instanceof PDFArray)
    check(pdf.catalog, PDFName.of("OpenAction"));
  if (destTree !== undefined && names instanceof PDFDict) {
    const entries: PDFObject[] = [];
    for (const [key, value] of [...named].sort(([a], [b]) =>
      a < b ? -1 : a > b ? 1 : 0,
    )) {
      if (oldDests instanceof PDFDict && oldDests.has(PDFName.of(key)))
        continue;
      if (destination(value) !== "excluded")
        entries.push(PDFHexString.fromText(key), value);
    }
    names.set(PDFName.of("Dests"), pdf.context.obj({ Names: entries }));
  }
  if (oldDests instanceof PDFDict)
    for (const [key, value] of oldDests.entries())
      if (destination(value) === "excluded") oldDests.delete(key);
  // Page labels are indexed by display position, unlike destination references.
  if (labels)
    pdf.catalog.set(
      PDFName.of("PageLabels"),
      pdf.context.obj({
        Nums: order.flatMap((source, index) => [
          index,
          { P: PDFHexString.fromText(labels[source]) },
        ]),
      }),
    );
  else pdf.catalog.delete(PDFName.of("PageLabels"));
  for (const index of order)
    for (const key of ["Resources", "MediaBox", "CropBox", "Rotate"])
      if (!pages[index].node.has(PDFName.of(key))) {
        const value = pages[index].node.getInheritableAttribute(
          PDFName.of(key),
        );
        if (value) pages[index].node.set(PDFName.of(key), value);
      }
  for (let i = pages.length - 1; i >= 0; i--) pdf.removePage(i);
  for (const index of order) pdf.addPage(pages[index]);
  return { disabledDestinations, unresolvedDestinations };
}
