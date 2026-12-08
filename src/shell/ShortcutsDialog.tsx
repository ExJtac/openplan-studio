import { useEffect, useRef } from "react";
import type { ShortcutGroup } from "./shortcuts";

export function ShortcutsDialog({
  groups,
  onClose,
}: {
  groups: ShortcutGroup[];
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      role="dialog"
      aria-label="Keyboard shortcuts"
      className="shortcuts-dialog"
      onClose={onClose}
    >
      <header>
        <b>Keyboard shortcuts</b>
        <button onClick={onClose}>Close</button>
      </header>
      <div className="shortcut-groups">
        {groups.map((group) => (
          <section key={group.title}>
            <h3>{group.title}</h3>
            <dl>
              {group.rows.map(([name, chord]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>
                    <kbd>{chord}</kbd>
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </dialog>
  );
}
