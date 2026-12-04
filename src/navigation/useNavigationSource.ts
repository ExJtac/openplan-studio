import { useEffect, useMemo, useState } from "react";
import { PDFDocument } from "pdf-lib";
import { readOutline } from "../bookmarks";
import { readNamedDestinationInventory } from "./named-destinations";
import { createTargetReader, readPageLinks } from "./targets";
function inventory(pdf: PDFDocument) {
  const warnings = new Set<string>(),
    readTarget = createTargetReader(pdf, warnings);
  const bookmarks = readOutline(pdf, readTarget);
  const pages = new Map<number, ReturnType<typeof readPageLinks>>();
  return {
    bookmarks: {
      entries: bookmarks.entries,
      complete: bookmarks.complete,
      destinations: readNamedDestinationInventory(readTarget),
      warnings: [...new Set([...warnings, ...bookmarks.warnings])],
    },
    page: (page: number) => {
      if (!pages.has(page))
        pages.set(page, readPageLinks(pdf, page, readTarget, warnings));
      return pages.get(page)!;
    },
  };
}
/** One source-scoped parse serves bookmarks and page links. Zoom, markup edits,
 * tab/sidebar changes and viewport rendering never reparse navigation objects. */
export function useNavigationSource(bytes: Uint8Array | null, page: number) {
  const [state, setState] = useState<{
    bytes: Uint8Array;
    source: ReturnType<typeof inventory> | null;
    error: string;
  } | null>(null);
  useEffect(() => {
    let live = true;
    if (!bytes) {
      setState(null);
      return;
    }
    void PDFDocument.load(bytes)
      .then((pdf) => {
        const source = inventory(pdf);
        if (live) setState({ bytes, source, error: "" });
      })
      .catch((e) => {
        if (live)
          setState({
            bytes,
            source: null,
            error: e instanceof Error ? e.message : String(e),
          });
      });
    return () => {
      live = false;
    };
  }, [bytes]);
  const current = state?.bytes === bytes ? state : null;
  return useMemo(() => {
    try {
      const links = current?.source?.page(page);
      return {
        pageLinks: current?.source?.page,
        bookmarks: current?.source?.bookmarks ?? null,
        links: links?.links ?? [],
        warnings: links?.warnings ?? [],
        error: current?.error ?? "",
      };
    } catch {
      return {
        pageLinks: current?.source?.page,
        bookmarks: current?.source?.bookmarks ?? null,
        links: [],
        warnings: ["Page links could not be read."],
        error: current?.error ?? "",
      };
    }
  }, [current, page]);
}
