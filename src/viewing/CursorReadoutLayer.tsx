import { useLayoutEffect, useRef, useState } from "react";
import type { CursorReadout } from "./live-readout";

/** Gap in CSS pixels between the pointer and the readout; mirrored in CSS. */
const gap = 16;

/**
 * Draws the pointer-side readout over a sheet. `x` and `y` are CSS pixels from
 * the sheet's top-left corner.
 *
 * The clipped layer keeps the readout from adding scrollable overflow, which
 * would change the fitted sheet. The readout turns inward when it would leave
 * the sheet or the visible part of the scroll area. The fixed Live measurement
 * output already announces these values to assistive technology.
 */
export default function CursorReadoutLayer({
  readout,
  x,
  y,
}: {
  readout: CursorReadout;
  x: number;
  y: number;
}) {
  const box = useRef<HTMLDListElement>(null);
  const [flip, setFlip] = useState({ x: false, y: false });
  // Measured from the unflipped position, so the result cannot oscillate.
  useLayoutEffect(() => {
    const element = box.current,
      layer = element?.parentElement;
    if (!element || !layer) return;
    const sheet = layer.getBoundingClientRect(),
      host = layer.closest(".viewport"),
      visible = host?.getBoundingClientRect();
    const right = Math.min(
        sheet.right,
        visible ? visible.left + host!.clientWidth : Infinity,
      ),
      bottom = Math.min(
        sheet.bottom,
        visible ? visible.top + host!.clientHeight : Infinity,
      );
    const next = {
      x: sheet.left + x + gap + element.offsetWidth > right,
      y: sheet.top + y + gap + element.offsetHeight > bottom,
    };
    setFlip((current) =>
      current.x === next.x && current.y === next.y ? current : next,
    );
  });
  return (
    <div className="cursor-readout-layer" aria-hidden="true">
      <dl
        ref={box}
        className="cursor-readout"
        data-testid="cursor-readout"
        data-flip-x={flip.x || undefined}
        data-flip-y={flip.y || undefined}
        style={{ left: x, top: y }}
      >
        {readout.lines.map((line) => (
          <div key={line.name}>
            <dt>{line.name}</dt>
            <dd>{line.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
