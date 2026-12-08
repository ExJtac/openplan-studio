import { z } from "zod";
import { sourceFingerprint } from "../digest";

const MiB = 1024 * 1024;
export const maxImageBytes = 8 * MiB;
export const maxImagePixels = 16_000_000;
export const maxImageSide = 8192;
export const projectImageLimits = { bytes: 32 * MiB, pixels: 64_000_000 };
export const clipboardImageLimits = { bytes: 16 * MiB, pixels: 32_000_000 };
// Leave room for ordinary markup data in the JSON envelope.
export const maxImageClipboardText = 24 * MiB;
export const maxImageLibraryFile = 48 * MiB;

export const imageAssetIdSchema = z.string().regex(/^[a-f0-9]{64}$/);
const canonicalBase64 = /^[A-Za-z0-9+/]*(?:[AQgw]==|[AEIMQUYcgkosw048]=)?$/u;
function decodedLength(base64: string) {
  return (
    (base64.length / 4) * 3 -
    (base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0)
  );
}
export function supportedImageDimensions(width: number, height: number) {
  return (
    width > 0 &&
    height > 0 &&
    width <= maxImageSide &&
    height <= maxImageSide &&
    width * height <= maxImagePixels
  );
}
const imageAssetSchema = z
  .object({
    mediaType: z.enum(["image/png", "image/jpeg"]),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    base64: z
      .string()
      .min(4)
      .max(Math.ceil(maxImageBytes / 3) * 4)
      .refine(
        (value) =>
          value.length % 4 === 0 &&
          decodedLength(value) <= maxImageBytes &&
          canonicalBase64.test(value),
        "Image bytes must be bounded, canonical base64.",
      ),
  })
  .refine(
    ({ width, height }) => supportedImageDimensions(width, height),
    "An image must fit within 8,192 pixels per side and 16 megapixels.",
  );
export const imageAssetsSchema = z
  .record(imageAssetIdSchema, imageAssetSchema.readonly())
  .readonly();
export type ImageAsset = Readonly<z.infer<typeof imageAssetSchema>>;
export type ImageAssets = z.infer<typeof imageAssetsSchema>;
type ImageReference = { imageAssetId?: string };
const emptyAssets: ImageAssets = Object.freeze({});

export function hasImageMarkup(markup: unknown) {
  return (
    !!markup &&
    typeof markup === "object" &&
    (("imageAssetId" in markup && markup.imageAssetId !== undefined) ||
      ("kind" in markup && markup.kind === "image"))
  );
}

function assetIds(marks: readonly ImageReference[]) {
  return new Set(
    marks.flatMap((mark) => (mark.imageAssetId ? [mark.imageAssetId] : [])),
  );
}
function totalsIssue(assets: ImageAssets, limits: typeof projectImageLimits) {
  let bytes = 0,
    pixels = 0;
  for (const asset of Object.values(assets)) {
    bytes += decodedLength(asset.base64);
    pixels += asset.width * asset.height;
  }
  if (bytes > limits.bytes || pixels > limits.pixels)
    return `The referenced images exceed ${limits.bytes / MiB} MiB or ${limits.pixels / 1_000_000} megapixels in total. Use fewer or smaller images.`;
}
export function imageAssetsIssue(
  marks: readonly ImageReference[],
  assets: ImageAssets = emptyAssets,
  limits = projectImageLimits,
) {
  const ids = assetIds(marks);
  if ([...ids].some((id) => !Object.hasOwn(assets, id)))
    return "Image markup is missing its original asset.";
  if (Object.keys(assets).some((id) => !ids.has(id)))
    return "Image assets must belong to a markup in this file.";
  return totalsIssue(assets, limits);
}
export function collectImageAssets(
  marks: readonly ImageReference[],
  primary: ImageAssets = emptyAssets,
  incoming: ImageAssets = emptyAssets,
  limits = projectImageLimits,
): ImageAssets | undefined {
  const assets: Record<string, ImageAsset> = {};
  for (const id of assetIds(marks)) {
    const previous = primary[id],
      next = incoming[id];
    if (
      previous &&
      next &&
      previous !== next &&
      (previous.base64 !== next.base64 ||
        previous.mediaType !== next.mediaType ||
        previous.width !== next.width ||
        previous.height !== next.height)
    )
      throw new Error(
        "Image asset data conflicts with a previously verified image.",
      );
    const asset = previous ?? next;
    if (!asset) throw new Error("Image markup is missing its original asset.");
    assets[id] = asset;
  }
  const issue = totalsIssue(assets, limits);
  if (issue) throw new Error(issue);
  if (!Object.keys(assets).length) return undefined;
  return incoming === emptyAssets &&
    Object.keys(assets).length === Object.keys(primary).length
    ? primary
    : Object.freeze(assets);
}

