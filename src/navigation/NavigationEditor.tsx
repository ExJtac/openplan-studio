import { useState } from "react";
import type { BookmarkInventory } from "../bookmarks";
import { pageNumber, type Project } from "../model";
import type { DestinationView, NavigationTarget, PageLink } from "./targets";
import type { EditedTarget, NavigationEdit } from "./authoring";

type Selection = { kind: "bookmark" | "link"; id: number | null };
export default function NavigationEditor({
  bookmarks,
  links,
  project,
  pages,
  page,
  captured,
  kind,
  rect,
  busy,
  onApply,
  onClose,
}: {
  bookmarks: BookmarkInventory;
  links: PageLink[];
  project: Project;
  pages: number[];
  page: number;
  captured: Extract<EditedTarget, { kind: "page" }>;
  kind: Selection["kind"];
  rect?: PageLink["rect"];
  busy: boolean;
  onApply: (edit: NavigationEdit) => Promise<void>;
  onClose: () => void;
}) {
  const [selection, setSelection] = useState<Selection>({
    kind,
    id: rect
      ? null
      : kind === "bookmark"
        ? (bookmarks.entries[0]?.id ?? null)
        : (links[0]?.id ?? null),
  });
  return (
    <div className="modal-backdrop">
      <section
        className="modal navigation-editor"
        role="dialog"
        aria-modal="true"
        aria-label="Edit PDF navigation"
      >
        <div className="modal-heading">
          <h2>Edit PDF navigation</h2>
          <button onClick={onClose} disabled={busy}>
            Close
          </button>
        </div>
        <p>
          Changes are undoable and saved in the working PDF. Original source
          files stay unchanged.
        </p>
        <div className="navigation-editor-tabs">
          <button
            disabled={busy}
            aria-pressed={selection.kind === "bookmark"}
            onClick={() =>
              setSelection({
                kind: "bookmark",
                id: bookmarks.entries[0]?.id ?? null,
              })
            }
          >
            Bookmarks
          </button>
          <button
            disabled={busy}
            aria-pressed={selection.kind === "link"}
            onClick={() =>
              setSelection({ kind: "link", id: links[0]?.id ?? null })
            }
          >
            Links on sheet {pageNumber(project, page)}
          </button>
        </div>
        <div className="navigation-editor-body">
          <aside aria-label="Navigation items">
            <button
              disabled={busy}
              onClick={() => setSelection({ ...selection, id: null })}
            >
              New {selection.kind}
            </button>
            {selection.kind === "bookmark"
              ? bookmarks.entries.map((item) => (
                  <button
                    key={item.id}
                    disabled={busy}
                    aria-pressed={selection.id === item.id}
                    style={{ paddingLeft: 10 + Math.min(8, item.depth) * 10 }}
                    onClick={() =>
                      setSelection({ kind: "bookmark", id: item.id })
                    }
                  >
                    {item.title || "Untitled bookmark"}
                  </button>
                ))
              : links.map((item) => (
                  <button
                    key={item.id}
                    disabled={busy}
                    aria-pressed={selection.id === item.id}
                    onClick={() => setSelection({ kind: "link", id: item.id })}
                  >
                    {item.label}
                  </button>
                ))}
            <small>
              Only links with supported visibility and geometry appear here.
            </small>
          </aside>
          <NavigationForm
            key={`${selection.kind}:${selection.id}`}
            {...{
              selection,
              bookmarks,
              links,
              project,
              pages,
              page,
              captured,
              rect,
              busy,
              onApply,
            }}
          />
        </div>
      </section>
    </div>
  );
}

