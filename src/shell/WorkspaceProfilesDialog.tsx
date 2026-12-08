import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  createProfileStore,
  maximumProfileName,
  type WorkspaceLayout,
  type WorkspaceProfile,
} from "./workspace-profiles";

const store = createProfileStore(() => globalThis.localStorage);
/** The saved workspace profiles, shared by every open document. */
export const useWorkspaceProfiles = (): WorkspaceProfile[] =>
  useSyncExternalStore(store.subscribe, store.get);

/**
 * Saves the current layout under a name and applies or deletes saved ones.
 * The caller owns the live layout; this dialog owns only the saved list.
 */
export function WorkspaceProfilesDialog({
  current,
  onApply,
  onClose,
}: {
  current: WorkspaceLayout;
  onApply: (profile: WorkspaceProfile) => void;
  onClose: () => void;
}) {
  const profiles = useWorkspaceProfiles();
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [message, setMessage] = useState<{
    text: string;
    error: boolean;
  } | null>(null);
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    // showModal focuses the first control, which is Close.
    field.current?.focus();
    return () => element?.close();
  }, []);
  const save = () => {
    const result = store.save(name, current);
    if ("error" in result) {
      setMessage({ text: result.error, error: true });
      return;
    }
    setName("");
    setMessage(
      result.stored
        ? {
            text: `Profile “${result.name}” ${result.replaced ? "updated" : "saved"}.`,
            error: false,
          }
        : {
            text: `Profile “${result.name}” is kept for this session only: browser storage is unavailable.`,
            error: true,
          },
    );
  };
  return (
    <dialog
      ref={dialog}
      role="dialog"
      aria-label="Workspace profiles"
      className="shortcuts-dialog profiles-dialog"
      onClose={(event) => {
        // A development remount reopens the dialog before the first close
        // event arrives; only a dialog that is really closed reports it.
        if (!event.currentTarget.open) onClose();
      }}
    >
      <header>
        <b>Workspace profiles</b>
        <button onClick={onClose}>Close</button>
      </header>
      <div className="profiles-body">
        <p>
          A profile keeps which panels are open, where each one is docked, their
          sizes and the Markups list columns and sort order. Keyboard shortcuts
          are the same in every profile.
        </p>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <label>
            Profile name
            <input
              value={name}
              maxLength={maximumProfileName}
              ref={field}
              onChange={(event) => {
                setName(event.target.value);
                setMessage(null);
              }}
            />
          </label>
          <button type="submit">Save current layout</button>
        </form>
        {message && (
          <p
            className={message.error ? "profiles-error" : "profiles-note"}
            role={message.error ? "alert" : "status"}
          >
            {message.text}
          </p>
        )}
        {profiles.length ? (
          <ul aria-label="Saved profiles">
            {profiles.map((profile) => (
              <li key={profile.name}>
                <span>{profile.name}</span>
                <button
                  aria-label={`Apply ${profile.name}`}
                  onClick={() => {
                    onApply(profile);
                    onClose();
                  }}
                >
                  Apply
                </button>
                <button
                  aria-label={`Delete ${profile.name}`}
                  onClick={() => {
                    store.remove(profile.name);
                    setMessage({
                      text: `Profile “${profile.name}” deleted.`,
                      error: false,
                    });
                  }}
                >
                  Delete
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="profiles-empty">No saved profiles yet.</p>
        )}
      </div>
    </dialog>
  );
}
