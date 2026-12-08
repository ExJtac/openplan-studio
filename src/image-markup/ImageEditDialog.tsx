import { useEffect, useRef, useState } from "react";
import type { PageViewport } from "pdfjs-dist";
import ModalDialog from "../dialogs/ModalDialog";
import { PaperRectangle } from "../navigation/LinkRectangle";
import type { Markup, Point } from "../model";
import type { ImageAsset } from "./assets";
import {
  coverImageCrop,
  equalImageCrops,
  fullImageCrop,
  imageCropSchema,
  imageCropSize,
  imageFrame,
  rebaseImageCrop,
  type ImageCrop,
} from "./geometry";
import { ImagePixels } from "./ImageShape";
import {
  prepareImage,
  prepareImageFile,
  type ImageRendition,
} from "./rendition";
import "./image-edit.css";

export type ImageEdit = {
  id: string;
  asset: ImageAsset;
  points: Point[];
  crop?: ImageCrop;
  opacity?: number;
};

const insets = [
  ["left", "Left inset (px)"],
  ["top", "Top inset (px)"],
  ["right", "Right inset (px)"],
  ["bottom", "Bottom inset (px)"],
] as const;
type Insets = Partial<Record<(typeof insets)[number][0], string>>;
type ImageSource = Pick<ImageEdit, "id" | "asset" | "points"> & {
  pixels: ImageRendition;
  crop: ImageCrop;
};

function cropFromInputs(
  crop: ImageCrop,
  edits: Insets,
  width: number,
  height: number,
) {
  const field = (edge: keyof ImageCrop, pixels: number, fromEnd = false) => {
    const value = edits[edge];
    if (value === undefined) return crop[edge];
    if (value.trim() === "") return NaN;
    const coordinate = Number(value) / pixels;
    return fromEnd ? 1 - coordinate : coordinate;
  };
  return {
    left: field("left", width),
    top: field("top", height),
    right: field("right", width, true),
    bottom: field("bottom", height, true),
  };
}

function validCrop(crop: ImageCrop, width: number, height: number) {
  const extent = imageCropSize(crop);
  return (
    imageCropSchema.safeParse(crop).success &&
    extent.width * width >= 1 - 1e-9 &&
    extent.height * height >= 1 - 1e-9
  );
}

function displayedInsets(crop: ImageCrop, width: number, height: number) {
  return {
    left: crop.left * width,
    top: crop.top * height,
    right: (1 - crop.right) * width,
    bottom: (1 - crop.bottom) * height,
  };
}

