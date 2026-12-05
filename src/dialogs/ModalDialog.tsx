import { useLayoutEffect, useRef, type ReactNode } from "react";
import "./modal-dialog.css";

function tabStops(dialog: HTMLDialogElement) {
  const controls = Array.from(
    dialog.querySelectorAll<HTMLElement>(
      "a[href], button, input, select, textarea, [tabindex]",
    ),
  ).filter(
    (element) =>
      element.tabIndex >= 0 &&
      !element.matches(":disabled") &&
      element.getClientRects().length > 0 &&
      getComputedStyle(element).visibility === "visible",
  );
  const checkedRadios = controls.filter(
    (element): element is HTMLInputElement =>
      element instanceof HTMLInputElement &&
      element.type === "radio" &&
      element.checked,
  );
  return controls.filter(
    (element) =>
      !(element instanceof HTMLInputElement) ||
      element.type !== "radio" ||
      element.checked ||
      !checkedRadios.some(
        (radio) => radio.form === element.form && radio.name === element.name,
      ),
  );
}

export default function ModalDialog({
  label,
  busy = false,
  onDismiss,
  children,
}: {
  label: string;
  busy?: boolean;
  onDismiss: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    dialog.querySelector<HTMLElement>("[data-modal-initial-focus]")?.focus();
    return () => dialog.close();
  }, []);

  useLayoutEffect(() => {
    const dialog = ref.current!;
    if (busy) dialog.focus({ preventScroll: true });
  }, [busy]);

  return (
    <dialog
      ref={ref}
      className="workspace-modal"
      role="dialog"
      aria-modal="true"
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onDismiss();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") event.stopPropagation();
        if (
          event.key !== "Tab" ||
          event.altKey ||
          event.ctrlKey ||
          event.metaKey
        )
          return;
        const dialog = event.currentTarget;
        const active = dialog.ownerDocument.activeElement;
        const stops = tabStops(dialog);
        const boundary = event.shiftKey ? stops[0] : stops.at(-1);
        // The native dialog already owns sequential focus within its contents.
        // Wrap the two edges before Chromium moves focus to browser chrome.
        if (active === boundary || active === dialog || !stops.length) {
          event.preventDefault();
          const next = event.shiftKey ? stops.at(-1) : stops[0];
          (next ?? dialog).focus();
        }
      }}
    >
      {children}
    </dialog>
  );
}
