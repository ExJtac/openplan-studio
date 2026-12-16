import type { Scale } from "../model";
import { PDFDocument } from "pdf-lib";
export type PaperUnit = "in" | "mm";
export const paperUnitPoints = { in: 72, mm: 72 / 25.4 } as const;
export type BlankSheetsOptions = {
  name: string;
  width: number;
  height: number;
  unit: PaperUnit;
  count: number;
  scale?: Scale;
};
export const paperPresets: {
  id: string;
  name: string;
  width: number;
  height: number;
  unit: PaperUnit;
}[] = [
  { id: "letter", name: "Letter", width: 8.5, height: 11, unit: "in" },
  { id: "legal", name: "Legal", width: 8.5, height: 14, unit: "in" },
  {
    id: "tabloid",
    name: "Tabloid / ANSI B",
    width: 11,
    height: 17,
    unit: "in",
  },
  ...[
    [9, 12],
    [12, 18],
    [18, 24],
    [24, 36],
    [36, 48],
  ].map(([width, height], i) => ({
    id: `arch-${i}`,
    name: `ARCH ${String.fromCharCode(65 + i)}`,
    width,
    height,
    unit: "in" as const,
  })),
  ...[
    [841, 1189],
    [594, 841],
    [420, 594],
    [297, 420],
    [210, 297],
    [148, 210],
  ].map(([width, height], i) => ({
    id: `a${i}`,
    name: `ISO A${i}`,
    width,
    height,
    unit: "mm" as const,
  })),
];
// Bound a single in-memory creation batch; further batches can be inserted later.
export const maxBlankSheets = 1000;
export function validateBlankSheets(options: BlankSheetsOptions) {
  const title = options.name
    .trim()
    .replace(/\.pdf$/i, "")
    .trim();
  if (!title || /[\\/:*?"<>|\x00-\x1f]/.test(options.name))
    throw new Error(
      "Enter a document name without path or reserved filename characters.",
    );
  if (options.unit !== "in" && options.unit !== "mm")
    throw new Error("Choose inches or millimetres.");
  const factor = paperUnitPoints[options.unit];
  const size: [number, number] = [
    options.width * factor,
    options.height * factor,
  ];
  // PDF's default-user-space page-size recommendation (ISO 32000-1, Annex C).
  if (size.some((side) => !Number.isFinite(side) || side < 3 || side > 14400))
    throw new Error(
      "Each paper side must be between 1/24 and 200 inches (about 1.0583–5080 mm).",
    );
  if (
    !Number.isInteger(options.count) ||
    options.count < 1 ||
    options.count > maxBlankSheets
  )
    throw new Error(`Create between 1 and ${maxBlankSheets} sheets per batch.`);
  return { size, title, count: options.count, name: `${title}.pdf` };
}
export async function createBlankPDF(options: BlankSheetsOptions) {
  const { size, title, count, name } = validateBlankSheets(options);
  const pdf = await PDFDocument.create();
  pdf.setTitle(title);
  pdf.setCreator("OpenPlan Studio");
  for (let i = 0; i < count; i++) pdf.addPage(size);
  return { name, bytes: await pdf.save() };
}
