import type { SearchHighlights } from "./pdf-search";
import { selectionQuads } from "./text-selection";
import type { Point } from "./model";
import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from "react";
import {
  TextLayer,
  PermissionFlag,
  normalizeUnicode,
  type PDFDocumentProxy,
  type PDFPageProxy,
  type PageViewport,
} from "pdfjs-dist";

export interface TextSelectionState {
  ready: boolean;
  copyAllowed: boolean;
  annotateAllowed: boolean;
  selected: number;
  message: string;
}
export interface PDFTextSelection {
  selectAll(): void;
  clear(): void;
  text(): string;
  annotation(): { points: Point[]; text: string };
}
export const loadingText: TextSelectionState = {
  ready: false,
  copyAllowed: false,
  annotateAllowed: false,
  selected: 0,
  message: "Loading PDF text…",
};

/** Owns only this rendered page's DOM selection and cancellable PDF.js layout. */
export default function PDFTextLayer({
  doc,
  page,
  viewport,
  selectionRef,
  onState,
  selectable = true,
  highlights = null,
}: {
  doc: PDFDocumentProxy;
  page: number;
  viewport: PageViewport;
  selectionRef: Ref<PDFTextSelection>;
  onState: (state: TextSelectionState) => void;
  selectable?: boolean;
  highlights?: SearchHighlights | null;
}) {
  const root = useRef<HTMLDivElement>(null);
  const state = useRef(loadingText);
  const [renderedLayer, setRenderedLayer] = useState<TextLayer | null>(null);
  const [highlightMessage, setHighlightMessage] = useState("");
  const searchRequested = !!highlights;
  const ownedSelection = () => {
    const selection = window.getSelection();
    return root.current &&
      selection?.anchorNode &&
      selection.focusNode &&
      root.current.contains(selection.anchorNode) &&
      root.current.contains(selection.focusNode)
      ? selection
      : null;
  };
  const selectedText = () =>
    state.current.ready && selectable
      ? normalizeUnicode(ownedSelection()?.toString() ?? "").replace(/\0/g, "")
      : "";
  const text = () => (state.current.copyAllowed ? selectedText() : "");
  useImperativeHandle(selectionRef, () => ({
    text,
    annotation: () => {
      const selection = ownedSelection();
      if (
        !selectable ||
        !state.current.ready ||
        !state.current.annotateAllowed ||
        !selection ||
        selection.isCollapsed ||
        !root.current
      )
        throw new Error(
          "Select PDF text in a document that allows annotations.",
        );
      return {
        points: selectionQuads(root.current, selection, viewport),
        text: text(),
      };
    },
    clear: () => ownedSelection()?.removeAllRanges(),
    selectAll: () => {
      if (!selectable || !state.current.ready || !root.current) return;
      root.current.focus({ preventScroll: true });
      const range = document.createRange();
      range.selectNodeContents(root.current);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    },
  }));
  useEffect(() => {
    const container = root.current!;
    let cancelled = false;
    let layer: TextLayer | undefined;
    const publish = (next: TextSelectionState) => {
      state.current = next;
      onState(next);
    };
    publish(loadingText);
    setRenderedLayer(null);
    const changed = () => {
      const count = selectedText().length;
      if (count !== state.current.selected)
        publish({ ...state.current, selected: count });
    };
    // Permission enforcement belongs to the text range, independently of app
    // command routing during saves or dialogs. Text inputs retain native copy.
    const protectCopy = (event: ClipboardEvent) => {
      if (
        state.current.copyAllowed ||
        (event.target instanceof Element &&
          event.target.closest("input,textarea,[contenteditable]"))
      )
        return;
      const selection = window.getSelection();
      for (let i = 0; i < (selection?.rangeCount ?? 0); i++) {
        if (selection!.getRangeAt(i).intersectsNode(container)) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
      }
    };
    document.addEventListener("copy", protectCopy, true);
    document.addEventListener("cut", protectCopy, true);
    document.addEventListener("selectionchange", changed);
    void (async () => {
      const permissions = await doc.getPermissions();
      if (cancelled) return;
      const copyAllowed = !permissions || permissions.has(PermissionFlag.COPY);
      const annotateAllowed =
        !permissions || permissions.has(PermissionFlag.MODIFY_ANNOTATIONS);
      if (!copyAllowed && !annotateAllowed && !searchRequested) {
        publish({
          ready: false,
          selected: 0,
          copyAllowed,
          annotateAllowed,
          message: "This PDF restricts text copying and annotations.",
        });
        return;
      }
      const pdfPage = await doc.getPage(page + 1);
      if (cancelled) return;
      let extracted = 0;
      type Content = Awaited<ReturnType<PDFPageProxy["getTextContent"]>>;
      const source = pdfPage
        .streamTextContent({ includeMarkedContent: true })
        .pipeThrough(
          new TransformStream<Content, Content>({
            transform(chunk, controller) {
              extracted += chunk.items.filter((item) => "str" in item).length;
              controller.enqueue(chunk);
            },
          }),
        );
      layer = new TextLayer({ textContentSource: source, container, viewport });
      await layer.render();
      if (cancelled) return;
      setRenderedLayer(layer);
      const available = layer.textContentItemsStr.some((s) => s.trim());
      publish({
        ready: available && (copyAllowed || annotateAllowed),
        copyAllowed,
        annotateAllowed,
        selected: 0,
        message:
          !copyAllowed && !annotateAllowed
            ? "This PDF restricts text copying and annotations."
            : !available
              ? "No selectable embedded text on this page. OCR is not available yet."
              : extracted > layer.textContentItemsStr.length
                ? "Only part of this page’s text could be laid out. Selection and copying are partial."
                : !copyAllowed
                  ? "Select text to annotate. Copying is restricted; annotations omit copied text."
                  : !annotateAllowed
                    ? "Copy selected PDF text. This document restricts annotations."
                    : "Select text to copy or annotate. Copy follows embedded text order; cropping does not remove text.",
      });
    })().catch((error: unknown) => {
      if (!cancelled) {
        container.replaceChildren();
        publish({
          ...loadingText,
          message: `PDF text is unavailable: ${error instanceof Error ? error.message : String(error)}`,
        });
      }
    });
    return () => {
      cancelled = true;
      document.removeEventListener("selectionchange", changed);
      document.removeEventListener("copy", protectCopy, true);
      document.removeEventListener("cut", protectCopy, true);
      ownedSelection()?.removeAllRanges();
      layer?.cancel();
      container.replaceChildren();
      publish(loadingText);
    };
  }, [doc, page, viewport, onState, searchRequested, selectable]);
  useEffect(() => {
    if (!selectable) ownedSelection()?.removeAllRanges();
  }, [selectable]);
  useEffect(() => {
    setHighlightMessage("");
    if (!renderedLayer || !highlights || !root.current) return;
    const all = new Highlight(),
      active = new Highlight();
    active.priority = 1;
    let missing = 0;
    const activeRects: DOMRect[] = [];
    for (const match of highlights.matches) {
      if (match.page !== page) continue;
      for (const fragment of match.ranges) {
        const span = renderedLayer.textDivs[fragment.item];
        const text = span?.firstChild;
        if (
          !text ||
          text.nodeType !== Node.TEXT_NODE ||
          fragment.end > text.textContent!.length ||
          !root.current.contains(text)
        ) {
          missing++;
          continue;
        }
        const range = document.createRange();
        range.setStart(text, fragment.start);
        range.setEnd(text, fragment.end);
        all.add(range);
        if (highlights.active === match) {
          active.add(range);
          activeRects.push(...range.getClientRects());
        }
      }
    }
    CSS.highlights.set("openplan-search", all);
    CSS.highlights.set("openplan-search-active", active);
    if (missing)
      setHighlightMessage(
        `${missing} search fragment(s) could not be highlighted. Text layout is incomplete.`,
      );
    if (activeRects.length) {
      const sheet = root.current.getBoundingClientRect();
      const visible = activeRects.filter(
        (r) =>
          r.right > sheet.left &&
          r.left < sheet.right &&
          r.bottom > sheet.top &&
          r.top < sheet.bottom,
      );
      if (!visible.length)
        setHighlightMessage(
          "Current match is outside the visible crop. Restore the crop to view it.",
        );
      else {
        const viewport = root.current.closest(
          ".viewport",
        ) as HTMLElement | null;
        if (viewport) {
          const frame = viewport.getBoundingClientRect(),
            rect = visible[0];
          if (
            rect.left < frame.left ||
            rect.right > frame.right ||
            rect.top < frame.top ||
            rect.bottom > frame.bottom
          )
            viewport.scrollBy({
              left: (rect.left + rect.right - frame.left - frame.right) / 2,
              top: (rect.top + rect.bottom - frame.top - frame.bottom) / 2,
            });
        }
      }
    }
    return () => {
      if (CSS.highlights.get("openplan-search") === all)
        CSS.highlights.delete("openplan-search");
      if (CSS.highlights.get("openplan-search-active") === active)
        CSS.highlights.delete("openplan-search-active");
    };
  }, [renderedLayer, highlights, page, viewport]);
  return (
    <>
      {highlightMessage && (
        <div className="search-layout-status" role="status">
          {highlightMessage}
        </div>
      )}
      <div
        ref={root}
        className={"pdf-text-layer" + (selectable ? "" : " search-only")}
        aria-hidden={!selectable}
        data-testid="pdf-text-layer"
        aria-label="PDF text"
        tabIndex={selectable ? 0 : -1}
        style={
          {
            "--total-scale-factor": viewport.scale * viewport.userUnit,
          } as React.CSSProperties
        }
      />
    </>
  );
}
