import { useState, type DragEvent } from "react";
import { bookmarkBranch, bookmarkTextCSS, type Bookmark } from "../bookmarks";

export type BookmarkPlacement = {
  parent: number | null;
  position: string;
};
type DropZone = "before" | "inside" | "after";
const dropOutline: Record<DropZone, string> = {
  before: "inset 0 2px #16729b",
  inside: "inset 0 0 0 2px #16729b",
  after: "inset 0 -2px #16729b",
};

export default function BookmarkEditorList({
  entries,
  selected,
  busy,
  complete,
  onSelect,
  onMove,
}: {
  entries: Bookmark[];
  selected: number | null;
  busy: boolean;
  complete: boolean;
  onSelect: (id: number) => void;
  onMove: (id: number, placement: BookmarkPlacement) => void;
}) {
  const [drag, setDrag] = useState<{ id: number; branch: Set<number> } | null>(
    null,
  );
  const [drop, setDrop] = useState<{ id: number; zone: DropZone } | null>(null);
  const canDrag = complete && !busy;
  const clear = () => {
    setDrag(null);
    setDrop(null);
  };
  const zoneAt = (event: DragEvent<HTMLButtonElement>): DropZone => {
    const row = event.currentTarget.getBoundingClientRect();
    const y = (event.clientY - row.top) / row.height;
    return y < 0.25 ? "before" : y > 0.75 ? "after" : "inside";
  };

  return (
    <>
      {entries.map((item) => (
        <button
          key={item.id}
          type="button"
          draggable={canDrag}
          disabled={busy}
          aria-pressed={selected === item.id}
          style={{
            paddingLeft: 10 + Math.min(8, item.depth) * 10,
            cursor: canDrag ? "grab" : undefined,
            boxShadow:
              drop?.id === item.id ? dropOutline[drop.zone] : undefined,
          }}
          onClick={() => onSelect(item.id)}
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData(
              "application/x-openplan-bookmark",
              String(item.id),
            );
            setDrag({ id: item.id, branch: bookmarkBranch(entries, item.id) });
          }}
          onDragEnd={clear}
          onDragOver={(event) => {
            if (!canDrag || !drag || drag.branch.has(item.id)) {
              if (drop) setDrop(null);
              return;
            }
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
            const zone = zoneAt(event);
            if (drop?.id !== item.id || drop.zone !== zone)
              setDrop({ id: item.id, zone });
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node))
              setDrop(null);
          }}
          onDrop={(event) => {
            if (
              !canDrag ||
              !drag ||
              drag.branch.has(item.id) ||
              event.dataTransfer.getData("application/x-openplan-bookmark") !==
                String(drag.id)
            )
              return;
            event.preventDefault();
            const zone = zoneAt(event);
            const parent = zone === "inside" ? item.id : item.parent;
            const siblings = entries.filter(
              (entry) => entry.parent === parent && entry.id !== drag.id,
            );
            const position =
              zone === "inside"
                ? siblings.length + 1
                : siblings.findIndex((entry) => entry.id === item.id) +
                  (zone === "after" ? 2 : 1);
            onMove(drag.id, { parent, position: String(position) });
            clear();
          }}
        >
          <span style={bookmarkTextCSS(item.style)}>
            {item.title || "Untitled bookmark"}
          </span>
        </button>
      ))}
      {entries.length > 0 && canDrag && (
        <small>
          Drag above, below, or onto a bookmark. Apply to save the move.
        </small>
      )}
    </>
  );
}
