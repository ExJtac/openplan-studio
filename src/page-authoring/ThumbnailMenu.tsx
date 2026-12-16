import { useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { commandChord } from "../shell/shortcuts";

export type ThumbnailTarget = {
  page: number;
  x: number;
  y: number;
  anchor: HTMLButtonElement;
};

export default function ThumbnailMenu({
  target,
  count,
  canPaste,
  onCopy,
  onPaste,
  onAll,
  onDuplicate,
  onClose,
}: {
  target: ThumbnailTarget;
  count: number;
  canPaste: boolean;
  onCopy: () => void;
  onPaste: () => void;
  onAll: () => void;
  onDuplicate: () => void;
  onClose: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const menu = root.current!;
    const box = menu.getBoundingClientRect();
    menu.style.left =
      Math.max(4, Math.min(target.x, innerWidth - box.width - 6)) + "px";
    menu.style.top =
      Math.max(4, Math.min(target.y, innerHeight - box.height - 6)) + "px";
    menu.querySelector("button")?.focus({ preventScroll: true });
    const outside = (event: Event) => {
      if (!menu.contains(event.target as Node)) onClose();
    };
    window.addEventListener("pointerdown", outside, true);
    window.addEventListener("resize", onClose);
    window.addEventListener("blur", onClose);
    window.addEventListener("wheel", outside, true);
    return () => {
      window.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("blur", onClose);
      window.removeEventListener("wheel", outside, true);
    };
  }, [target, onClose]);
  const finish = (action?: () => void) => {
    onClose();
    target.anchor.focus({ preventScroll: true });
    action?.();
  };
  const items = [
    {
      label: count === 1 ? "Copy page" : `Copy ${count} pages`,
      run: onCopy,
      key: "C",
    },
    { label: "Paste pages…", run: onPaste, key: "V", disabled: !canPaste },
    { label: "Select all pages", run: onAll, key: "A" },
    {
      label: count === 1 ? "Duplicate page" : `Duplicate ${count} pages`,
      run: onDuplicate,
      key: "",
    },
  ];
  return createPortal(
    <div
      className="thumbnail-menu"
      role="menu"
      aria-label="Page actions"
      ref={root}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        const buttons = [
          ...e.currentTarget.querySelectorAll<HTMLButtonElement>(
            "button:enabled",
          ),
        ];
        const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const shortcut =
          (e.ctrlKey || e.metaKey) &&
          items.find((item) => item.key && item.key === e.key.toUpperCase());
        if (shortcut) {
          if (!shortcut.disabled) finish(shortcut.run);
        } else if (e.key === "Escape" || e.key === "Tab") finish();
        else if (e.key === "ArrowUp" || e.key === "ArrowDown")
          buttons[
            (i + (e.key === "ArrowDown" ? 1 : -1) + buttons.length) %
              buttons.length
          ].focus();
        else if (e.key === "Home" || e.key === "End")
          buttons[e.key === "Home" ? 0 : buttons.length - 1].focus();
        else {
          e.stopPropagation();
          return;
        }
        e.stopPropagation();
        e.preventDefault();
      }}
    >
      {items.map((item) => (
        <button
          key={item.label}
          role="menuitem"
          type="button"
          aria-label={item.label}
          disabled={item.disabled}
          onClick={() => finish(item.run)}
        >
          {item.label}
          {item.key && <span aria-hidden="true">{commandChord(item.key)}</span>}
        </button>
      ))}
    </div>,
    document.body,
  );
}
