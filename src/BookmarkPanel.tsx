import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import {
  bookmarkTextCSS,
  type BookmarkTarget,
  type BookmarkInventory,
} from "./bookmarks";
import { createRevisionPageResolver, pageNumber, type Project } from "./model";

export default function BookmarkPanel({
  inventory,
  error,
  project,
  page,
  onNavigate,
  onEdit,
  disabled,
}: {
  inventory: BookmarkInventory | null;
  error: string;
  project: Project;
  page: number;
  onNavigate: (target: BookmarkTarget) => void;
  onEdit: () => void;
  disabled: boolean;
}) {
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());
  useEffect(() => setCollapsed(new Set()), [inventory]);
  const entries = inventory?.entries ?? [];
  const resolveRevision = createRevisionPageResolver(project);
  const parents = new Set(entries.map((e) => e.parent));
  const hidden = new Set<number>();
  const rows = entries.filter((e) => {
    if (
      e.parent !== null &&
      (collapsed.has(e.parent) || hidden.has(e.parent))
    ) {
      hidden.add(e.id);
      return false;
    }
    return true;
  });
  return (
    <div className="bookmark-panel" aria-label="PDF bookmarks">
      <button onClick={onEdit} disabled={disabled || !inventory || !!error}>
        Edit bookmarks
      </button>
      {error ? (
        <p className="empty-side" role="alert">
          Bookmarks unavailable: {error}
        </p>
      ) : !inventory ? (
        <p className="empty-side" role="status">
          Reading bookmarks…
        </p>
      ) : (
        <>
          <p className="bookmark-hint">
            Bookmarks open their destination view. Back returns to the previous
            view.
          </p>
          {inventory.warnings.map((w) => (
            <p className="bookmark-warning" key={w}>
              {w}
            </p>
          ))}
          {!inventory.entries.length && (
            <p className="empty-side">This PDF has no readable bookmarks.</p>
          )}
          <ul className="bookmark-list">
            {rows.map((e) => {
              const target = e.target;
              const resolved =
                target.kind === "page" ? resolveRevision(target.page) : null;
              const included = target.kind === "uri" || resolved !== null;
              const description =
                target.kind === "page"
                  ? included
                    ? `Sheet ${pageNumber(project, resolved!)}`
                    : "Excluded sheet — restore in Organize sheets"
                  : target.kind === "uri"
                    ? target.url
                    : target.kind === "unavailable"
                      ? target.reason
                      : "Bookmark group";
              return (
                <li
                  key={e.id}
                  style={{ paddingLeft: Math.min(e.depth, 8) * 10 }}
                >
                  {parents.has(e.id) ? (
                    <button
                      className="bookmark-toggle"
                      aria-label={`${collapsed.has(e.id) ? "Expand" : "Collapse"} ${e.title}`}
                      aria-expanded={!collapsed.has(e.id)}
                      onClick={() =>
                        setCollapsed((previous) => {
                          const next = new Set(previous);
                          if (next.has(e.id)) next.delete(e.id);
                          else next.add(e.id);
                          return next;
                        })
                      }
                    >
                      {collapsed.has(e.id) ? (
                        <ChevronRight size={13} />
                      ) : (
                        <ChevronDown size={13} />
                      )}
                    </button>
                  ) : (
                    <span className="bookmark-spacer" />
                  )}
                  <button
                    className="bookmark-target"
                    aria-label={`Bookmark: ${e.title}`}
                    title={`${e.title} · ${description}`}
                    disabled={!included}
                    aria-current={
                      target.kind === "page" && resolved === page
                        ? "page"
                        : undefined
                    }
                    onClick={() => {
                      if (included) onNavigate(target);
                    }}
                  >
                    <span style={bookmarkTextCSS(e.style)}>
                      {e.title || "Untitled bookmark"}
                    </span>
                    <small>{description}</small>
                    {target.kind === "page" && target.warning && (
                      <small>{target.warning}</small>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
