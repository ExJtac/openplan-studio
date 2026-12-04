import { expect, test, vi } from "vitest";
import { PermissionFlag } from "pdfjs-dist";
import {
  checkPrintJobBudget,
  printRasterSize,
} from "../../electron/print-contract.mjs";
import { emptyProject } from "../model";
import { permittedPrintDpi, printSheetOrder } from "./print";

vi.mock("pdfjs-dist", () => ({
  PermissionFlag: { PRINT: 4, PRINT_HIGH_QUALITY: 2048 },
}));

test("keeps working order and rejects excluded sheets and empty selections", () => {
  const project = { ...emptyProject("Drawing"), pageOrder: [3, 1, 0] };
  const pick = (
    range: "current" | "selected" | "all",
    selected: number[] = [],
  ) => printSheetOrder(project, 4, 1, { range, selected });
  expect(pick("current")).toEqual([1]);
  expect(pick("selected", [0, 3, 3])).toEqual([3, 0]);
  expect(pick("all")).toEqual([3, 1, 0]);
  expect(() => pick("selected", [0, 2])).toThrow(/included sheet/);
  expect(() => pick("selected")).toThrow(/included sheet/);
  expect(() =>
    printSheetOrder(project, 4, 2, { range: "current", selected: [] }),
  ).toThrow(/included sheet/);
});

test("honors the PDF.js permission set and enforces the low-resolution ceiling", async () => {
  const { PRINT, PRINT_HIGH_QUALITY } = PermissionFlag;
  const permitted = (...values: number[]) =>
    permittedPrintDpi({ getPermissions: async () => new Set(values) });
  await expect(
    permittedPrintDpi({ getPermissions: async () => null }),
  ).resolves.toBe(300);
  await expect(permitted(PRINT)).resolves.toBe(150);
  await expect(permitted(PRINT, PRINT_HIGH_QUALITY)).resolves.toBe(300);
  await expect(permitted(PRINT_HIGH_QUALITY)).rejects.toThrow(
    /does not allow printing/,
  );
  await expect(permitted()).rejects.toThrow(/does not allow printing/);
});

test("rejects oversized print jobs and leaves supported sheet dimensions intact", () => {
  expect(printRasterSize(432, 720, 150)).toEqual({
    pixelWidth: 900,
    pixelHeight: 1500,
  });
  const archE = printRasterSize(36 * 72, 48 * 72, 150);
  const pixels = archE.pixelWidth * archE.pixelHeight;
  expect(archE).toEqual({ pixelWidth: 5400, pixelHeight: 7200 });
  expect(() => printRasterSize(36 * 72, 48 * 72, 300)).toThrow(
    /lower resolution/,
  );
  expect(() => checkPrintJobBudget(2 * pixels, 64 * 1024 * 1024)).not.toThrow();
  expect(() => checkPrintJobBudget(3 * pixels, 0)).toThrow(/fewer sheets/);
  expect(() => checkPrintJobBudget(pixels, 64 * 1024 * 1024 + 1)).toThrow(
    /fewer sheets/,
  );
});
