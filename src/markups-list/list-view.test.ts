import { expect, test } from "vitest";
import { emptyProject, ratioScale, type Markup } from "../model";
import {
  cycleSort,
  defaultListView,
  listColumns,
  listViewKey,
  parseListView,
  readListView,
  sortMarkups,
  toggleColumn,
  writeListView,
  type ListView,
} from "./list-view";

const markup = (id: string, extra: Partial<Markup> = {}): Markup => ({
  id,
  page: 0,
  kind: "cloud",
  points: [
    { x: 10, y: 10 },
    { x: 50, y: 40 },
  ],
  color: "#d94841",
  width: 2,
  text: "",
  author: "Reviewer",
  status: "Open",
  layer: "General",
  created: "2026-12-01",
  depthMeters: 1,
  ...extra,
});
const length = (id: string, points: number, page = 0) =>
  markup(id, {
    kind: "length",
    page,
    points: [
      { x: 0, y: 0 },
      { x: points, y: 0 },
    ],
  });
const ids = (rows: Markup[]) => rows.map((m) => m.id).join("");

test("sorting is stable in both directions and leaves the project order alone", () => {
  const project = emptyProject("list.pdf");
  const rows = [
    markup("a", { author: "Kim" }),
    markup("b", { author: "ada" }),
    markup("c", { author: "Kim" }),
    markup("d", { author: "Bo" }),
  ];
  project.markups = rows;
  const by = (descending: boolean) =>
    ids(sortMarkups(project, rows, { column: "author", descending }));
  expect(by(false)).toBe("bdac");
  // Ties keep document order rather than reversing with the direction.
  expect(by(true)).toBe("acdb");
  expect(sortMarkups(project, rows, null)).toBe(rows);
  expect(ids(rows)).toBe("abcd");
  expect(ids(project.markups)).toBe("abcd");
});

test("rows without a value sort last, and numbers inside text sort naturally", () => {
  const project = emptyProject("list.pdf");
  const rows = [
    markup("a", { text: "Item 10" }),
    markup("b"),
    markup("c", { text: "item 2" }),
  ];
  for (const descending of [false, true])
    expect(
      ids(sortMarkups(project, rows, { column: "comment", descending })).at(-1),
    ).toBe("b");
  expect(
    ids(sortMarkups(project, rows, { column: "comment", descending: false })),
  ).toBe("cab");
});

test("measurements sort by numeric quantity within a unit, not by displayed text", () => {
  const project = emptyProject("list.pdf");
  project.scales[0] = ratioScale(72, "ft", 1);
  project.scales[1] = ratioScale(72, "m", 1);
  // 720 pt is 60 ft: its text "60 ft" would sort before "9 ft" as a string.
  const rows = [
    length("a", 720),
    markup("b"),
    length("c", 108),
    length("d", 72, 1),
    length("e", 36),
  ];
  expect(
    ids(
      sortMarkups(project, rows, { column: "measurement", descending: false }),
    ),
  ).toBe("ecadb");
  expect(
    ids(
      sortMarkups(project, rows, { column: "measurement", descending: true }),
    ),
  ).toBe("daceb");
});

test("page order follows the working sheet order", () => {
  const project = emptyProject("list.pdf");
  project.pageOrder = [2, 0, 1];
  const rows = [length("a", 10, 0), length("b", 10, 1), length("c", 10, 2)];
  expect(
    ids(sortMarkups(project, rows, { column: "page", descending: false })),
  ).toBe("cab");
});

test("header activation cycles ascending, descending and document order", () => {
  let view = cycleSort(defaultListView, "status");
  expect(view.sort).toEqual({ column: "status", descending: false });
  view = cycleSort(view, "status");
  expect(view.sort).toEqual({ column: "status", descending: true });
  expect(cycleSort(view, "layer").sort).toEqual({
    column: "layer",
    descending: false,
  });
  expect(cycleSort(view, "status").sort).toBeNull();
});

test("hiding a column clears a sort on it and the last column cannot be hidden", () => {
  const sorted: ListView = {
    hidden: [],
    sort: { column: "author", descending: true },
  };
  expect(toggleColumn(sorted, "author")).toEqual({
    hidden: ["author"],
    sort: null,
  });
  expect(toggleColumn(sorted, "layer").sort).toEqual(sorted.sort);
  expect(
    toggleColumn({ hidden: ["author"], sort: null }, "author").hidden,
  ).toEqual([]);
  const one: ListView = {
    hidden: listColumns.map((c) => c.id).filter((id) => id !== "page"),
    sort: null,
  };
  expect(toggleColumn(one, "page")).toBe(one);
});

test("stored views round-trip and malformed storage falls back to the default", () => {
  const store = new Map<string, string>();
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
  };
  expect(readListView(storage)).toEqual(defaultListView);
  const view: ListView = {
    hidden: ["layer", "comment"],
    sort: { column: "page", descending: true },
  };
  writeListView(storage, view);
  expect(readListView(storage)).toEqual({
    ...view,
    hidden: ["comment", "layer"],
  });
  for (const raw of [
    "{",
    "null",
    "[]",
    '{"hidden":"page"}',
    '{"hidden":["nope"],"sort":null}',
    JSON.stringify({ hidden: listColumns.map((c) => c.id), sort: null }),
  ])
    expect(parseListView(raw)).toEqual(defaultListView);
  expect(
    parseListView('{"hidden":[],"sort":{"column":"nope","descending":true}}'),
  ).toEqual({ hidden: [], sort: null });
  // Unavailable storage must not break the list.
  expect(
    readListView({
      getItem: () => {
        throw new Error("denied");
      },
    }),
  ).toEqual(defaultListView);
  expect(() =>
    writeListView(
      {
        setItem: () => {
          throw new Error("full");
        },
      },
      view,
    ),
  ).not.toThrow();
  expect(listViewKey).toBe("openplan.markups-list.v1");
});