function NavigationForm({
  selection,
  bookmarks,
  links,
  project,
  pages,
  page,
  captured,
  rect,
  busy,
  onApply,
}: {
  selection: Selection;
  bookmarks: BookmarkInventory;
  links: PageLink[];
  project: Project;
  pages: number[];
  page: number;
  captured: Extract<EditedTarget, { kind: "page" }>;
  rect?: PageLink["rect"];
  busy: boolean;
  onApply: (edit: NavigationEdit) => Promise<void>;
}) {
  const bookmark =
    selection.kind === "bookmark"
      ? bookmarks.entries.find((b) => b.id === selection.id)
      : undefined;
  const link =
    selection.kind === "link"
      ? links.find((l) => l.id === selection.id)
      : undefined;
  const existing = bookmark ?? link;
  const initialTarget =
    existing?.target.kind === "page" ? existing.target : captured;
  const [title, setTitle] = useState(
    bookmark?.title ??
      link?.label ??
      (selection.kind === "bookmark" ? "New bookmark" : "Drawing link"),
  );
  const [parent, setParent] = useState<number | null>(bookmark?.parent ?? null);
  const [position, setPosition] = useState(
    String(
      bookmark
        ? bookmarks.entries
            .filter((b) => b.parent === bookmark.parent)
            .findIndex((b) => b.id === bookmark.id) + 1
        : bookmarks.entries.filter((b) => b.parent === null).length + 1,
    ),
  );
  const [mode, setMode] = useState<"keep" | "page" | "group" | "uri">(
    existing ? "keep" : "page",
  );
  const [url, setUrl] = useState(
    existing?.target.kind === "uri" ? existing.target.url : "https://",
  );
  const [targetPage, setTargetPage] = useState(initialTarget.page);
  const [viewKind, setViewKind] = useState<DestinationView["kind"]>(
    initialTarget.view?.kind ?? "Fit",
  );
  const values = (view: DestinationView | null) =>
    Object.fromEntries(
      Object.entries(view ?? {})
        .filter(([key]) => key !== "kind")
        .map(([key, value]) => [key, value === null ? "" : String(value)]),
    );
  const [operands, setOperands] = useState<Record<string, string>>(
    values(initialTarget.view),
  );
  const [replaceRect, setReplaceRect] = useState(!existing);
  const [rectangle, setRectangle] = useState(
    (link?.rect ?? rect ?? [0, 0, 100, 50]).map(String),
  );
  const [deleting, setDeleting] = useState(false),
    [error, setError] = useState("");
  const descendants = new Set<number>(bookmark ? [bookmark.id] : []);
  for (const item of bookmarks.entries)
    if (item.parent !== null && descendants.has(item.parent))
      descendants.add(item.id);
  const siblings = bookmarks.entries.filter(
    (b) => b.parent === parent && b.id !== selection.id,
  );
  const fields =
    viewKind === "XYZ"
      ? ["left", "top", "zoom"]
      : viewKind === "FitH" || viewKind === "FitBH"
        ? ["top"]
        : viewKind === "FitV" || viewKind === "FitBV"
          ? ["left"]
          : viewKind === "FitR"
            ? ["left", "bottom", "right", "top"]
            : [];
  const submit = async (remove = false) => {
    setError("");
    try {
      if (remove && selection.id !== null)
        return await onApply(
          selection.kind === "bookmark"
            ? { kind: "delete-bookmark", id: selection.id }
            : { kind: "delete-link", id: selection.id, page },
        );
      let target: EditedTarget | undefined;
      if (mode === "uri") target = { kind: "uri", url };
      if (mode === "group") target = { kind: "group" };
      if (mode === "page") {
        const coordinates = Object.fromEntries(
          fields.map((field) => {
            const raw = operands[field]?.trim() ?? "";
            if (!raw && viewKind === "FitR")
              throw new Error("Enter every rectangle edge.");
            return [field, raw === "" ? null : Number(raw)];
          }),
        );
        target = {
          kind: "page",
          page: targetPage,
          view: { kind: viewKind, ...coordinates } as DestinationView,
        };
      }
      await onApply(
        selection.kind === "bookmark"
          ? {
              kind: "bookmark",
              id: selection.id,
              title,
              parent,
              position: Number(position) - 1,
              target,
            }
          : {
              kind: "link",
              id: selection.id,
              page,
              label: title,
              rect: replaceRect
                ? (rectangle.map(Number) as PageLink["rect"])
                : undefined,
              target,
            },
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const description = (target: NavigationTarget) =>
    target.kind === "page"
      ? `Sheet ${pageNumber(project, target.page)} · ${target.view?.kind ?? "page only"}`
      : target.kind === "group"
        ? "Bookmark group"
        : target.kind === "uri"
          ? target.url
          : target.reason;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <fieldset disabled={busy}>
        <legend>
          {existing ? "Edit" : "Create"} {selection.kind}
        </legend>
        <label>
          {selection.kind === "bookmark" ? "Bookmark title" : "Link label"}
          <input
            aria-label={
              selection.kind === "bookmark" ? "Bookmark title" : "Link label"
            }
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
        </label>
        {selection.kind === "bookmark" && (
          <div className="navigation-fields">
            <label>
              Parent bookmark
              <select
                value={parent ?? "root"}
                onChange={(e) => {
                  const next =
                    e.target.value === "root" ? null : Number(e.target.value);
                  setParent(next);
                  setPosition(
                    String(
                      bookmarks.entries.filter(
                        (b) => b.parent === next && b.id !== selection.id,
                      ).length + 1,
                    ),
                  );
                }}
              >
                <option value="root">Top level</option>
                {bookmarks.entries
                  .filter((b) => !descendants.has(b.id))
                  .map((b) => (
                    <option value={b.id} key={b.id}>
                      {"—".repeat(Math.min(8, b.depth))}
                      {b.title}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Sibling position
              <input
                type="number"
                min="1"
                max={siblings.length + 1}
                step="1"
                value={position}
                onChange={(e) => setPosition(e.target.value)}
                required
              />
            </label>
          </div>
        )}
        {existing && (
          <p>Existing destination: {description(existing.target)}</p>
        )}
        <label>
          Destination action
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as typeof mode)}
          >
            {existing && (
              <option value="keep">Keep existing destination / action</option>
            )}
            <option value="uri">External web / PDF URL</option>
            <option value="page">Local sheet destination</option>
            {selection.kind === "bookmark" && (
              <option value="group">Group without a destination</option>
            )}
          </select>
        </label>
        {mode === "uri" && (
          <label>
            External URL
            <input
              aria-label="External URL"
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              required
            />
            <small>
              HTTP/HTTPS links open in your default browser after confirmation.
              PDF URLs may include a #page= fragment.
            </small>
          </label>
        )}
        {mode === "page" && (
          <>
            <div className="navigation-fields">
              <label>
                Destination sheet
                <select
                  value={targetPage}
                  onChange={(e) => setTargetPage(Number(e.target.value))}
                >
                  {!pages.includes(targetPage) && (
                    <option value={targetPage}>
                      Excluded sheet — choose another
                    </option>
                  )}
                  {pages.map((p) => (
                    <option key={p} value={p}>
                      Sheet {pageNumber(project, p)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Destination view
                <select
                  value={viewKind}
                  onChange={(e) =>
                    setViewKind(e.target.value as DestinationView["kind"])
                  }
                >
                  {[
                    "XYZ",
                    "Fit",
                    "FitB",
                    "FitH",
                    "FitBH",
                    "FitV",
                    "FitBV",
                    "FitR",
                  ].map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <button
              type="button"
              onClick={() => {
                setTargetPage(captured.page);
                setViewKind(captured.view.kind);
                setOperands(values(captured.view));
              }}
            >
              Use captured view
            </button>
            <div className="navigation-fields">
              {fields.map((field) => (
                <label key={field}>
                  Destination {field}
                  <input
                    type="number"
                    step="any"
                    value={operands[field] ?? ""}
                    onChange={(e) =>
                      setOperands({ ...operands, [field]: e.target.value })
                    }
                  />
                </label>
              ))}
            </div>
            <small>
              Coordinates use PDF user space. XYZ zoom is a factor (2 = 200%);
              blank XYZ/width/height operands keep the current value. Replacing
              a destination removes its previous action and any additional
              actions.
            </small>
          </>
        )}
        {selection.kind === "link" && (
          <>
            {existing && (
              <label className="navigation-check">
                <input
                  type="checkbox"
                  checked={replaceRect}
                  onChange={(e) => setReplaceRect(e.target.checked)}
                />
                Replace hotspot with rectangle
              </label>
            )}
            <div className="navigation-fields">
              {["left", "bottom", "right", "top"].map((edge, i) => (
                <label key={edge}>
                  Hotspot {edge}
                  <input
                    type="number"
                    step="any"
                    disabled={!replaceRect}
                    required={replaceRect}
                    value={rectangle[i]}
                    onChange={(e) =>
                      setRectangle(
                        rectangle.map((v, j) => (i === j ? e.target.value : v)),
                      )
                    }
                  />
                </label>
              ))}
            </div>
            <small>
              Keeping the hotspot preserves existing quadrilaterals. Replacing
              it creates a rectangular hit area and discards its old appearance
              stream.
            </small>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        {deleting ? (
          <div className="navigation-delete">
            <p>
              {selection.kind === "bookmark"
                ? "Delete this bookmark and all its children?"
                : "Delete this link hotspot?"}{" "}
              Undo can restore it.
            </p>
            <button type="button" onClick={() => void submit(true)}>
              Confirm delete
            </button>
            <button type="button" onClick={() => setDeleting(false)}>
              Keep item
            </button>
          </div>
        ) : (
          <div className="navigation-actions">
            <button type="submit">Apply {selection.kind}</button>
            {existing && (
              <button type="button" onClick={() => setDeleting(true)}>
                Delete {selection.kind}…
              </button>
            )}
          </div>
        )}
      </fieldset>
    </form>
  );
}
