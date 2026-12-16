import { useState } from "react";
import type { Scale } from "../model";
import type { PasteScale, SheetClip } from "./sheet-clipboard";

export default function PastePagesDialog({
  clip,
  destination,
  position,
  busy,
  onCancel,
  onPaste,
}: {
  clip: SheetClip;
  destination?: Scale;
  position: number;
  busy: boolean;
  onCancel: () => void;
  onPaste: (mode: PasteScale, before: boolean) => void;
}) {
  const [mode, setMode] = useState<PasteScale>(
    destination ? "missing" : "keep",
  );
  const [before, setBefore] = useState(false);
  const count = clip.frames.length;
  const scaled = Object.keys(clip.edits.scales).length;
  return (
    <div className="modal-backdrop">
      <form
        role="dialog"
        aria-modal="true"
        aria-label="Paste pages"
        className="modal blank-sheets-modal"
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy) onPaste(mode, before);
        }}
      >
        <div className="modal-heading">
          <h2>Paste pages</h2>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label="Cancel page paste"
          >
            ×
          </button>
        </div>
        <p>
          {count} {count === 1 ? "page" : "pages"} from{" "}
          <strong>{clip.sourceName}</strong> · {clip.edits.markups.length}{" "}
          editable markups
        </p>
        <label>
          Insert
          <select
            aria-label="Insert pages"
            value={before ? "before" : "after"}
            onChange={(e) => setBefore(e.target.value === "before")}
            disabled={busy}
          >
            <option value="after">After sheet {position}</option>
            <option value="before">Before sheet {position}</option>
          </select>
        </label>
        {destination ? (
          <label>
            Drawing scale · {destination.label}
            <select
              aria-label="Pasted page scales"
              value={mode}
              onChange={(e) => setMode(e.target.value as PasteScale)}
              disabled={busy}
            >
              <option value="missing">
                Use destination scale on unscaled pages ({count - scaled})
              </option>
              <option value="all">
                Use destination scale on all pasted pages
              </option>
              <option value="keep">
                Keep original scales and leave unscaled pages unchanged
              </option>
            </select>
          </label>
        ) : (
          <p>
            The destination sheet has no scale. Copied pages will keep their
            original scales.
          </p>
        )}
        <p>
          Existing measurements and scale regions stay calibrated. Check a known
          dimension before measuring.
        </p>
        {clip.warnings.map((w) => (
          <p key={w}>{w}</p>
        ))}
        <div className="modal-actions">
          <button type="button" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy} autoFocus>
            Paste {count} {count === 1 ? "page" : "pages"}
          </button>
        </div>
      </form>
    </div>
  );
}
