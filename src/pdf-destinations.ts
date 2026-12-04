import {
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFRef,
  PDFString,
  type PDFDocument,
  type PDFObject,
} from "pdf-lib";
// PDF 1.7 §8.2.1: name objects use the legacy Dests dictionary; byte strings
// use the name tree. Equal displayed text does not imply equal lookup identity.
// https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/pdfreference1.7old.pdf
export const isNamedDestination = (v: PDFObject | undefined) =>
  v instanceof PDFName || v instanceof PDFString || v instanceof PDFHexString;
export const destinationByteKey = (v: PDFString | PDFHexString) =>
  [...v.asBytes()].map((b) => b.toString(16).padStart(2, "0")).join("");
export function readNamedDestinations(pdf: PDFDocument) {
  const named = new Map<
    string,
    { key: PDFString | PDFHexString; value: PDFObject }
  >();
  const legacy = new Map<string, PDFObject>();
  const resolve = (v: PDFObject | undefined): PDFObject | undefined =>
    v instanceof PDFRef ? pdf.context.lookup(v) : v;
  const names = resolve(pdf.catalog.get(PDFName.of("Names")));
  const destTree =
    names instanceof PDFDict
      ? resolve(names.get(PDFName.of("Dests")))
      : undefined;
  const seenTrees = new Set<PDFDict>();
  const readNames = (raw: PDFObject | undefined) => {
    const node = resolve(raw);
    if (!(node instanceof PDFDict) || seenTrees.has(node))
      throw new Error("The PDF destination name tree is malformed or cyclic.");
    seenTrees.add(node);
    const rawEntries = node.get(PDFName.of("Names"));
    const entries = resolve(rawEntries);
    if (rawEntries !== undefined) {
      if (!(entries instanceof PDFArray) || entries.size() % 2)
        throw new Error("The PDF destination names are malformed.");
      for (let i = 0; i < entries.size(); i += 2) {
        const rawKey = resolve(entries.get(i));
        if (!(rawKey instanceof PDFString || rawKey instanceof PDFHexString))
          throw new Error(
            "The PDF destination name-tree keys must be byte strings.",
          );
        const key = destinationByteKey(rawKey);
        if (named.has(key))
          throw new Error("The PDF has duplicate destination byte strings.");
        named.set(key, { key: rawKey, value: entries.get(i + 1) });
      }
    }
    const rawKids = node.get(PDFName.of("Kids"));
    const kids = resolve(rawKids);
    if (rawKids !== undefined) {
      if (!(kids instanceof PDFArray))
        throw new Error("The PDF destination tree children are malformed.");
      for (let i = 0; i < kids.size(); i++) readNames(kids.get(i));
    }
  };
  if (
    (pdf.catalog.has(PDFName.of("Names")) && !(names instanceof PDFDict)) ||
    (names instanceof PDFDict &&
      names.has(PDFName.of("Dests")) &&
      destTree === undefined)
  )
    throw new Error("The PDF destination name tree cannot be read.");
  if (destTree !== undefined) readNames(destTree);
  const oldDests = resolve(pdf.catalog.get(PDFName.of("Dests")));
  if (pdf.catalog.has(PDFName.of("Dests")) && !(oldDests instanceof PDFDict))
    throw new Error("The PDF legacy destination dictionary is malformed.");
  if (oldDests instanceof PDFDict)
    for (const [key, value] of oldDests.entries())
      legacy.set(key.asString(), value);
  return { named, legacy, names, destTree, oldDests, seenTrees };
}
export function resolveDestinationArray(
  pdf: PDFDocument,
  raw: PDFObject | undefined,
  destinations: Pick<
    ReturnType<typeof readNamedDestinations>,
    "legacy" | "named"
  >,
  stack = new Set<PDFObject>(),
): PDFArray | undefined {
  const value = raw instanceof PDFRef ? pdf.context.lookup(raw) : raw;
  if (!value || stack.has(value)) return undefined;
  if (value instanceof PDFArray) return value;
  stack.add(value);
  const next =
    value instanceof PDFName
      ? destinations.legacy.get(value.asString())
      : value instanceof PDFString || value instanceof PDFHexString
        ? destinations.named.get(destinationByteKey(value))?.value
        : value instanceof PDFDict
          ? value.get(PDFName.of("D"))
          : undefined;
  return resolveDestinationArray(pdf, next, destinations, stack);
}
export function visitPDFDictionaries(
  pdf: PDFDocument,
  visitor: (dict: PDFDict) => void,
) {
  const seen = new Set<PDFObject>();
  const visit = (value: PDFObject) => {
    if (seen.has(value)) return;
    seen.add(value);
    if (value instanceof PDFDict) {
      visitor(value);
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
}
