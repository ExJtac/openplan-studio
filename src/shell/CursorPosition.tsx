import { useEffect, useState, type RefObject } from "react";

/**
 * Status-bar pointer readout in physical paper inches from the sheet's
 * top-left corner. It owns its own state so pointer movement never re-renders
 * the editor.
 */
export function CursorPosition({
  target,
  paper,
}: {
  target: RefObject<HTMLElement | null>;
  /** Scale-1 paper size in points, after crop and rotation. */
  paper?: { width: number; height: number };
}) {
  const [position, setPosition] = useState<{ x: number; y: number } | null>(
    null,
  );
  const width = paper?.width,
    height = paper?.height;
  useEffect(() => {
    const element = target.current;
    if (!element || !width || !height) {
      setPosition(null);
      return;
    }
    let frame = 0;
    const move = (event: PointerEvent) => {
      const { clientX, clientY } = event;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const box = element.querySelector(".sheet")?.getBoundingClientRect();
        if (
          !box ||
          !box.width ||
          !box.height ||
          clientX < box.left ||
          clientX > box.right ||
          clientY < box.top ||
          clientY > box.bottom
        ) {
          setPosition(null);
          return;
        }
        setPosition({
          x: (((clientX - box.left) / box.width) * width) / 72,
          y: (((clientY - box.top) / box.height) * height) / 72,
        });
      });
    };
    const leave = () => {
      cancelAnimationFrame(frame);
      setPosition(null);
    };
    element.addEventListener("pointermove", move);
    element.addEventListener("pointerleave", leave);
    return () => {
      cancelAnimationFrame(frame);
      element.removeEventListener("pointermove", move);
      element.removeEventListener("pointerleave", leave);
    };
  }, [target, width, height]);
  return (
    <span
      className="status-cell status-cursor"
      title="Cursor position on paper"
    >
      {position
        ? `(${position.x.toFixed(2)}, ${position.y.toFixed(2)}) in`
        : "(—, —)"}
    </span>
  );
}
