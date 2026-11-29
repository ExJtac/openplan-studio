import {
  PDFArray,
  PDFBool,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFPage,
  PDFPageLeaf,
  PDFRef,
  type PDFDocument,
  type PDFObject,
} from "pdf-lib";
import {
  readNamedDestinations,
  resolveDestinationArray,
  visitPDFDictionaries,
} from "../pdf-destinations";
import { readPageLabelRanges } from "./pdf-page-labels";

// Copy only page-owned objects. Shared fonts, images, layers and attachments keep
// their document identities; links to unselected pages must not clone orphan pages.
export function copyPDFPages(pdf: PDFDocument, indices: number[]) {
  const context = pdf.context,
    pages = pdf.getPages();
  const selected = indices.map((index) => pages[index]);
  const refs = new Map<PDFRef, PDFRef>();
  const owned = new Map<PDFDict, PDFDict>();
  const annotations = new Set<PDFDict>();
  const fields = new Set<PDFDict>();
  const warnings = new Set<string>();
  visitPDFDictionaries(pdf, (dict) => {
    if (
      dict.get(PDFName.of("FT")) === PDFName.of("Sig") ||
      dict.get(PDFName.of("Type")) === PDFName.of("Sig")
    )
      warnings.add(
        "Signature data does not authenticate the edited PDF. The signed original remains available in Source files.",
      );
  });
  const own = (raw: PDFObject): PDFDict => {
    const dict = context.lookup(raw, PDFDict);
    if (!owned.has(dict)) owned.set(dict, dict.clone(context));
    if (raw instanceof PDFRef && !refs.has(raw))
      refs.set(raw, context.nextRef());
    return dict;
  };
  for (const page of selected) {
    own(page.ref);
    const annots = page.node.Annots();
    for (let i = 0; i < (annots?.size() ?? 0); i++) {
      const annotation = own(annots!.get(i));
      if (annotations.has(annotation))
        throw new Error(
          "An annotation is shared by multiple selected pages. Repair its page association before duplicating.",
        );
      annotations.add(annotation);
      if (annotation.get(PDFName.of("Subtype")) !== PDFName.of("Widget"))
        continue;
      let field = annotation;
      const path = new Set<PDFDict>();
      while (true) {
        if (path.has(field))
          throw new Error("A form field has a cyclic parent hierarchy.");
        path.add(field);
        fields.add(field);
        const parent = field.get(PDFName.of("Parent"));
        if (!parent) break;
        field = own(parent);
      }
    }
  }
  const copied = new Map<PDFObject, PDFObject>(owned);
  const copy = (value: PDFObject): PDFObject => {
    if (value instanceof PDFRef) return refs.get(value) ?? value;
    const existing = copied.get(value);
    if (existing) return existing;
    const clone = value.clone(context);
    copied.set(value, clone);
    if (value instanceof PDFDict && clone instanceof PDFDict)
      for (const [key, entry] of value.entries()) clone.set(key, copy(entry));
    else if (value instanceof PDFArray && clone instanceof PDFArray)
      for (let i = 0; i < value.size(); i++) clone.set(i, copy(value.get(i)));
    return clone;
  };
  // Fill after all identities have been allocated, including cross-page replies.
  for (const [original, clone] of owned)
    for (const [key, value] of original.entries()) clone.set(key, copy(value));
  for (const [original, ref] of refs)
    context.assign(ref, owned.get(context.lookup(original, PDFDict))!);
  const names = readNamedDestinations(pdf);
  const remapDestination = (dict: PDFDict, key: string) => {
    const destination = resolveDestinationArray(
      pdf,
      dict.get(PDFName.of(key)),
      names,
    );
    if (!destination) return;
    const result = copy(destination) as PDFArray;
    const first = result.get(0);
    if (
      first instanceof PDFNumber &&
      Number.isInteger(first.asNumber()) &&
      pages[first.asNumber()]
    )
      result.set(
        0,
        refs.get(pages[first.asNumber()].ref) ?? pages[first.asNumber()].ref,
      );
    dict.set(PDFName.of(key), result);
  };
  for (const original of annotations) {
    const clone = owned.get(original)!;
    clone.delete(PDFName.of("StructParent"));
    // /NM is the annotation's unique name, distinct from editable markup identity.
    if (clone.has(PDFName.of("NM")))
      clone.set(PDFName.of("NM"), PDFHexString.fromText(crypto.randomUUID()));
    if (clone.has(PDFName.of("Dest"))) remapDestination(clone, "Dest");
    const action = original.lookupMaybe(PDFName.of("A"), PDFDict);
    if (action?.get(PDFName.of("S")) === PDFName.of("GoTo")) {
      const clonedAction = copy(action) as PDFDict;
      remapDestination(clonedAction, "D");
      clone.set(PDFName.of("A"), clonedAction);
    }
  }
  const acroForm = pdf.catalog.lookupMaybe(PDFName.of("AcroForm"), PDFDict);
  if (fields.size) {
    const roots = [...fields].filter(
      (field) => !field.has(PDFName.of("Parent")),
    );
    const formFields = acroForm?.lookupMaybe(PDFName.of("Fields"), PDFArray);
    if (!formFields || !roots.length)
      throw new Error(
        "The selected widgets do not have a valid document form-field hierarchy.",
      );
    const listed = new Set(
      Array.from({ length: formFields.size() }, (_, i) =>
        formFields.lookup(i, PDFDict),
      ),
    );
    if (roots.some((field) => !listed.has(field)))
      throw new Error(
        "A selected form field is missing from the document field list.",
      );
    const groupName = `Copy ${crypto.randomUUID()}`;
    const rootCopies = roots.map((root) => {
      const copy = owned.get(root)!;
      const originalRef = [...refs].find(
        ([ref]) => context.lookup(ref) === root,
      )?.[0];
      return originalRef ? refs.get(originalRef)! : context.register(copy);
    });
    const group = context.obj({
      T: PDFHexString.fromText(groupName),
      Kids: rootCopies,
    });
    const groupRef = context.register(group);
    for (const root of roots)
      owned.get(root)!.set(PDFName.of("Parent"), groupRef);
    for (const field of fields) {
      const clone = owned.get(field)!;
      const kids = field.lookupMaybe(PDFName.of("Kids"), PDFArray);
      if (kids)
        clone.set(
          PDFName.of("Kids"),
          context.obj(
            Array.from({ length: kids.size() }, (_, i) => kids.get(i))
              .filter((kid) => fields.has(context.lookup(kid, PDFDict)))
              .map(copy),
          ),
        );
      if (field.has(PDFName.of("AA")))
        warnings.add(
          "Copied form actions can still refer to original field names. Review calculations and scripts in a form editor.",
        );
    }
    formFields.push(groupRef);
    const calculationOrder = acroForm?.lookupMaybe(PDFName.of("CO"), PDFArray);
    if (calculationOrder) {
      for (const ref of calculationOrder.asArray())
        if (refs.has(ref as PDFRef)) calculationOrder.push(copy(ref));
      warnings.add(
        "Copied form calculations can still refer to original field names. Review them in a form editor.",
      );
    }
    warnings.add(
      "Copied form fields have independent values under a new Copy field group.",
    );
  }
  if (acroForm?.has(PDFName.of("XFA")))
    warnings.add(
      "XFA data is document-wide and is not duplicated. Review the PDF page and AcroForm representation in the copy.",
    );
  const labelRanges = readPageLabelRanges(pdf);
  const nextIndices: number[] = [];
  for (const page of selected) {
    const node = owned.get(page.node)! as PDFPageLeaf;
    for (const key of PDFPageLeaf.InheritableEntries) {
      const name = PDFName.of(key),
        value = page.node.getInheritableAttribute(name);
      if (value) node.set(name, copy(value));
    }
    node.delete(PDFName.of("Parent"));
    node.delete(PDFName.of("StructParents"));
    if (node.has(PDFName.of("B"))) {
      node.delete(PDFName.of("B"));
      warnings.add(
        "Article-thread navigation stays associated with the original pages; the copied page content is retained.",
      );
    }
    if (node.get(PDFName.of("Tabs")) === PDFName.of("S"))
      node.delete(PDFName.of("Tabs"));
    // Arrays and resource dictionaries are mutable during export. Give each
    // page its own containers while preserving the underlying asset references.
    for (const key of ["Contents", "Annots", "VP"]) {
      const value = page.node.lookup(PDFName.of(key));
      if (value instanceof PDFArray)
        node.set(PDFName.of(key), context.obj(value.asArray().map(copy)));
    }
    const resources = page.node.Resources();
    if (resources) {
      const clonedResources = resources.clone(context);
      for (const [key, raw] of resources.entries()) {
        const category = context.lookup(raw);
        clonedResources.set(
          key,
          category instanceof PDFDict ? category.clone(context) : copy(raw),
        );
      }
      node.set(PDFName.of("Resources"), clonedResources);
    }
    const pageRef = refs.get(page.ref)!;
    const annots = node.Annots();
    for (let i = 0; i < (annots?.size() ?? 0); i++)
      annots!.lookup(i, PDFDict).set(PDFName.of("P"), pageRef);
    nextIndices.push(pdf.getPageCount());
    pdf.addPage(PDFPage.of(node, pageRef, pdf));
  }
  if (labelRanges.length) {
    const labels = new Map(labelRanges);
    for (let i = 0; i < indices.length; i++) {
      const range = labelRanges.filter(([start]) => start <= indices[i]).at(-1);
      const label = range
        ? range[1].clone(context)
        : context.obj({ S: "D", St: 1 });
      if (label.has(PDFName.of("S")))
        label.set(
          PDFName.of("St"),
          PDFNumber.of(
            (label.lookupMaybe(PDFName.of("St"), PDFNumber)?.asNumber() ?? 1) +
              indices[i] -
              (range?.[0] ?? 0),
          ),
        );
      labels.set(nextIndices[i], label);
    }
    pdf.catalog.set(
      PDFName.of("PageLabels"),
      context.obj({
        Nums: [...labels]
          .sort(([a], [b]) => a - b)
          .flatMap(([index, label]) => [index, label]),
      }),
    );
  }
  if (pdf.catalog.has(PDFName.of("StructTreeRoot"))) {
    let info = pdf.catalog.lookupMaybe(PDFName.of("MarkInfo"), PDFDict);
    if (!info) {
      info = context.obj({});
      pdf.catalog.set(PDFName.of("MarkInfo"), info);
    }
    info.set(PDFName.of("Marked"), PDFBool.False);
    info.set(PDFName.of("Suspects"), PDFBool.True);
    warnings.add(
      "Accessibility tags are not duplicated. Copied pages have no original structure-tree indices; the tagged original stays intact.",
    );
  }
  if (pdf.catalog.has(PDFName.of("Perms")))
    warnings.add(
      "Existing PDF certifications do not authenticate the edited document. Keep the archived original for signature verification.",
    );
  return { indices: nextIndices, refs, warnings: [...warnings] };
}
