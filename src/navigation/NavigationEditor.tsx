import { useState } from "react";
import ModalDialog from "../dialogs/ModalDialog";
import {
  bookmarkBranch,
  type BookmarkInventory,
  type BookmarkStyle,
} from "../bookmarks";
import { pageNumber, type Project } from "../model";
import type { PageLink } from "./targets";
import type { EditedTarget, NavigationEdit } from "./authoring";

import BookmarkEditorList, {
  type BookmarkPlacement,
} from "./BookmarkEditorList";
import NamedDestinationForm from "./NamedDestinationForm";
import {
  describeTarget,
  PageDestinationFields,
  usePageDestination,
} from "./PageDestinationFields";

type ItemSelection = { kind: "bookmark" | "link"; id: number | null };
type Selection =
  ItemSelection | { kind: "named destination"; id: string | null };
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
  kind: ItemSelection["kind"];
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
  const [placement, setPlacement] = useState<BookmarkPlacement | null>(null);
  const [moveDraft, setMoveDraft] = useState(false);
  const destinations = bookmarks.destinations;
  const select = (item: Selection) => {
    if (selection.kind === item.kind && selection.id === item.id) return;
    setPlacement(null);
    setMoveDraft(false);
    setSelection(item);
  };
  const key = `${selection.kind}:${selection.id}`;
  return (
    <ModalDialog label="Edit PDF navigation" busy={busy} onDismiss={onClose}>
      <section className="modal navigation-editor">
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
              select({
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
            onClick={() => select({ kind: "link", id: links[0]?.id ?? null })}
          >
            Links on sheet {pageNumber(project, page)}
          </button>
          <button
            disabled={busy}
            aria-pressed={selection.kind === "named destination"}
            onClick={() =>
              select({
                kind: "named destination",
                id: destinations?.entries[0]?.id ?? null,
              })
            }
          >
            Named destinations
          </button>
        </div>
        {selection.kind === "named destination" && destinations?.error ? (
          <p role="alert">{destinations.error}</p>
        ) : (
          <div className="navigation-editor-body">
            <aside aria-label="Navigation items">
              <button
                disabled={busy}
                onClick={() => select({ ...selection, id: null })}
              >
                New {selection.kind}
              </button>
              {selection.kind === "bookmark" && (
                <BookmarkEditorList
                  entries={bookmarks.entries}
                  selected={selection.id}
                  complete={bookmarks.complete !== false}
                  busy={busy}
                  onSelect={(id) => select({ kind: "bookmark", id })}
                  onMove={(id, next) => {
                    setSelection({ kind: "bookmark", id });
                    setPlacement(next);
                    setMoveDraft(true);
                  }}
                />
              )}
              {selection.kind === "link" && (
                <>
                  {links.map((item) => (
                    <button
                      key={item.id}
                      disabled={busy}
                      aria-pressed={selection.id === item.id}
                      onClick={() => select({ kind: "link", id: item.id })}
                    >
                      {item.label}
                    </button>
                  ))}
                  <small>
                    Only links with supported visibility and geometry appear
                    here.
                  </small>
                </>
              )}
              {selection.kind === "named destination" &&
                destinations?.entries.map((item) => (
                  <button
                    key={item.id}
                    disabled={busy}
                    aria-pressed={selection.id === item.id}
                    onClick={() =>
                      select({ kind: "named destination", id: item.id })
                    }
                  >
                    <span>
                      {item.label}
                      <small>
                        {item.storage} · {describeTarget(project, item.target)}
                      </small>
                    </span>
                  </button>
                ))}
            </aside>
            {selection.kind === "named destination" ? (
              <NamedDestinationForm
                key={key}
                existing={destinations?.entries.find(
                  (item) => item.id === selection.id,
                )}
                {...{ project, pages, captured, busy, onApply }}
              />
            ) : (
              <NavigationForm
                key={key}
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
                  placement,
                  moveDraft,
                  onApply,
                }}
                onPlacement={setPlacement}
              />
            )}
          </div>
        )}
      </section>
    </ModalDialog>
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
  placement,
  moveDraft,
  onPlacement,
  onApply,
}: {
  selection: ItemSelection;
  bookmarks: BookmarkInventory;
  links: PageLink[];
  project: Project;
  pages: number[];
  page: number;
  captured: Extract<EditedTarget, { kind: "page" }>;
  rect?: PageLink["rect"];
  busy: boolean;
  placement: BookmarkPlacement | null;
  moveDraft: boolean;
  onPlacement: (placement: BookmarkPlacement) => void;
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
  const parent = placement ? placement.parent : (bookmark?.parent ?? null);
  const position =
    placement?.position ??
    String(
      bookmark
        ? bookmarks.entries
            .filter((entry) => entry.parent === bookmark.parent)
            .findIndex((entry) => entry.id === bookmark.id) + 1
        : bookmarks.entries.filter((entry) => entry.parent === null).length + 1,
    );
  const [mode, setMode] = useState<"keep" | "page" | "group" | "uri" | "named">(
    existing ? "keep" : "page",
  );
  const [bold, setBold] = useState(bookmark?.style?.bold ?? false);
  const [italic, setItalic] = useState(bookmark?.style?.italic ?? false);
  const originalColor = bookmark?.style?.color;
  const originalHex = originalColor
    ? "#" +
      originalColor
        .map((n) =>
          Math.round(n * 255)
            .toString(16)
            .padStart(2, "0"),
        )
        .join("")
    : "#000000";
  const [color, setColor] = useState(originalHex);
  const [useColor, setUseColor] = useState(!!originalColor);
  const availableNames = (bookmarks.destinations?.entries ?? []).filter(
    ({ target }) =>
      target.kind === "page" && target.view && pages.includes(target.page),
  );
  const [url, setUrl] = useState(
    existing?.target.kind === "uri" ? existing.target.url : "https://",
  );
  const destination = usePageDestination(initialTarget);
  const [namedId, setNamedId] = useState("");
  const [replaceRect, setReplaceRect] = useState(!existing);
  const [rectangle, setRectangle] = useState(
    (link?.rect ?? rect ?? [0, 0, 100, 50]).map(String),
  );
  const [deleting, setDeleting] = useState(false),
    [error, setError] = useState("");
  const descendants = bookmark
    ? bookmarkBranch(bookmarks.entries, bookmark.id)
    : new Set<number>();
  const siblings = bookmarks.entries.filter(
    (b) => b.parent === parent && b.id !== selection.id,
  );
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
      if (mode === "page") target = destination.getTarget();
      if (mode === "named") target = { kind: "named", id: namedId };
      if (selection.kind === "bookmark") {
        const style: Partial<BookmarkStyle> = {};
        if (bold !== (bookmark?.style?.bold ?? false)) style.bold = bold;
        if (italic !== (bookmark?.style?.italic ?? false))
          style.italic = italic;
        if (!useColor && originalColor) style.color = null;
        if (useColor && (!originalColor || color !== originalHex)) {
          const channel = (index: number) =>
            parseInt(color.slice(index, index + 2), 16) / 255;
          style.color = [channel(1), channel(3), channel(5)];
        }
        const styled = Object.keys(style).length > 0;
        const index = Number(position) - 1;
        if (
          bookmark &&
          placement &&
          title === bookmark.title &&
          !target &&
          !styled
        )
          await onApply({
            kind: "move-bookmark",
            id: bookmark.id,
            parent,
            position: index,
          });
        else
          await onApply({
            kind: "bookmark",
            id: selection.id,
            title,
            parent,
            position: index,
            target,
            style: styled ? style : undefined,
          });
      } else
        await onApply({
          kind: "link",
          id: selection.id,
          page,
          label: title,
          rect: replaceRect
            ? (rectangle.map(Number) as PageLink["rect"])
            : undefined,
          target,
        });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <fieldset
        disabled={
          busy ||
          (selection.kind === "bookmark" && bookmarks.complete === false)
        }
      >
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
            data-modal-initial-focus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required={!bookmark || title !== bookmark.title}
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
                  onPlacement({
                    parent: next,
                    position: String(
                      bookmarks.entries.filter(
                        (b) => b.parent === next && b.id !== selection.id,
                      ).length + 1,
                    ),
                  });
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
                onChange={(e) =>
                  onPlacement({ parent, position: e.target.value })
                }
                required
              />
            </label>
          </div>
        )}
        {selection.kind === "bookmark" && (
          <>
            {bookmarks.complete === false && (
              <p role="alert">
                Repair the incomplete bookmark hierarchy before editing it.
              </p>
            )}
            {moveDraft && (
              <p role="status">Bookmark move staged. Apply bookmark to save.</p>
            )}
            <div className="navigation-fields">
              <label className="navigation-check">
                <input
                  type="checkbox"
                  checked={bold}
                  onChange={(event) => setBold(event.target.checked)}
                />
                Bold
              </label>
              <label className="navigation-check">
                <input
                  type="checkbox"
                  checked={italic}
                  onChange={(event) => setItalic(event.target.checked)}
                />
                Italic
              </label>
              <label className="navigation-check">
                <input
                  type="checkbox"
                  checked={useColor}
                  onChange={(event) => setUseColor(event.target.checked)}
                />
                Custom bookmark color
              </label>
              {useColor && (
                <label>
                  Bookmark color
                  <input
                    type="color"
                    value={color}
                    onChange={(event) => setColor(event.target.value)}
                  />
                </label>
              )}
            </div>
          </>
        )}
        {existing && (
          <p>
            Existing destination: {describeTarget(project, existing.target)}
          </p>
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
            {availableNames.length > 0 && (
              <option value="named">Named destination</option>
            )}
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
            <PageDestinationFields
              draft={destination}
              {...{ pages, project, captured }}
            />
            {existing && (
              <small>
                Replacing the destination removes its previous action and any
                additional actions.
              </small>
            )}
          </>
        )}
        {mode === "named" && (
          <label>
            Named destination
            <select
              value={namedId}
              onChange={(e) => setNamedId(e.target.value)}
              required
            >
              <option value="">Choose a named destination</option>
              {availableNames.map((item) => (
                <option value={item.id} key={item.id}>
                  {item.label} · {item.storage}
                </option>
              ))}
            </select>
          </label>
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
            <button type="button" autoFocus onClick={() => setDeleting(false)}>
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
