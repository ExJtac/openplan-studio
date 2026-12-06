import { useLayoutEffect, useRef, useState } from "react";
import type { PageViewport } from "pdfjs-dist";
import type { CalloutStyle, Markup } from "../model";
import ModalDialog from "../dialogs/ModalDialog";
import {
  calloutPaperBox,
  resizeCalloutHeight,
  resolveCallout,
} from "./geometry";
import { loadCalloutFonts, useCalloutFonts } from "./fonts";
import { layoutCallout } from "./layout";
import "./callout.css";

type StyledCallout = Markup & { callout: CalloutStyle };

export function CalloutProperties({
  markup,
  view,
  disabled,
  onEdit,
}: {
  markup: StyledCallout;
  view: PageViewport | undefined;
  disabled: boolean;
  onEdit: () => void;
}) {
  const fonts = useCalloutFonts();
  const geometry = resolveCallout(markup.points);
  let issue;
  if (fonts.state === "error") issue = fonts.message;
  if (fonts.state === "ready" && geometry.ok && view) {
    const box = paperBox(geometry, view);
    issue = layoutCallout(
      fonts.fonts,
      markup.text,
      markup.callout,
      box.width,
      box.height,
    ).issue?.message;
  }
  return (
    <fieldset className="callout-properties" disabled={disabled}>
      <legend>Callout text</legend>
      <button onClick={onEdit}>Edit callout text</button>
      {issue && <p role="status">{issue}</p>}
    </fieldset>
  );
}

function paperBox(
  geometry: Extract<ReturnType<typeof resolveCallout>, { ok: true }>,
  view: PageViewport,
) {
  return calloutPaperBox(geometry, ({ x, y }) => {
    const [paperX, paperY] = view.convertToViewportPoint(x, y);
    return { x: paperX, y: paperY };
  });
}

export default function CalloutDialog({
  markup,
  creating,
  view,
  busy,
  onApply,
  onClose,
}: {
  markup: StyledCallout;
  creating: boolean;
  view: PageViewport;
  busy: boolean;
  onApply: (accepted: StyledCallout) => void;
  onClose: () => void;
}) {
  const initialText = markup.text.replace(/\r\n|\r/g, "\n");
  const [text, setText] = useState(initialText);
  const [size, setSize] = useState(String(markup.callout.fontSize));
  const [alignment, setAlignment] = useState(markup.callout.alignment);
  const [points, setPoints] = useState(markup.points);
  const [fitError, setFitError] = useState("");
  const textInput = useRef<HTMLTextAreaElement>(null);
  const applyButton = useRef<HTMLButtonElement>(null);
  const fittedFocus = useRef(false);
  const fonts = useCalloutFonts();
  const geometry = resolveCallout(points);
  const box = geometry.ok ? paperBox(geometry, view) : undefined;
  const fontSize = Number(size);
  const validSize = fontSize > 0 && Number.isFinite(fontSize);
  const style = { fontSize, alignment };
  const layout =
    fonts.state === "ready" && box && validSize
      ? layoutCallout(fonts.fonts, text, style, box.width, box.height)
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
  const title = creating ? "Create callout" : "Edit callout text";
  const fitHeight = () => {
    if (!geometry.ok || !box || !layout || layout.issue?.kind !== "height")
      return;
    const fitted = resizeCalloutHeight(
      geometry,
      layout.requiredHeight / box.height,
    );
    const next = resolveCallout(fitted);
    if (!next.ok) {
      setFitError(
        "A taller box would cover the leader tip. Reduce the text size, or reposition the box and try again.",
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
        className="modal callout-modal"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (canApply)
            onApply({
              ...markup,
              points,
              text: text === initialText ? markup.text : text,
              callout: style,
            });
        }}
      >
        <h2>{title}</h2>
        <fieldset className="callout-fields" disabled={busy}>
          <label>
            Callout text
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
                    event.currentTarget.value as CalloutStyle["alignment"],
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
            <p role="status">Loading Callout fonts…</p>
          )}
          {(fitError ||
            (text.trim() && issue) ||
            fonts.state === "error" ||
            !validSize) && (
            <p role="status" className="callout-dialog-error">
              {fitError || issue}
            </p>
          )}
          {fonts.state === "error" && (
            <button
              type="button"
              onClick={() => {
                textInput.current?.focus({ preventScroll: true });
                void loadCalloutFonts(true).catch(() => {});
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
            Apply callout
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
