import { useEffect, useState } from "react";
import { PDFDocument } from "pdf-lib";
import { ChevronDown, ChevronRight } from "lucide-react";
import { readBookmarks, type BookmarkInventory } from "./bookmarks";
import { createRevisionPageResolver, pageNumber, type Project } from "./model";

export default function BookmarkPanel({
  bytes,
  project,
  page,
  onNavigate,
}: {
  bytes: Uint8Array;
  project: Project;
  page: number;
  onNavigate: (page: number) => void;
}) {
  const [loaded, setLoaded] = useState<{
    source: Uint8Array;
    inventory: BookmarkInventory;
  } | null>(null);
  const [error, setError] = useState("");
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());
  useEffect(() => {
    let cancelled = false;
    setLoaded(null);
    setError("");
    setCollapsed(new Set());
    void PDFDocument.load(bytes)
      .then((pdf) => {
        const inventory = readBookmarks(pdf);
        if (!cancelled) setLoaded({ source: bytes, inventory });
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [bytes]);
  const inventory = loaded?.source === bytes ? loaded.inventory : null;
  if (error)
    return (
      <p className="empty-side" role="alert">
        Bookmarks unavailable: {error}
      </p>
    );
  if (!inventory)
    return (
      <p className="empty-side" role="status">
        Reading bookmarks…
      </p>
    );
  const resolveRevision = createRevisionPageResolver(project);
  const parents = new Set(inventory.entries.map((e) => e.parent));
  const hidden = new Set<number>();
  const rows = inventory.entries.filter((e) => {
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
      <p className="bookmark-hint">Bookmarks open their target sheet.</p>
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
          const included = resolved !== null;
          const description =
            target.kind === "page"
              ? included
                ? `Sheet ${pageNumber(project, resolved!)}`
                : "Excluded sheet — restore in Organize sheets"
              : target.kind === "unavailable"
                ? target.reason
                : "Bookmark group";
          return (
            <li key={e.id} style={{ paddingLeft: Math.min(e.depth, 8) * 10 }}>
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
                  if (target.kind === "page" && included) onNavigate(resolved!);
                }}
              >
                <span>{e.title || "Untitled bookmark"}</span>
                <small>{description}</small>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
