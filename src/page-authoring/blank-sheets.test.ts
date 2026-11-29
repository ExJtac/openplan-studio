import { expect, test } from "vitest";
import { PDFDocument } from "pdf-lib";
import {
  createBlankPDF,
  paperPresets,
  validateBlankSheets,
  type BlankSheetsOptions,
} from "./blank-sheets";
const options: BlankSheetsOptions = {
  name: "Review sheets",
  width: 8.5,
  height: 11,
  unit: "in",
  count: 2,
};
test("creates independent empty pages with physical paper dimensions and document metadata", async () => {
  for (const paper of paperPresets) {
    const generated = await createBlankPDF({
      ...options,
      ...paper,
      name: "  Review.PDF  ",
      width: paper.height,
      height: paper.width,
    });
    expect(generated.name).toBe("Review.pdf");
    const pdf = await PDFDocument.load(generated.bytes);
    expect(pdf.getTitle()).toBe("Review");
    expect(pdf.getCreator()).toBe("OpenPlan Studio");
    expect(pdf.getPageCount()).toBe(2);
    expect(pdf.getPage(0).ref.toString()).not.toBe(
      pdf.getPage(1).ref.toString(),
    );
    const factor = paper.unit === "in" ? 72 : 72 / 25.4;
    for (const page of pdf.getPages()) {
      expect(page.getWidth()).toBeCloseTo(paper.height * factor, 8);
      expect(page.getHeight()).toBeCloseTo(paper.width * factor, 8);
      expect(page.getRotation().angle).toBe(0);
      expect(page.node.Annots()?.size() ?? 0).toBe(0);
      expect(page.node.Contents()).toBeUndefined();
    }
  }
  expect(
    validateBlankSheets({ ...options, width: 1 / 24, height: 200 }).size,
  ).toEqual([3, 14400]);
});
test("rejects invalid blank-sheet requests before constructing a PDF", async () => {
  for (const patch of [
    { name: " " },
    { name: ".pdf" },
    { name: "../drawing" },
    { width: 0 },
    { height: Infinity },
    { width: NaN },
    { height: -1 },
    { width: 201 },
    { height: 0.01 },
    { count: 0 },
    { count: 1.5 },
    { count: 1001 },
    { count: NaN },
    { unit: "px" },
  ]) {
    const request = { ...options, ...patch } as BlankSheetsOptions;
    expect(() => validateBlankSheets(request)).toThrow();
    await expect(createBlankPDF(request)).rejects.toThrow();
  }
});

test("the supported batch limit creates 1000 independent PDF pages", async () => {
  const { bytes } = await createBlankPDF({ ...options, count: 1000 });
  const pdf = await PDFDocument.load(bytes);
  expect(pdf.getPageCount()).toBe(1000);
  expect(new Set(pdf.getPages().map((page) => page.ref.toString())).size).toBe(
    1000,
  );
});
