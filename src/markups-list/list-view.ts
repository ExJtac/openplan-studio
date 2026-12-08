import { boxedTextLabel, isBoxedTextKind } from "../callout/markup";
import {
  label,
  measurement,
  measurementKinds,
  pageNumber,
  type Markup,
  type Project,
} from "../model";

/** Columns of the Markups list, in display order. */
export const listColumns = [
  { id: "subject", title: "TYPE / SUBJECT", name: "Type / subject" },
  { id: "page", title: "PAGE", name: "Page" },
  { id: "measurement", title: "MEASUREMENT", name: "Measurement" },
  { id: "comment", title: "COMMENT", name: "Comment" },
  { id: "author", title: "AUTHOR", name: "Author" },
  { id: "date", title: "DATE", name: "Date" },
  { id: "status", title: "STATUS", name: "Status" },
  { id: "layer", title: "LAYER", name: "Layer" },
] as const;
export type ListColumn = (typeof listColumns)[number]["id"];
export type ListSort = { column: ListColumn; descending: boolean };
/**
 * How the Markups list is presented. This is workspace view state: it is never
 * part of a project, a document session or editing undo.
 */
export type ListView = { hidden: ListColumn[]; sort: ListSort | null };

export const listViewKey = "openplan.markups-list.v1";
export const defaultListView: ListView = { hidden: ["date"], sort: null };
const columnIds = new Set<string>(listColumns.map((c) => c.id));
const isColumn = (value: unknown): value is ListColumn =>
  typeof value === "string" && columnIds.has(value);

/** A well-formed view with known columns, or null. */
export function listViewFrom(value: unknown): ListView | null {
  if (!value || typeof value !== "object") return null;
  const { hidden, sort } = value as { hidden?: unknown; sort?: unknown };
  if (!Array.isArray(hidden) || !hidden.every(isColumn)) return null;
  const unique = listColumns
    .map((c) => c.id)
    .filter((id) => hidden.includes(id));
  // A list with no columns cannot be read or restored from its own header.
  if (unique.length === listColumns.length) return null;
  const s = sort as { column?: unknown; descending?: unknown } | null;
  return {
    hidden: unique,
    sort:
      s && isColumn(s.column) && typeof s.descending === "boolean"
        ? { column: s.column, descending: s.descending }
        : null,
  };
}

/** Accepts only a well-formed stored view; anything else yields the default. */
export function parseListView(raw: string | null): ListView {
  if (!raw) return defaultListView;
  try {
    return listViewFrom(JSON.parse(raw)) ?? defaultListView;
  } catch {
    return defaultListView;
  }
}
export function readListView(storage: Pick<Storage, "getItem">): ListView {
  try {
    return parseListView(storage.getItem(listViewKey));
  } catch {
    return defaultListView;
  }
}
/** Storage failures leave the in-memory view usable for this session. */
export function writeListView(
  storage: Pick<Storage, "setItem">,
  view: ListView,
) {
  try {
    storage.setItem(listViewKey, JSON.stringify(view));
  } catch {
    // Private browsing or a full quota must not break the list.
  }
}

export function toggleColumn(view: ListView, column: ListColumn): ListView {
  const hidden = view.hidden.includes(column)
    ? view.hidden.filter((id) => id !== column)
    : [...view.hidden, column];
  if (hidden.length === listColumns.length) return view;
  return {
    hidden,
    // A hidden column cannot explain the order it imposes.
    sort: view.sort && hidden.includes(view.sort.column) ? null : view.sort,
  };
}
/** Header activation cycles ascending, descending, then document order. */
export function cycleSort(view: ListView, column: ListColumn): ListView {
  const current = view.sort?.column === column ? view.sort : null;
  return {
    ...view,
    sort: !current
      ? { column, descending: false }
      : current.descending
        ? null
        : { column, descending: true },
  };
}

export function markupTypeLabel(m: Markup): string {
  return (
    m.subject ||
    (m.kind === "wall-area"
      ? "Wall area"
      : m.kind === "arc"
        ? "Arc"
        : isBoxedTextKind(m.kind)
          ? boxedTextLabel[m.kind]
          : m.kind)
  );
}
export function measurementText(project: Project, m: Markup): string {
  return measurementKinds.has(m.kind) ? label(m, project.scales[m.page]) : "—";
}

type Key = string | number | [string, number] | null;
function sortKey(project: Project, m: Markup, column: ListColumn): Key {
  switch (column) {
    case "subject":
      return markupTypeLabel(m);
    case "page":
      return pageNumber(project, m.page);
    case "measurement": {
      // Quantities are compared within a unit; rounding for display is ignored.
      const quantity = measurementKinds.has(m.kind)
        ? measurement(m, project.scales[m.page])
        : null;
      return quantity ? [quantity.unit, quantity.value] : null;
    }
    case "comment":
      return m.text || null;
    case "author":
      return m.author || null;
    case "date":
      return m.created || null;
    case "status":
      return m.status;
    case "layer":
      return m.layer;
  }
}
const text = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});
function compare(a: Exclude<Key, null>, b: Exclude<Key, null>): number {
  if (Array.isArray(a) && Array.isArray(b))
    return text.compare(a[0], b[0]) || a[1] - b[1];
  if (typeof a === "number" && typeof b === "number") return a - b;
  return text.compare(String(a), String(b));
}
/**
 * Orders rows for display without changing the project. Rows that tie keep
 * their document order in both directions, and rows without a value for the
 * sorted column always come last.
 */
export function sortMarkups(
  project: Project,
  rows: Markup[],
  sort: ListSort | null,
): Markup[] {
  if (!sort) return rows;
  const direction = sort.descending ? -1 : 1;
  return rows
    .map((markup, index) => ({
      markup,
      index,
      key: sortKey(project, markup, sort.column),
    }))
    .sort((a, b) =>
      a.key === null || b.key === null
        ? Number(a.key === null) - Number(b.key === null) || a.index - b.index
        : direction * compare(a.key, b.key) || a.index - b.index,
    )
    .map((row) => row.markup);
}
