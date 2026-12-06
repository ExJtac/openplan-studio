import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
  type PointerEvent,
} from "react";

// The viewport owns gestures, including those starting over links, text or markups.
// Capturing them here keeps navigation out of document editing and undo history.
export function useHandNavigation({
  host,
  enabled,
  hand,
  page,
  zoomAt,
}: {
  host: RefObject<HTMLDivElement | null>;
  enabled: boolean;
  hand: boolean;
  page: number;
  zoomAt: (factor: number, x: number, y: number) => void;
}) {
  const [space, setSpace] = useState(false),
    [panning, setPanning] = useState(false);
  const [wheelMode, setWheelMode] = useState<"zoom" | "scroll">("zoom");
  const heldSpace = useRef(false);
  const gesture = useRef<{
    id: number;
    x: number;
    y: number;
    left: number;
    top: number;
  } | null>(null);
  const latest = useRef({ zoomAt, wheelMode });
  useLayoutEffect(() => {
    latest.current = { zoomAt, wheelMode };
  });
  const stop = () => {
    const current = gesture.current;
    gesture.current = null;
    if (current && host.current?.hasPointerCapture(current.id))
      host.current.releasePointerCapture(current.id);
    setPanning(false);
  };
  useEffect(() => {
    const element = host.current;
    if (!enabled || !element) return;
    const ownsSpace = (target: EventTarget | null) =>
      target instanceof Element &&
      !!target.closest(
        "button,[role=button],input,textarea,select,[contenteditable]",
      );
    const keyDown = (e: KeyboardEvent) => {
      if (
        !element.matches(":hover") ||
        e.code !== "Space" ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        ownsSpace(e.target) ||
        document.querySelector('[role="dialog"]')
      )
        return;
      e.preventDefault();
      heldSpace.current = true;
      setSpace(true);
    };
    const keyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        heldSpace.current = false;
        setSpace(false);
      }
    };
    const reset = () => {
      heldSpace.current = false;
      setSpace(false);
      stop();
    };
    const wheel = (e: WheelEvent) => {
      if (document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      if (gesture.current) return;
      const unit =
        e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? element.clientHeight : 1;
      const zoom =
        (latest.current.wheelMode === "zoom") !== (e.ctrlKey || e.metaKey);
      if (zoom)
        latest.current.zoomAt(
          Math.exp(-Math.max(-500, Math.min(500, e.deltaY * unit)) * 0.002),
          e.clientX,
          e.clientY,
        );
      else
        element.scrollBy(
          e.shiftKey ? e.deltaY * unit : e.deltaX * unit,
          e.shiftKey ? 0 : e.deltaY * unit,
        );
    };
    window.addEventListener("keydown", keyDown);
    window.addEventListener("keyup", keyUp);
    window.addEventListener("blur", reset);
    element.addEventListener("wheel", wheel, { passive: false });
    return () => {
      window.removeEventListener("keydown", keyDown);
      window.removeEventListener("keyup", keyUp);
      window.removeEventListener("blur", reset);
      element.removeEventListener("wheel", wheel);
      reset();
    };
  }, [enabled, host, page]);
  const consume = (e: PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };
  return {
    wheelMode,
    setWheelMode,
    className: panning ? "panning" : hand || space ? "hand-navigation" : "",
    onPointerDownCapture: (e: PointerEvent<HTMLDivElement>) => {
      if (
        !enabled ||
        gesture.current ||
        !(e.button === 1 || (e.button === 0 && (hand || heldSpace.current)))
      )
        return;
      consume(e);
      const element = e.currentTarget;
      gesture.current = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        left: element.scrollLeft,
        top: element.scrollTop,
      };
      element.setPointerCapture(e.pointerId);
      setPanning(true);
    },
    onPointerMoveCapture: (e: PointerEvent<HTMLDivElement>) => {
      const current = gesture.current;
      if (!current || current.id !== e.pointerId) return;
      consume(e);
      e.currentTarget.scrollTo(
        current.left + current.x - e.clientX,
        current.top + current.y - e.clientY,
      );
    },
    onPointerUpCapture: (e: PointerEvent<HTMLDivElement>) => {
      if (gesture.current?.id !== e.pointerId) return;
      consume(e);
      stop();
    },
    onPointerCancelCapture: (e: PointerEvent<HTMLDivElement>) => {
      if (gesture.current?.id !== e.pointerId) return;
      consume(e);
      stop();
    },
    onLostPointerCapture: () => {
      if (gesture.current) stop();
    },
    onAuxClick: (e: React.MouseEvent) => {
      if (e.button === 1) e.preventDefault();
    },
  };
}
