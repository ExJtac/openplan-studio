import { selectionQuads } from "./text-selection";
import type { Point } from "./model";
import { useEffect, useImperativeHandle, useRef, type Ref } from "react";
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
}: {
  doc: PDFDocumentProxy;
  page: number;
  viewport: PageViewport;
  selectionRef: Ref<PDFTextSelection>;
  onState: (state: TextSelectionState) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const state = useRef(loadingText);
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
    state.current.ready
      ? normalizeUnicode(ownedSelection()?.toString() ?? "").replace(/\0/g, "")
      : "";
  const text = () => (state.current.copyAllowed ? selectedText() : "");
  useImperativeHandle(selectionRef, () => ({
    text,
    annotation: () => {
      const selection = ownedSelection();
      if (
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
      if (!state.current.ready || !root.current) return;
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
    const changed = () => {
      const count = selectedText().length;
      if (count !== state.current.selected)
        publish({ ...state.current, selected: count });
    };
    document.addEventListener("selectionchange", changed);
    void (async () => {
      const permissions = await doc.getPermissions();
      if (cancelled) return;
      const copyAllowed = !permissions || permissions.has(PermissionFlag.COPY);
      const annotateAllowed =
        !permissions || permissions.has(PermissionFlag.MODIFY_ANNOTATIONS);
      if (!copyAllowed && !annotateAllowed) {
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
      const available = layer.textContentItemsStr.some((s) => s.trim());
      publish({
        ready: available,
        copyAllowed,
        annotateAllowed,
        selected: 0,
        message: !available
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
      ownedSelection()?.removeAllRanges();
      layer?.cancel();
      container.replaceChildren();
      publish(loadingText);
    };
  }, [doc, page, viewport, onState]);
  return (
    <div
      ref={root}
      className="pdf-text-layer"
      data-testid="pdf-text-layer"
      aria-label="PDF text"
      tabIndex={0}
      style={
        {
          "--total-scale-factor": viewport.scale * viewport.userUnit,
        } as React.CSSProperties
      }
    />
  );
}
