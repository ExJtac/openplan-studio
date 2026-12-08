import { expect, test } from "vitest";
import { formatSheetRange, parseSheetRange } from "./sheet-range";

test("parses single sheets, ranges and separators into sorted unique sheet numbers", () => {
  expect(parseSheetRange("3, 1-2; 2 – 4 ,7", 7)).toEqual({
    ok: true,
    sheets: [1, 2, 3, 4, 7],
  });
  expect(parseSheetRange(" 5 ", 5)).toEqual({ ok: true, sheets: [5] });
});

test("rejects empty, malformed, reversed, zero and out-of-range input with a reason", () => {
  for (const [text, reason] of [
    ["", /Enter sheet numbers/],
    [" , ", /Enter sheet numbers/],
    ["1-", /not a sheet number/],
    ["a", /not a sheet number/],
    ["1.5", /not a sheet number/],
    ["-2", /not a sheet number/],
    ["0", /start at 1/],
    ["4-2", /end at or after/],
    ["2-9", /outside the 8 included sheets/],
  ] as const) {
    const result = parseSheetRange(text, 8);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(reason);
  }
  const one = parseSheetRange("2", 1);
  expect(!one.ok && one.message).toMatch(/1 included sheet\./);
});

test("formats sheet numbers as the shortest range text that parses back", () => {
  expect(formatSheetRange([7, 1, 2, 3, 5, 5])).toBe("1-3, 5, 7");
  expect(formatSheetRange([])).toBe("");
  expect(parseSheetRange(formatSheetRange([4, 6, 5, 9]), 9)).toEqual({
    ok: true,
    sheets: [4, 5, 6, 9],
  });
});
