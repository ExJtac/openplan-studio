import {
  admitImageBytes,
  maxImageBytes,
  originalImageBytes,
  verifyImageAssets,
  type ImageAsset,
  type ImageAssets,
} from "./assets";

export type ImageRendition = Readonly<{
  href: string;
  width: number;
  height: number;
}>;

// Decodes share one queue so a set of large images cannot allocate its working
// canvases concurrently. Mounted surfaces own the data they currently display.
const maxCachedBytes = 96 * 1024 * 1024;
const ready = new Map<string, ImageRendition>();
const pending = new Map<string, Promise<ImageRendition>>();
let cachedBytes = 0;
let queue = Promise.resolve();
const renditionBytes = (image: ImageRendition) => image.href.length * 2;

async function uprightRendition(asset: ImageAsset): Promise<ImageRendition> {
  const original = new Blob([originalImageBytes(asset)], {
    type: asset.mediaType,
  });
  const decoded = await createImageBitmap(original, {
    imageOrientation: "from-image",
  }).catch(() => {
    throw new Error(
      "The image could not be decoded. Choose a valid static PNG or JPEG.",
    );
  });
  const canvas = document.createElement("canvas");
  try {
    const { width, height } = decoded;
    if (
      !(width === asset.width && height === asset.height) &&
      !(width === asset.height && height === asset.width)
    )
      throw new Error(
        "The decoded image dimensions do not match the original.",
      );
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Image rendering is unavailable.");
    context.drawImage(decoded, 0, 0);
    const upright = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (data) =>
          data
            ? resolve(data)
            : reject(new Error("The image could not be prepared for drawing.")),
        "image/png",
      );
    });
    const href = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () =>
        reject(new Error("The prepared image could not be read."));
      reader.readAsDataURL(upright);
    });
    return { href, width, height };
  } finally {
    decoded.close();
    canvas.width = canvas.height = 0;
  }
}

export async function prepareImage(id: string, asset: ImageAsset) {
  await verifyImageAssets({ [id]: asset });
  const cached = ready.get(id);
  if (cached) {
    ready.delete(id);
    ready.set(id, cached);
    return cached;
  }
  const running = pending.get(id);
  if (running) return running;
  const task = queue
    .then(async () => {
      const image = await uprightRendition(asset);
      const bytes = renditionBytes(image);
      if (bytes <= maxCachedBytes) {
        while (cachedBytes + bytes > maxCachedBytes) {
          const oldest = ready.entries().next().value!;
          cachedBytes -= renditionBytes(oldest[1]);
          ready.delete(oldest[0]);
        }
        cachedBytes += bytes;
        ready.set(id, image);
      }
      return image;
    })
    .finally(() => pending.delete(id));
  pending.set(id, task);
  queue = task.then(
    () => undefined,
    () => undefined,
  );
  return task;
}

export async function prepareImageAssets(assets?: ImageAssets) {
  for (const [id, asset] of Object.entries(assets ?? {}))
    await prepareImage(id, asset);
}

export async function prepareImageFile(file: File, signal?: AbortSignal) {
  signal?.throwIfAborted();
  if (file.size > maxImageBytes)
    throw new Error("Choose an image no larger than 8 MiB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  signal?.throwIfAborted();
  const { id, asset } = await admitImageBytes(bytes);
  signal?.throwIfAborted();
  const pixels = await prepareImage(id, asset);
  signal?.throwIfAborted();
  return { id, asset, pixels };
}
