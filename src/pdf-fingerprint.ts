import {
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFNumber,
  PDFRef,
  PDFStream,
  PDFString,
  type PDFContext,
  type PDFObject,
} from "pdf-lib";
import { sourceFingerprint } from "./digest";
export async function fingerprintPDFObject(
  value: PDFObject | undefined,
  context: PDFContext,
  omitRootKeys: string[] = [],
) {
  const stack = new Set<PDFObject>();
  const visit = async (
    value: PDFObject | undefined,
    root = false,
  ): Promise<unknown> => {
    if (!value) return null;
    if (value instanceof PDFRef) return visit(context.lookup(value));
    if (stack.has(value))
      throw new Error("Cyclic PDF structure cannot be fingerprinted.");
    stack.add(value);
    try {
      if (value instanceof PDFStream) {
        const data: Record<string, unknown> = {};
        for (const [key, item] of [...value.dict.entries()].sort(([a], [b]) =>
          a.asString().localeCompare(b.asString()),
        ))
          if (key.asString() !== "/Length")
            data[key.asString()] = await visit(item);
        return {
          stream: await sourceFingerprint(value.getContents()),
          dictionary: data,
        };
      }
      if (value instanceof PDFDict) {
        const data: Record<string, unknown> = {};
        for (const [key, item] of [...value.entries()].sort(([a], [b]) =>
          a.asString().localeCompare(b.asString()),
        )) {
          if (root && omitRootKeys.includes(key.asString())) continue;
          data[key.asString()] = await visit(item);
        }
        return data;
      }
      if (value instanceof PDFArray) {
        const items = [];
        for (let i = 0; i < value.size(); i++)
          items.push(await visit(value.get(i)));
        return items;
      }
      if (value instanceof PDFNumber) return { number: value.asNumber() };
      if (value instanceof PDFString || value instanceof PDFHexString)
        return { text: value.decodeText() };
      return { value: value.toString() };
    } finally {
      stack.delete(value);
    }
  };
  return sourceFingerprint(
    new TextEncoder().encode(JSON.stringify(await visit(value, true))),
  );
}
