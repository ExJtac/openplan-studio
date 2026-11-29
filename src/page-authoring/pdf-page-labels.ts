import {
  PDFArray,
  PDFDict,
  PDFName,
  PDFNumber,
  type PDFDocument,
  type PDFObject,
} from "pdf-lib";
export function readPageLabelRanges(pdf: PDFDocument): [number, PDFDict][] {
  const seen = new Set<PDFObject>();
  const entries = new Map<number, PDFDict>();
  const visit = (raw: PDFObject | undefined) => {
    if (!raw) return;
    const node = pdf.context.lookup(raw, PDFDict);
    if (seen.has(node)) throw new Error("The PDF page-label tree is cyclic.");
    seen.add(node);
    const nums = node.lookupMaybe(PDFName.of("Nums"), PDFArray);
    if (nums) {
      if (nums.size() % 2)
        throw new Error("The PDF page-label ranges are malformed.");
      for (let i = 0; i < nums.size(); i += 2) {
        const index = nums.lookup(i, PDFNumber).asNumber();
        if (
          !Number.isInteger(index) ||
          index < 0 ||
          index >= pdf.getPageCount() ||
          entries.has(index)
        )
          throw new Error("A PDF page-label range is invalid or repeated.");
        entries.set(index, nums.lookup(i + 1, PDFDict));
      }
    }
    const kids = node.lookupMaybe(PDFName.of("Kids"), PDFArray);
    if (kids) for (let i = 0; i < kids.size(); i++) visit(kids.get(i));
  };
  visit(pdf.catalog.get(PDFName.of("PageLabels")));
  return [...entries].sort(([a], [b]) => a - b);
}
