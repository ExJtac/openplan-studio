import { useState } from "react";
import type { Project } from "../model";
import type { NavigationEdit } from "./authoring";
import type { NamedDestination } from "./named-destinations";
import {
  describeTarget,
  PageDestinationFields,
  usePageDestination,
} from "./PageDestinationFields";
import type { PageDestination } from "./targets";

export default function NamedDestinationForm({
  existing,
  project,
  pages,
  captured,
  busy,
  onApply,
}: {
  existing?: NamedDestination;
  project: Project;
  pages: number[];
  captured: PageDestination;
  busy: boolean;
  onApply: (edit: NavigationEdit) => Promise<void>;
}) {
  const [name, setName] = useState<string>();
  const [replace, setReplace] = useState(!existing);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const draft = usePageDestination(
    existing?.target.kind === "page" ? existing.target : captured,
  );
  const renaming = !!existing && name !== undefined && name !== existing.name;
  const apply = async (remove = false) => {
    setError("");
    try {
      await onApply(
        remove && existing
          ? { kind: "delete-named-destination", id: existing.id }
          : {
              kind: "named-destination",
              id: existing?.id ?? null,
              name,
              target: replace ? draft.getTarget() : undefined,
            },
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void apply();
      }}
    >
      <fieldset disabled={busy}>
        <legend>{existing ? "Edit" : "Create"} named destination</legend>
        <label>
          Destination name
          <input
            autoFocus
            data-modal-initial-focus
            required={!existing}
            value={name ?? existing?.name ?? ""}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        {existing && (
          <>
            <p>
              {describeTarget(project, existing.target)} · {existing.storage}
            </p>
            <label className="navigation-check">
              <input
                type="checkbox"
                checked={replace}
                onChange={(event) => setReplace(event.target.checked)}
              />
              Replace destination view
            </label>
          </>
        )}
        {replace && (
          <PageDestinationFields {...{ draft, pages, project, captured }} />
        )}
        {renaming && (
          <small>
            Renaming updates matching references in this PDF. Links from other
            files may still use the old name.
          </small>
        )}
        {error && <p role="alert">{error}</p>}
        {deleting ? (
          <div className="navigation-delete">
            <p>
              Delete this named destination? Bookmarks, links, and other named
              destinations that refer to it will remain in the PDF and become
              unresolved. Undo restores the definition.
            </p>
            <button type="button" onClick={() => void apply(true)}>
              Confirm delete
            </button>
            <button type="button" autoFocus onClick={() => setDeleting(false)}>
              Keep destination
            </button>
          </div>
        ) : (
          <div className="navigation-actions">
            <button
              type="submit"
              disabled={!!existing && !replace && !renaming}
            >
              Apply named destination
            </button>
            {existing && (
              <button type="button" onClick={() => setDeleting(true)}>
                Delete named destination…
              </button>
            )}
          </div>
        )}
      </fieldset>
    </form>
  );
}
