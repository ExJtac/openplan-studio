import { test, expect } from "vitest";
import { findTextMatches, indexText, searchDocument } from "../src/pdf-search";
import type { PDFDocumentProxy } from "pdfjs-dist";
const options = { matchCase: false, wholeWords: false };
const item = (str: string, hasEOL = false) => ({ str, hasEOL });
test("search preserves split words, explicit spacing and line breaks with exact fragment offsets", () => {
  const items = [
    item("Draw"),
    item("ing notes", true),
    item("DRAWING"),
    item(" "),
    item("notes"),
  ];
  const matches = findTextMatches(items, "drawing notes", options);
  expect(matches).toHaveLength(2);
  expect(matches[0].ranges).toEqual([
    { item: 0, start: 0, end: 4 },
    { item: 1, start: 0, end: 9 },
  ]);
  expect(matches[1].ranges).toEqual([
    { item: 2, start: 0, end: 7 },
    { item: 3, start: 0, end: 1 },
    { item: 4, start: 0, end: 5 },
  ]);
  expect(findTextMatches(items, "notes DRAWING", options)[0].ranges).toEqual([
    { item: 1, start: 4, end: 9 },
    { item: 2, start: 0, end: 7 },
  ]);
  expect(indexText([item("a".repeat(1000))]).segments).toHaveLength(1);
});
test("normalization expands ligatures and composes accents while retaining original UTF-16 offsets", () => {
  const items = [item("oﬃce Cafe\u0301  😀 plan\u00a0plan")];
  expect(findTextMatches(items, "office", options)[0].ranges).toEqual([
    { item: 0, start: 0, end: 4 },
  ]);
  expect(findTextMatches(items, "Café", options)[0].ranges).toEqual([
    { item: 0, start: 5, end: 10 },
  ]);
  const m = findTextMatches(items, "plan plan", options)[0];
  expect(items[0].str.slice(m.ranges[0].start, m.ranges[0].end)).toBe(
    "plan\u00a0plan",
  );
});
test("literal search, case and Unicode whole-word boundaries avoid pattern interpretation", () => {
  const items = [
    item("PLAN plan planning plan_1 éplan plané 😀plan (a+b) (A+B)"),
  ];
  expect(
    findTextMatches(items, "plan", { ...options, wholeWords: true }),
  ).toHaveLength(3);
  expect(
    findTextMatches(items, "PLAN", { matchCase: true, wholeWords: true }),
  ).toHaveLength(1);
  expect(findTextMatches(items, "(a+b)", options)).toHaveLength(2);
  expect(findTextMatches(items, " \t ", options)).toEqual([]);
  expect(
    findTextMatches(items, "plan", options, 2, false).every(
      (m) =>
        m.page === 2 && m.snippet === "Text preview restricted by this PDF",
    ),
  ).toBe(true);
});
test("document search reports examined coverage and individual page failures and discards canceled work", async () => {
  const seen: number[] = [],
    progress: number[] = [];
  const doc = {
    getPermissions: async () => null,
    getPage: async (n: number) => {
      seen.push(n);
      if (n === 2) throw new Error("Broken text stream");
      return {
        streamTextContent: () =>
          new ReadableStream({
            start(c) {
              c.enqueue({ items: [item("match match")] });
              c.close();
            },
          }),
      };
    },
  } as unknown as PDFDocumentProxy;
  const controller = new AbortController();
  const result = await searchDocument(
    doc,
    [2, 1, 0],
    "match",
    options,
    controller.signal,
    (n) => progress.push(n),
  );
  expect(seen).toEqual([3, 2, 1]);
  expect(progress).toEqual([1, 2, 3]);
  expect(result.matches.map((m) => m.page)).toEqual([2, 2, 0, 0]);
  expect(result.failures).toEqual([{ page: 1, message: "Broken text stream" }]);
  seen.length = 0;
  await expect(
    searchDocument(doc, [0, 1, 2], "match", options, controller.signal, () =>
      controller.abort(),
    ),
  ).rejects.toThrow();
  expect(seen).toEqual([1]);
});

test("canceling an active page search cancels its stream and admits no partial matches", async () => {
  const controller = new AbortController();
  let canceled = false;
  const doc = {
    getPermissions: async () => null,
    getPage: async () => ({
      streamTextContent: () =>
        new ReadableStream({
          start(c) {
            c.enqueue({ items: [item("match")] });
          },
          pull() {
            queueMicrotask(() => controller.abort());
          },
          cancel() {
            canceled = true;
          },
        }),
    }),
  } as unknown as PDFDocumentProxy;
  await expect(
    searchDocument(doc, [0], "match", options, controller.signal, () => {
      throw new Error("Partial page must not be reported complete");
    }),
  ).rejects.toThrow();
  expect(canceled).toBe(true);
});