const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10];
function pngSize(bytes: Uint8Array, view: DataView) {
  if (
    bytes.length < 33 ||
    view.getUint32(8) !== 13 ||
    view.getUint32(12) !== 0x49484452
  )
    return;
  const width = view.getUint32(16),
    height = view.getUint32(20);
  let hasData = false;
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = view.getUint32(offset);
    const type = view.getUint32(offset + 4);
    offset += length + 12;
    if (offset > bytes.length) return;
    if (type === 0x6163544c)
      throw new Error(
        "Choose a static PNG. Animated PNG files are not supported.",
      );
    if (type === 0x49444154) hasData = true;
    if (type === 0x49454e44 && length === 0 && hasData)
      return { width, height };
  }
}
function jpegSize(bytes: Uint8Array, view: DataView) {
  for (let offset = 2; offset + 4 <= bytes.length;) {
    if (bytes[offset++] !== 0xff) return;
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (offset + 2 > bytes.length || marker === 0xda || marker === 0xd9) return;
    const length = view.getUint16(offset);
    if (length < 2 || offset + length > bytes.length) return;
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (length < 8) return;
      return {
        width: view.getUint16(offset + 5),
        height: view.getUint16(offset + 3),
      };
    }
    offset += length;
  }
}
function imageHeader(bytes: Uint8Array): Omit<ImageAsset, "base64"> {
  if (bytes.length > maxImageBytes)
    throw new Error("Choose an image no larger than 8 MiB.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const mediaType = pngSignature.every((value, index) => bytes[index] === value)
    ? "image/png"
    : bytes[0] === 0xff && bytes[1] === 0xd8
      ? "image/jpeg"
      : undefined;
  const size =
    mediaType === "image/png"
      ? pngSize(bytes, view)
      : mediaType === "image/jpeg"
        ? jpegSize(bytes, view)
        : undefined;
  if (!size || !mediaType)
    throw new Error("Choose a valid static PNG or JPEG image.");
  if (!supportedImageDimensions(size.width, size.height))
    throw new Error(
      "Choose an image within 8,192 pixels per side and 16 megapixels.",
    );
  return { mediaType, ...size };
}
function encodeBytes(bytes: Uint8Array) {
  const pieces: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 32768)
    pieces.push(String.fromCharCode(...bytes.subarray(offset, offset + 32768)));
  return btoa(pieces.join(""));
}
export function originalImageBytes(asset: ImageAsset) {
  return Uint8Array.from(atob(asset.base64), (char) => char.charCodeAt(0));
}
const verified = new WeakMap<ImageAsset, string>();
export async function admitImageBytes(bytes: Uint8Array, expectedId?: string) {
  if (bytes.length > maxImageBytes)
    throw new Error("Choose an image no larger than 8 MiB.");
  const original = new Uint8Array(bytes);
  const header = imageHeader(original);
  const id = await sourceFingerprint(original);
  if (expectedId !== undefined && expectedId !== id)
    throw new Error("Image bytes do not match the recorded SHA-256 digest.");
  const asset = Object.freeze({ ...header, base64: encodeBytes(original) });
  verified.set(asset, id);
  return { id, asset };
}
export async function verifyImageAssets(assets: ImageAssets | undefined) {
  for (const [id, asset] of Object.entries(assets ?? {})) {
    if (verified.get(asset) === id) continue;
    if (!imageAssetSchema.safeParse(asset).success)
      throw new Error("The original image encoding is invalid.");
    const bytes = originalImageBytes(asset);
    const head = imageHeader(bytes);
    if ((await sourceFingerprint(bytes)) !== id)
      throw new Error("Image bytes do not match the recorded SHA-256 digest.");
    if (
      head.mediaType !== asset.mediaType ||
      head.width !== asset.width ||
      head.height !== asset.height
    )
      throw new Error(
        "Image bytes do not match the recorded format or dimensions.",
      );
    if (Object.isFrozen(asset)) verified.set(asset, id);
  }
}
