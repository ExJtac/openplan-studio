import {
  PDFDict,
  PDFName,
  PDFRawStream,
  PDFRef,
  type PDFContext,
} from "pdf-lib";
import {
  admitImageBytes,
  maxImageBytes,
  originalImageBytes,
  type ImageAsset,
} from "./assets";

const assetKey = PDFName.of("OpenPlanImageAsset");
const assetRefs = new WeakMap<PDFContext, Map<string, PDFRef>>();

export function linkPDFImageAsset(
  dict: PDFDict,
  context: PDFContext,
  id: string,
  asset: ImageAsset,
) {
  let refs = assetRefs.get(context);
  if (!refs) {
    refs = new Map();
    assetRefs.set(context, refs);
  }
  let ref = refs.get(id);
  if (!ref) {
    ref = context.register(
      context.stream(originalImageBytes(asset), { Type: "OpenPlanImageAsset" }),
    );
    refs.set(id, ref);
  }
  dict.set(assetKey, ref);
}

export async function readPDFImageAsset(
  dict: PDFDict,
  context: PDFContext,
  expectedId: string,
) {
  const ref = dict.get(assetKey);
  const stream = ref instanceof PDFRef ? context.lookup(ref) : undefined;
  if (
    !(stream instanceof PDFRawStream) ||
    stream.dict.get(PDFName.of("Type")) !== assetKey ||
    stream.dict.has(PDFName.of("Filter")) ||
    stream.getContentsSize() > maxImageBytes
  )
    throw new Error(
      "The Image annotation original is missing or invalid. Its PDF appearance was preserved.",
    );
  return (await admitImageBytes(stream.getContents(), expectedId)).asset;
}
