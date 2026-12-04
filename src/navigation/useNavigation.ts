import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import type { PDFDocumentProxy, PageViewport } from "pdfjs-dist";
import { createRevisionPageResolver, type Project } from "../model";
import type { DestinationView, NavigationTarget } from "./targets";
import { contentBounds } from "./content-bounds";
import {
  destinationLocation,
  minimumZoom,
  maximumZoom,
  type Box,
  type ViewLocation,
} from "./geometry";
export function useNavigation({
  doc,
  source,
  project,
  page,
  zoom,
  active,
  enabled,
  workspace,
  onPage,
  onZoom,
  onNotice,
  onError,
}: {
  doc: PDFDocumentProxy | null;
  source: Uint8Array | null;
  project: Project;
  page: number;
  zoom: number;
  active: boolean;
  enabled: boolean;
  workspace: RefObject<HTMLDivElement | null>;
  onPage: (page: number) => void;
  onZoom: (zoom: number) => void;
  onNotice: (message: string) => void;
  onError: (error: unknown) => void;
}) {
  const [version, setVersion] = useState(0),
    [loading, setLoading] = useState(false);
  const back = useRef<ViewLocation[]>([]),
    forward = useRef<ViewLocation[]>([]);
  const displayed = useRef<{
    view: PageViewport;
    page: number;
    zoom: number;
  } | null>(null);
  const lastScroll = useRef({ left: 0, top: 0 }),
    restore = useRef(true);
  const controller = useRef<AbortController | null>(null);
  const pending = useRef<
    | (ViewLocation & {
        center: boolean;
        anchor?: { x: number; y: number };
        fit?: {
          destination: DestinationView | null;
          previous: ViewLocation;
          content?: Box | null;
        };
      })
    | null
  >(null);
  const capture = (): ViewLocation => {
    const host = workspace.current,
      sheet = host?.querySelector<HTMLElement>(".sheet"),
      current = displayed.current;
    if (host && sheet && current) {
      const p = current.view.convertToPdfPoint(
        (host.scrollLeft - sheet.offsetLeft) / current.zoom,
        (host.scrollTop - sheet.offsetTop) / current.zoom,
      );
      return {
        page: current.page,
        zoom: current.zoom,
        point: { x: p[0], y: p[1] },
      };
    }
    return { page, zoom, point: { x: 0, y: 0 } };
  };
  useEffect(() => {
    back.current = [];
    forward.current = [];
    pending.current = null;
    controller.current?.abort();
    setLoading(false);
    setVersion((v) => v + 1);
  }, [source]);
  useEffect(() => () => controller.current?.abort(), [doc]);
  useLayoutEffect(() => {
    if (active) restore.current = true;
    else {
      controller.current?.abort();
      pending.current = null;
      setLoading(false);
    }
  }, [active]);
  useEffect(() => {
    if (!enabled) {
      controller.current?.abort();
      pending.current = null;
      setLoading(false);
    }
  }, [enabled]);
  const onViewError = useCallback(
    (error: unknown) => {
      controller.current?.abort();
      pending.current = null;
      displayed.current = null;
      setLoading(false);
      onError(error);
    },
    [onError],
  );
  const onScroll = () => {
    if (!restore.current && workspace.current)
      lastScroll.current = {
        left: workspace.current.scrollLeft,
        top: workspace.current.scrollTop,
      };
  };
  const onViewReady = useCallback(
    (view: PageViewport, shownPage: number, shownZoom: number) => {
      displayed.current = { view, page: shownPage, zoom: shownZoom };
      const host = workspace.current,
        sheet = host?.querySelector<HTMLElement>(".sheet");
      if (!host || !sheet) return;
      const target = pending.current;
      if (target && target.page === shownPage && target.zoom === shownZoom) {
        if (target.fit) {
          const position = destinationLocation(
            view,
            target.fit.destination,
            target.fit.previous,
            { width: host.clientWidth, height: host.clientHeight },
            target.fit.content,
          );
          target.point = position.point;
          target.center = position.center;
          if (Math.abs(position.zoom - shownZoom) > 1e-9) {
            target.zoom = position.zoom;
            onZoom(position.zoom);
            return;
          }
        }
        const [x, y] = view.convertToViewportPoint(
          target.point.x,
          target.point.y,
        );
        host.scrollTo(
          sheet.offsetLeft +
            x * shownZoom -
            (target.anchor?.x ?? (target.center ? host.clientWidth / 2 : 0)),
          sheet.offsetTop +
            y * shownZoom -
            (target.anchor?.y ?? (target.center ? host.clientHeight / 2 : 0)),
        );
        pending.current = null;
        setLoading(false);
        restore.current = false;
        lastScroll.current = { left: host.scrollLeft, top: host.scrollTop };
      } else if (!target && restore.current) {
        host.scrollTo(lastScroll.current.left, lastScroll.current.top);
        restore.current = false;
      }
    },
    [workspace, version, onZoom],
  );
  const navigate = async (
    target: NavigationTarget,
    history?: "back" | "forward",
  ) => {
    if (!doc || !active || !enabled) return;
    if (target.kind !== "page") {
      onNotice(
        target.kind === "unavailable"
          ? target.reason
          : "This link has no local destination.",
      );
      return;
    }
    const resolved = createRevisionPageResolver(project)(target.page);
    if (resolved === null) {
      onNotice(
        "The link targets an excluded sheet. Restore it in Organize sheets.",
      );
      return;
    }
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    pending.current = null;
    setLoading(true);
    const before = capture();
    const dest =
      resolved === target.page ? target.view : { kind: "Fit" as const };
    const commit = (
      location: ReturnType<typeof destinationLocation>,
      bounds?: Box | null,
    ) => {
      pending.current = {
        page: resolved,
        zoom: location.zoom,
        point: location.point,
        center: location.center,
        fit:
          history && resolved === target.page
            ? undefined
            : { destination: dest, previous: before, content: bounds },
      };
      onPage(resolved);
      onZoom(location.zoom);
      setVersion((v) => v + 1);
      onNotice(
        [
          resolved !== target.page
            ? "Opened the included revision; the previous sheet's view coordinates were not transferred."
            : target.warning,
          location.warning,
        ]
          .filter(Boolean)
          .join(" "),
      );
    };
    try {
      // A plain sheet jump must commit synchronously with its caller's selection.
      // The rendered viewport supplies the new sheet's origin in onViewReady.
      if (!history && target.view === null) {
        back.current.push(before);
        forward.current = [];
        commit({
          zoom: before.zoom,
          point: before.point,
          center: false,
          warning: "",
        });
        return;
      }
      const sheet = await doc.getPage(resolved + 1);
      current.signal.throwIfAborted();
      const view = sheet.getViewport({
        scale: 1,
        rotation: (sheet.rotate + (project.rotations[resolved] ?? 0)) % 360,
      });
      const bounds =
        dest && ["FitB", "FitBH", "FitBV"].includes(dest.kind)
          ? await contentBounds(sheet, current.signal)
          : undefined;
      current.signal.throwIfAborted();
      const host = workspace.current;
      if (!host) return;
      let location: ReturnType<typeof destinationLocation>;
      if (history) {
        const stack = history === "back" ? back.current : forward.current;
        const entry = stack.at(-1)!;
        location =
          resolved === target.page
            ? {
                zoom: entry.zoom,
                point: entry.point,
                center: false,
                warning: "",
              }
            : destinationLocation(view, { kind: "Fit" }, before, {
                width: host.clientWidth,
                height: host.clientHeight,
              });
        stack.pop();
        (history === "back" ? forward.current : back.current).push(before);
      } else {
        location = destinationLocation(
          view,
          dest,
          before,
          { width: host.clientWidth, height: host.clientHeight },
          bounds,
        );
        back.current.push(before);
        forward.current = [];
      }
      commit(location, bounds);
    } catch (error) {
      if (!current.signal.aborted) onError(error);
    } finally {
      if (controller.current === current) {
        controller.current = null;
        if (!pending.current) setLoading(false);
      }
    }
  };
  const move = (direction: "back" | "forward") => {
    const stack = direction === "back" ? back.current : forward.current,
      resolve = createRevisionPageResolver(project);
    while (stack.length && resolve(stack.at(-1)!.page) === null) stack.pop();
    const target = stack.at(-1);
    if (target)
      void navigate({ kind: "page", page: target.page, view: null }, direction);
    else setVersion((v) => v + 1);
  };
  useLayoutEffect(() => {
    if (!active || !enabled) return;
    const key = (event: KeyboardEvent) => {
      if (
        !event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        loading ||
        document.querySelector('[role="dialog"]') ||
        document.activeElement?.closest(
          "input,textarea,select,[contenteditable]",
        )
      )
        return;
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        move(event.key === "ArrowLeft" ? "back" : "forward");
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  return {
    navigate,
    zoomAt: (factor: number, clientX: number, clientY: number) => {
      const host = workspace.current,
        current = displayed.current;
      const sheet = host?.querySelector<HTMLElement>(".sheet");
      if (
        !enabled ||
        !active ||
        !host ||
        !sheet ||
        !current ||
        current.page !== page
      )
        return;
      // Use committed geometry for the cursor's PDF point; accumulate wheel events
      // against the pending zoom until React commits the new sheet dimensions.
      const rect = sheet.getBoundingClientRect(),
        frame = host.getBoundingClientRect();
      const [x, y] = current.view.convertToPdfPoint(
        (clientX - rect.left) / current.zoom,
        (clientY - rect.top) / current.zoom,
      );
      const next = Math.max(
        minimumZoom,
        Math.min(
          maximumZoom,
          (pending.current?.anchor ? pending.current.zoom : current.zoom) *
            factor,
        ),
      );
      controller.current?.abort();
      pending.current = {
        page,
        zoom: next,
        point: { x, y },
        center: false,
        anchor: {
          x: clientX - frame.left - host.clientLeft,
          y: clientY - frame.top - host.clientTop,
        },
      };
      setLoading(false);
      onZoom(next);
      setVersion((v) => v + 1);
    },
    captureTarget: () => {
      const current = capture();
      return {
        kind: "page" as const,
        page: current.page,
        view: {
          kind: "XYZ" as const,
          left: current.point.x,
          top: current.point.y,
          zoom: current.zoom,
        },
      };
    },
    goPage: (page: number) => void navigate({ kind: "page", page, view: null }),
    back: () => move("back"),
    forward: () => move("forward"),
    canBack: back.current.length > 0,
    canForward: forward.current.length > 0,
    loading,
    onViewReady,
    onViewError,
    onScroll,
  };
}
