import { PDFDict, type PDFDocument, type PDFObject } from "pdf-lib";
export type NativeAnnotationEntry = {
  page: number;
  ref: PDFObject;
  dict: PDFDict | undefined;
};
export function annotationInventory(pdf: PDFDocument) {
  const entries: NativeAnnotationEntry[] = [],
    issues: string[] = [];
  let pages;
  try {
    pages = pdf.getPages();
  } catch {
    return {
      entries,
      issues: [
        "The native annotation page inventory could not be read. The original PDF is retained.",
      ],
    };
  }
  for (const [page, sheet] of pages.entries()) {
    try {
      const array = sheet.node.Annots();
      if (!array) continue;
      for (let i = 0; i < array.size(); i++) {
        const ref = array.get(i);
        let dict: PDFDict | undefined;
        try {
          const raw = pdf.context.lookup(ref);
          if (raw instanceof PDFDict) dict = raw;
        } catch {
          /* The entry remains in the original PDF. */
        }
        entries.push({ page, ref, dict });
      }
    } catch {
      issues.push(
        `Native annotations on page ${page + 1} could not be inventoried. The original PDF is retained.`,
      );
    }
  }
  return { entries, issues };
}
