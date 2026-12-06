import { useLayoutEffect, useRef, useState } from "react";
import type { PageViewport } from "pdfjs-dist";
import type { BoxedTextStyle, Point } from "../model";
import ModalDialog from "../dialogs/ModalDialog";
import {
  textBoxPaperFrame,
  resizeBoxedTextHeight,
  resolveBoxedText,
  type RectangleFrame,
} from "./geometry";
import { loadBoxedTextFonts, useBoxedTextFonts } from "./fonts";
import { layoutBoxedText } from "./layout";
import {
  boxedTextEditLabel,
  boxedTextLabel,
  type BoxedTextMarkup,
} from "./markup";
import "./callout.css";

export type BoxedTextEdit = {
  text: string;
  points: Point[];
  style: BoxedTextStyle;
};

export function BoxedTextProperties({
  entry,
  view,
  disabled,
  onEdit,
}: {
  entry: BoxedTextMarkup;
  view: PageViewport | undefined;
  disabled: boolean;
  onEdit: () => void;
}) {
  const fonts = useBoxedTextFonts();
  const { kind, markup, style } = entry;
  const geometry = resolveBoxedText(kind, markup.points);
  let issue;
  if (fonts.state === "error") issue = fonts.message;
  if (fonts.state === "ready" && geometry.ok && view) {
    const box = paperBox(geometry.box, view);
    issue = layoutBoxedText(
      fonts.fonts,
      markup.text,
      style,
      box.width,
      box.height,
    ).issue?.message;
  }
  return (
    <fieldset className="boxed-text-properties" disabled={disabled}>
      <legend>{boxedTextLabel[kind]} text</legend>
      <button onClick={onEdit}>{boxedTextEditLabel[kind]}</button>
      {issue && <p role="status">{issue}</p>}
    </fieldset>
  );
}

function paperBox(geometry: RectangleFrame, view: PageViewport) {
  return textBoxPaperFrame(geometry, ({ x, y }) => {
    const [paperX, paperY] = view.convertToViewportPoint(x, y);
    return { x: paperX, y: paperY };
  });
}

export default function BoxedTextDialog({
  entry,
  creating,
  view,
  busy,
  onApply,
  onClose,
}: {
  entry: BoxedTextMarkup;
  creating: boolean;
  view: PageViewport;
  busy: boolean;
  onApply: (accepted: BoxedTextEdit) => void;
  onClose: () => void;
}) {
  const { kind, markup, style: initialStyle } = entry;
  const label = boxedTextLabel[kind];
  const initialText = markup.text.replace(/\r\n|\r/g, "\n");
  const [text, setText] = useState(initialText);
  const [size, setSize] = useState(String(initialStyle.fontSize));
  const [alignment, setAlignment] = useState(initialStyle.alignment);
  const [points, setPoints] = useState(markup.points);
  const [fitError, setFitError] = useState("");
  const textInput = useRef<HTMLTextAreaElement>(null);
  const applyButton = useRef<HTMLButtonElement>(null);
  const fittedFocus = useRef(false);
  const fonts = useBoxedTextFonts();
  const geometry = resolveBoxedText(kind, points);
  const box = geometry.ok ? paperBox(geometry.box, view) : undefined;
  const fontSize = Number(size);
  const validSize = fontSize > 0 && Number.isFinite(fontSize);
  const style = { fontSize, alignment };
  const layout =
    fonts.state === "ready" && box && validSize
      ? layoutBoxedText(fonts.fonts, text, style, box.width, box.height)
      : undefined;
  const issue = !geometry.ok
    ? geometry.message
    : !validSize
      ? "Enter a positive text size in points."
      : fonts.state === "error"
        ? fonts.message
        : layout?.issue?.message;
  const canApply = !!layout && !issue && !busy;
  useLayoutEffect(() => {
    if (!fittedFocus.current) return;
    fittedFocus.current = false;
    (canApply ? applyButton.current : textInput.current)?.focus({
      preventScroll: true,
    });
  }, [points, canApply]);
  const title = creating
    ? `Create ${label.toLowerCase()}`
    : boxedTextEditLabel[kind];
  const fitHeight = () => {
    if (!geometry.ok || !box || !layout || layout.issue?.kind !== "height")
      return;
    const fitted = resizeBoxedTextHeight(
      geometry,
      layout.requiredHeight / box.height,
    );
    const next = resolveBoxedText(kind, fitted);
    if (!next.ok) {
      setFitError(
        geometry.leader
          ? "A taller box would cover the leader tip. Reduce the text size, or reposition the box and try again."
          : next.message,
      );
      return;
    }
    setFitError("");
    fittedFocus.current = true;
    setPoints(fitted);
  };
  return (
    <ModalDialog label={title} busy={busy} onDismiss={onClose}>
      <form
        className="modal boxed-text-modal"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (canApply)
            onApply({
              points,
              text: text === initialText ? markup.text : text,
              style,
            });
        }}
      >
        <h2>{title}</h2>
        <fieldset className="boxed-text-fields" disabled={busy}>
          <label>
            {label} text
            <textarea
              ref={textInput}
              data-modal-initial-focus
              rows={5}
              value={text}
              onChange={(event) => {
                setText(event.currentTarget.value);
                setFitError("");
              }}
            />
          </label>
          <div className="field-row">
            <label>
              Text size (pt)
              <input
                type="number"
                step="any"
                value={size}
                onChange={(event) => {
                  setSize(event.currentTarget.value);
                  setFitError("");
                }}
              />
            </label>
            <label>
              Text alignment
              <select
                value={alignment}
                onChange={(event) =>
                  setAlignment(
                    event.currentTarget.value as BoxedTextStyle["alignment"],
                  )
                }
              >
                <option value="left">Left</option>
                <option value="center">Center</option>
                <option value="right">Right</option>
              </select>
            </label>
          </div>
          {(fonts.state === "idle" || fonts.state === "loading") && (
            <p role="status">Loading {label} fonts…</p>
          )}
          {(fitError ||
            (text.trim() && issue) ||
            fonts.state === "error" ||
            !validSize) && (
            <p role="status" className="boxed-text-dialog-error">
              {fitError || issue}
            </p>
          )}
          {fonts.state === "error" && (
            <button
              type="button"
              onClick={() => {
                textInput.current?.focus({ preventScroll: true });
                void loadBoxedTextFonts(true).catch(() => {});
              }}
            >
              Retry fonts
            </button>
          )}
          {layout?.issue?.kind === "height" && (
            <button type="button" onClick={fitHeight}>
              Fit height
            </button>
          )}
        </fieldset>
        <div className="modal-actions">
          <button type="button" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button
            ref={applyButton}
            className="primary"
            type="submit"
            disabled={!canApply}
          >
            Apply {label.toLowerCase()}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