export default function ImageEditDialog({
  markup,
  asset,
  view,
  busy,
  onApply,
  onClose,
}: {
  markup: Markup;
  asset: ImageAsset;
  view: PageViewport;
  busy: boolean;
  onApply: (edit: ImageEdit) => void;
  onClose: () => void;
}) {
  const [source, setSource] = useState<ImageSource>();
  const [window, setWindow] = useState(markup.imageCrop ?? fullImageCrop);
  const [editedInsets, setEditedInsets] = useState<Insets>({});
  const [opacity, setOpacity] = useState(markup.opacity ?? 1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const replacement = useRef<HTMLInputElement>(null);
  const pending = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    pending.current = controller;
    void (async () => {
      try {
        const id = markup.imageAssetId!;
        const pixels = await prepareImage(id, asset);
        if (!controller.signal.aborted)
          setSource({
            id,
            asset,
            points: markup.points,
            pixels,
            crop: markup.imageCrop ?? fullImageCrop,
          });
      } catch (error) {
        if (!controller.signal.aborted)
          setError(error instanceof Error ? error.message : String(error));
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => {
      controller.abort();
      pending.current?.abort();
    };
  }, [markup, asset]);

  const { width, height } = source?.pixels ?? { width: 1, height: 1 };
  const crop = cropFromInputs(window, editedInsets, width, height);
  const valid = source && validCrop(crop, width, height);
  const baseline = imageFrame(source?.points ?? markup.points);
  const points =
    valid && baseline.ok
      ? rebaseImageCrop(baseline, source.crop, crop)
      : undefined;
  const frame = points && imageFrame(points);
  const issue =
    source && !valid
      ? "Enter valid insets that leave at least one upright pixel on each side."
      : frame && !frame.ok
        ? frame.message
        : "";
  const changed =
    source &&
    (source.id !== markup.imageAssetId ||
      !equalImageCrops(crop, markup.imageCrop) ||
      opacity !== (markup.opacity ?? 1));
  const canApply = changed && points && frame?.ok && !busy && !loading;

  const setCrop = (next: ImageCrop) => {
    setWindow(next);
    setEditedInsets({});
  };
  const replace = async (file: File) => {
    const currentFrame = frame?.ok ? frame : baseline;
    if (!currentFrame.ok || busy || loading || issue) return;
    const controller = new AbortController();
    pending.current?.abort();
    pending.current = controller;
    setLoading(true);
    setError("");
    try {
      const candidate = await prepareImageFile(file, controller.signal);
      if (candidate.id === (source?.id ?? markup.imageAssetId)) return;
      const cover = coverImageCrop(
        currentFrame,
        candidate.pixels.width,
        candidate.pixels.height,
      );
      if (!validCrop(cover, candidate.pixels.width, candidate.pixels.height))
        throw new Error(
          "This image cannot fill the current frame with at least one pixel per side. Adjust the frame with a crop or choose another image.",
        );
      setSource({ ...candidate, points: currentFrame.controls, crop: cover });
      setCrop(cover);
    } catch (error) {
      if (!controller.signal.aborted)
        setError(error instanceof Error ? error.message : String(error));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };
  const cancel = () => {
    pending.current?.abort();
    onClose();
  };
  const setDragCrop = ({
    x,
    y,
    width: w,
    height: h,
  }: {
    x: number;
    y: number;
    width: number;
    height: number;
  }) =>
    setCrop({
      left: x / width,
      top: y / height,
      right: Math.min(1, (x + w) / width),
      bottom: Math.min(1, (y + h) / height),
    });

  const paperSize =
    frame?.ok &&
    frame.controls.map((point) =>
      view.convertToViewportPoint(point.x, point.y),
    );
  const visibleCrop = valid ? crop : window;
  const extent = imageCropSize(visibleCrop);
  const displayed = displayedInsets(window, width, height);

  return (
    <ModalDialog label="Edit image" busy={busy} onDismiss={cancel}>
      <section className="modal image-edit-dialog">
        <header className="modal-heading">
          <h2>Edit image</h2>
        </header>
        {loading && <p role="status">Preparing image…</p>}
        {source && (
          <div className="image-edit-preview">
            <svg
              width={width}
              height={height}
              viewBox={`0 0 ${width} ${height}`}
              tabIndex={-1}
              aria-label="Upright source preview"
            >
              <g
                transform={`scale(${width} ${height})`}
                opacity={opacity}
                pointerEvents="none"
              >
                <ImagePixels
                  id={source.id}
                  pixels={source.pixels}
                  label="Upright original image"
                />
              </g>
              {!busy && !loading && (
                <PaperRectangle
                  view={source.pixels}
                  label="Draw image crop"
                  minimumSize={1}
                  selection={{
                    x: visibleCrop.left * width,
                    y: visibleCrop.top * height,
                    width: extent.width * width,
                    height: extent.height * height,
                  }}
                  onComplete={setDragCrop}
                />
              )}
            </svg>
          </div>
        )}
        <fieldset className="image-edit-controls" disabled={busy || loading}>
          {source && (
            <>
              <div className="image-crop-insets">
                {insets.map(([edge, label]) => (
                  <label key={edge}>
                    {label}
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={
                        editedInsets[edge] ??
                        Math.round(displayed[edge] * 1_000_000) / 1_000_000
                      }
                      onChange={(event) =>
                        setEditedInsets({
                          ...editedInsets,
                          [edge]: event.target.value,
                        })
                      }
                    />
                  </label>
                ))}
              </div>
              {paperSize && (
                <output aria-label="Image frame size">
                  {Math.hypot(
                    paperSize[1][0] - paperSize[0][0],
                    paperSize[1][1] - paperSize[0][1],
                  ).toFixed(2)}{" "}
                  ×{" "}
                  {Math.hypot(
                    paperSize[2][0] - paperSize[0][0],
                    paperSize[2][1] - paperSize[0][1],
                  ).toFixed(2)}{" "}
                  pt
                </output>
              )}
              <label>
                Opacity
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={opacity * 100}
                  onChange={(event) =>
                    setOpacity(Number(event.target.value) / 100)
                  }
                />
                <span>{Math.round(opacity * 1000) / 10}%</span>
              </label>
            </>
          )}
          <div className="image-edit-actions">
            <button
              disabled={!source || (equalImageCrops(crop) && !issue)}
              onClick={() => setCrop(fullImageCrop)}
            >
              Reset crop
            </button>
            <button
              disabled={!!issue}
              onClick={() => replacement.current?.click()}
            >
              Replace image
            </button>
          </div>
          <input
            ref={replacement}
            type="file"
            aria-label="Choose replacement image"
            accept="image/png,image/jpeg,.png,.jpg,.jpeg"
            hidden
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) void replace(file);
            }}
          />
          <small>
            Replacement fills the current frame. Edges of the new image may be
            outside it.
          </small>
        </fieldset>
        {(issue || error) && <p role="alert">{issue || error}</p>}
        <div className="modal-actions">
          <button onClick={cancel} disabled={busy} data-modal-initial-focus>
            Cancel
          </button>
          <button
            className="primary"
            disabled={!canApply}
            onClick={() => {
              if (!canApply || !source) return;
              onApply({
                id: source.id,
                asset: source.asset,
                points,
                crop: equalImageCrops(crop) ? undefined : crop,
                opacity:
                  opacity === (markup.opacity ?? 1)
                    ? markup.opacity
                    : opacity === 1
                      ? undefined
                      : opacity,
              });
            }}
          >
            Apply image changes
          </button>
        </div>
      </section>
    </ModalDialog>
  );
}
