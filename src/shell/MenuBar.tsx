import { useEffect, useRef, useState } from "react";
import "./shell.css";

export type MenuItem =
  | "separator"
  | {
      label: string;
      shortcut?: string;
      disabled?: boolean;
      checked?: boolean;
      onSelect: () => void;
    };

export type MenuDefinition = { label: string; items: MenuItem[] };

function enabledIndexes(items: MenuItem[]) {
  return items.flatMap((item, index) =>
    item === "separator" || item.disabled ? [] : [index],
  );
}

/**
 * In-window menu bar. Commands stay owned by the caller; this component only
 * owns which menu is open and keyboard focus inside it.
 */
export function MenuBar({
  menus,
  children,
}: {
  menus: MenuDefinition[];
  children?: React.ReactNode;
}) {
  const [open, setOpen] = useState<number | null>(null);
  const [focused, setFocused] = useState<number | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const triggers = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    if (open === null) return;
    const close = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(null);
    };
    const blur = () => setOpen(null);
    window.addEventListener("pointerdown", close, true);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("pointerdown", close, true);
      window.removeEventListener("blur", blur);
    };
  }, [open]);

  const show = (index: number, focusFirst = false) => {
    setOpen(index);
    setFocused(
      focusFirst ? (enabledIndexes(menus[index].items)[0] ?? null) : null,
    );
  };
  const dismiss = (restoreFocus: boolean) => {
    const index = open;
    setOpen(null);
    setFocused(null);
    if (restoreFocus && index !== null) triggers.current[index]?.focus();
  };
  const choose = (item: MenuItem) => {
    if (item === "separator" || item.disabled) return;
    dismiss(false);
    item.onSelect();
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (open === null) return;
    const items = menus[open].items;
    const enabled = enabledIndexes(items);
    const position = focused === null ? -1 : enabled.indexOf(focused);
    const step = (delta: number) => {
      if (!enabled.length) return;
      const next =
        position < 0
          ? delta > 0
            ? 0
            : enabled.length - 1
          : (position + delta + enabled.length) % enabled.length;
      setFocused(enabled[next]);
    };
    const sibling = (delta: number) => {
      const next = (open + delta + menus.length) % menus.length;
      show(next, true);
      triggers.current[next]?.focus();
    };
    if (event.key === "Escape") dismiss(true);
    else if (event.key === "ArrowDown") step(1);
    else if (event.key === "ArrowUp") step(-1);
    else if (event.key === "ArrowRight") sibling(1);
    else if (event.key === "ArrowLeft") sibling(-1);
    else if (event.key === "Home") setFocused(enabled[0] ?? null);
    else if (event.key === "End") setFocused(enabled.at(-1) ?? null);
    else if (event.key === "Enter" || event.key === " ") {
      if (focused === null) return;
      choose(items[focused]);
    } else if (event.key === "Tab") {
      dismiss(false);
      return;
    } else return;
    // The editor listens on window; an open menu owns these keys.
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div className="menubar-row">
      <div
        ref={root}
        className="menubar"
        role="menubar"
        aria-label="Application menu"
        onKeyDown={onKeyDown}
      >
        {menus.map((menu, index) => (
          <div key={menu.label} className="menubar-entry">
            <button
              ref={(element) => {
                triggers.current[index] = element;
              }}
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={open === index}
              className={open === index ? "open" : ""}
              onClick={() => (open === index ? dismiss(false) : show(index))}
              onPointerEnter={() => {
                if (open !== null && open !== index) show(index);
              }}
              onKeyDown={(event) => {
                if (open === null && event.key === "ArrowDown") {
                  event.preventDefault();
                  event.stopPropagation();
                  show(index, true);
                }
              }}
            >
              {menu.label}
            </button>
            {open === index && (
              <div className="menu-popup" role="menu" aria-label={menu.label}>
                {menu.items.map((item, itemIndex) =>
                  item === "separator" ? (
                    <div
                      key={`separator-${itemIndex}`}
                      className="menu-separator"
                      role="separator"
                    />
                  ) : (
                    <button
                      key={item.label}
                      type="button"
                      role={
                        item.checked === undefined
                          ? "menuitem"
                          : "menuitemcheckbox"
                      }
                      aria-checked={item.checked}
                      aria-disabled={item.disabled || undefined}
                      tabIndex={-1}
                      className={
                        "menu-item" +
                        (focused === itemIndex ? " focused" : "") +
                        (item.disabled ? " disabled" : "")
                      }
                      onPointerEnter={() =>
                        setFocused(item.disabled ? null : itemIndex)
                      }
                      onClick={() => choose(item)}
                    >
                      <span className="menu-check">
                        {item.checked ? "✓" : ""}
                      </span>
                      <span className="menu-label">{item.label}</span>
                      {item.shortcut && (
                        <span className="menu-shortcut">{item.shortcut}</span>
                      )}
                    </button>
                  ),
                )}
              </div>
            )}
          </div>
        ))}
      </div>
      {children}
    </div>
  );
}
