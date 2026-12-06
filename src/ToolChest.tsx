import type { ImageAssets } from "./image-markup/assets";
import type { RecentTools } from "./documents/ToolLibraryProvider";
import { useState } from "react";
import { MarkupShape } from "./MarkupShape";
import { pointBounds } from "./markup-editing";
import { markupGeometryPoints } from "./model";
import { visibleCustomCaptionAnchors } from "./viewing/measurement-captions";
import {
  cloneTool,
  libraryWithSets,
  drawingOnlyToolKind,
  type SavedTool,
  type ToolLibrary,
  type ToolSet,
} from "./tool-library";
function Preview({ tool, assets }: { tool: SavedTool; assets?: ImageAssets }) {
  const b = pointBounds(
    tool.markups.flatMap((m) => [
      ...markupGeometryPoints(m),
      ...visibleCustomCaptionAnchors(m),
    ]),
  );
  return (
    <svg
      aria-hidden="true"
      viewBox={`${b.left - 22} ${b.top - 22} ${Math.max(44, b.right - b.left + 44)} ${Math.max(44, b.bottom - b.top + 44)}`}
      className="tool-preview"
    >
      {tool.markups.map((m) => (
        <MarkupShape
          key={m.id}
          markup={m}
          projectPoint={(p) => p}
          imageAssets={assets}
        />
      ))}
    </svg>
  );
}
export default function ToolChest({
  library,
  error,
  recent,
  pending,
  repeat,
  busy,
  canSave,
  activeId,
  onChange,
  onSave,
  onUse,
  onRepeat,
  onClearRecent,
  onBaseline,
  onExport,
  onImport,
  onReset,
  onRecover,
  onError,
}: {
  library: ToolLibrary;
  error: string;
  recent: RecentTools;
  pending: boolean;
  repeat: boolean;
  busy: boolean;
  canSave: boolean;
  activeId?: string;
  onChange: (library: ToolLibrary) => void;
  onSave: (setId: string, name: string) => void;
  onUse: (tool: SavedTool, set: ToolSet, assets?: ImageAssets) => void;
  onRepeat: (repeat: boolean) => void;
  onClearRecent: () => void;
  onBaseline: (setId: string, source: "page" | "selection") => void;
  onImport: (file: File) => void;
  onExport: (name: string, content: string) => void;
  onReset: () => void;
  onRecover: () => void;
  onError: (error: unknown) => void;
}) {
  const [setId, setSetId] = useState(library.sets[0].id),
    [name, setName] = useState("");
  const set = library.sets.find((s) => s.id === setId) ?? library.sets[0];
  const attempt = (fn: () => void) => {
    try {
      fn();
    } catch (e) {
      onError(e);
    }
  };
  const update = (next: ToolSet, assets?: ImageAssets) =>
    onChange(
      libraryWithSets(
        library,
        library.sets.map((s) => (s.id === next.id ? next : s)),
        assets,
      ),
    );
  const reorder = (index: number, delta: number) => {
    const tools = [...set.tools];
    const next = index + delta;
    if (next < 0 || next >= tools.length) return;
    [tools[index], tools[next]] = [tools[next], tools[index]];
    update({ ...set, tools });
  };
  if (pending) return <p role="status">Loading tool library…</p>;
  return (
    <section className="tool-chest" aria-label="Tool library">
      <h3>Tool library</h3>
      <p>Saved on this device. Export a library to share or back it up.</p>
      {error && (
        <div role="alert">
          <p>{error} Existing storage has not been overwritten.</p>
          <button onClick={onRecover}>Download stored library</button>
          <button onClick={onReset}>Back up and reset library</button>
        </div>
      )}
      <fieldset disabled={busy || !!error}>
        <label>
          Tool set
          <select
            aria-label="Tool set"
            value={set.id}
            onChange={(e) => setSetId(e.target.value)}
          >
            {library.sets.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <div className="saved-tools">
          {set.tools.map((tool, i) => (
            <article
              key={tool.id}
              className={activeId === tool.id ? "active" : ""}
              data-testid="saved-tool"
            >
              <button
                className="use-tool"
                onClick={() => onUse(tool, set, library.imageAssets)}
                aria-label={`Use tool ${tool.name}`}
              >
                <Preview tool={tool} assets={library.imageAssets} />
                <span>
                  {library.sets[0].id === set.id && i < 9 ? `${i + 1}. ` : ""}
                  {tool.name}
                </span>
              </button>
              <select
                aria-label={`Mode for ${tool.name}`}
                value={tool.mode}
                onChange={(e) =>
                  attempt(() =>
                    update({
                      ...set,
                      tools: set.tools.map((t) =>
                        t.id === tool.id
                          ? { ...t, mode: e.target.value as SavedTool["mode"] }
                          : t,
                      ),
                    }),
                  )
                }
              >
                <option value="drawing">Saved drawing</option>
                <option
                  value="properties"
                  disabled={
                    tool.markups.length !== 1 ||
                    !!tool.markups[0].groupPath ||
                    drawingOnlyToolKind(tool.markups[0].kind)
                  }
                >
                  Appearance preset
                </option>
              </select>
              <div className="tool-actions">
                <button
                  disabled={!name.trim()}
                  onClick={() =>
                    attempt(() =>
                      update({
                        ...set,
                        tools: set.tools.map((t) =>
                          t.id === tool.id ? { ...t, name: name.trim() } : t,
                        ),
                      }),
                    )
                  }
                  aria-label={`Rename tool ${tool.name}`}
                >
                  Rename
                </button>
                <button
                  onClick={() =>
                    attempt(() =>
                      update({
                        ...set,
                        tools: [
                          ...set.tools,
                          { ...cloneTool(tool), name: `${tool.name} copy` },
                        ],
                      }),
                    )
                  }
                  aria-label={`Duplicate tool ${tool.name}`}
                >
                  Copy
                </button>
                <button
                  onClick={() =>
                    attempt(() =>
                      update({
                        ...set,
                        tools: set.tools.filter((t) => t.id !== tool.id),
                      }),
                    )
                  }
                  aria-label={`Delete tool ${tool.name}`}
                >
                  Delete
                </button>
                <button
                  disabled={i === 0}
                  onClick={() => attempt(() => reorder(i, -1))}
                  aria-label={`Move ${tool.name} up`}
                >
                  ↑
                </button>
                <button
                  disabled={i === set.tools.length - 1}
                  onClick={() => attempt(() => reorder(i, 1))}
                  aria-label={`Move ${tool.name} down`}
                >
                  ↓
                </button>
              </div>
              <label>
                Copy to set
                <select
                  aria-label={`Copy ${tool.name} to set`}
                  value=""
                  onChange={(e) =>
                    attempt(() => {
                      const target = library.sets.find(
                        (s) => s.id === e.target.value,
                      )!;
                      onChange({
                        ...library,
                        sets: library.sets.map((s) =>
                          s.id === target.id
                            ? { ...s, tools: [...s.tools, cloneTool(tool)] }
                            : s,
                        ),
                      });
                    })
                  }
                >
                  <option value="" disabled>
                    Choose set
                  </option>
                  {library.sets
                    .filter((s) => s.id !== set.id)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                </select>
              </label>
            </article>
          ))}
        </div>
        <label>
          Tool or set name
          <input
            aria-label="Tool or set name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Name your selection"
          />
        </label>
        <div className="tool-actions">
          <button
            disabled={!canSave || !name.trim()}
            onClick={() => onSave(set.id, name)}
          >
            Save selection as tool
          </button>
          <button
            disabled={!name.trim()}
            onClick={() =>
              attempt(() => {
                const next = {
                  id: crypto.randomUUID(),
                  name: name.trim(),
                  tools: [],
                  scaleEnabled: false,
                };
                onChange({ ...library, sets: [...library.sets, next] });
                setSetId(next.id);
                setName("");
              })
            }
          >
            New set
          </button>
          <button
            disabled={!name.trim()}
            onClick={() => attempt(() => update({ ...set, name: name.trim() }))}
          >
            Rename set
          </button>
          <button
            disabled={library.sets.length === 1}
            onClick={() =>
              attempt(() => {
                if (
                  window.confirm(
                    `Delete tool set “${set.name}” and its saved tools?`,
                  )
                )
                  onChange({
                    ...library,
                    sets: library.sets.filter((s) => s.id !== set.id),
                  });
              })
            }
          >
            Delete set
          </button>
        </div>
        <label className="check">
          <input
            type="checkbox"
            checked={repeat}
            onChange={(e) => onRepeat(e.target.checked)}
          />
          Repeat placement
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={set.scaleEnabled}
            disabled={!set.baseline}
            onChange={(e) =>
              attempt(() => update({ ...set, scaleEnabled: e.target.checked }))
            }
          />
          Match drawing scale
        </label>
        <small>
          {set.baseline
            ? `Baseline: ${set.baseline.label}`
            : "Original paper size; no set baseline."}
        </small>
        <div className="tool-actions">
          <button onClick={() => onBaseline(set.id, "page")}>
            Use page scale
          </button>
          <button
            disabled={!canSave}
            onClick={() => onBaseline(set.id, "selection")}
          >
            Use selection scale
          </button>
        </div>
        <small>
          Scaling applies to saved drawings. Measurements keep their recorded
          quantities.
        </small>
        {!set.tools.length && <p>Select markups and save your first tool.</p>}
        <div className="tool-actions">
          <button
            onClick={() =>
              onExport(
                `${set.name}.optools.json`,
                JSON.stringify(libraryWithSets(library, [set]), null, 2),
              )
            }
          >
            Export set
          </button>
          <button
            onClick={() =>
              onExport(
                "OpenPlan.optools.json",
                JSON.stringify(library, null, 2),
              )
            }
          >
            Export library
          </button>
        </div>
        <label>
          Import library
          <input
            aria-label="Import tool library"
            type="file"
            accept=".json,.optools"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) onImport(file);
            }}
          />
        </label>
        <h4>Recent tools</h4>
        <button disabled={!recent.tools.length} onClick={onClearRecent}>
          Clear recent tools
        </button>
        <small>
          Latest 20 placements in this session. Save a recent tool to keep it.
        </small>
        {recent.tools.map((tool) => (
          <article key={tool.id} data-testid="recent-tool">
            <button
              className="use-tool"
              onClick={() =>
                onUse(tool, { ...set, scaleEnabled: false }, recent.imageAssets)
              }
            >
              <Preview tool={tool} assets={recent.imageAssets} />
              <span>{tool.name}</span>
            </button>
            <button
              onClick={() =>
                attempt(() =>
                  update(
                    { ...set, tools: [...set.tools, cloneTool(tool)] },
                    recent.imageAssets,
                  ),
                )
              }
              aria-label={`Save recent ${tool.name}`}
            >
              Save to {set.name}
            </button>
          </article>
        ))}
      </fieldset>
    </section>
  );
}
