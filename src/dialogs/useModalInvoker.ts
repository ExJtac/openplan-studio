import { useCallback, useLayoutEffect, useRef } from "react";

/** The session can outlast the dialog while an Apply action still locks the
 * invoker. Restore only while that session still owns an unclaimed focus. */
export function useModalInvoker({
  active,
  open,
  ready,
}: {
  active: boolean;
  open: boolean;
  ready: boolean;
}) {
  const invoker = useRef<HTMLElement | SVGElement | null>(null);

  useLayoutEffect(() => {
    const target = invoker.current;
    if (!target) return;
    if (!active || !target.isConnected) {
      invoker.current = null;
      return;
    }
    if (open) return;

    const owner = target.ownerDocument;
    const relinquish = () => {
      invoker.current = null;
    };
    if (
      owner.activeElement !== owner.body ||
      owner.querySelector('[role="dialog"]')
    ) {
      relinquish();
      return;
    }
    if (ready) {
      relinquish();
      if (!target.matches(":disabled")) target.focus({ preventScroll: true });
      return;
    }

    owner.addEventListener("focusin", relinquish, { once: true });
    return () => owner.removeEventListener("focusin", relinquish);
  }, [active, open, ready]);

  return useCallback(() => {
    const focused = document.activeElement;
    invoker.current =
      (focused instanceof HTMLElement || focused instanceof SVGElement) &&
      focused !== document.body
        ? focused
        : null;
  }, []);
}
