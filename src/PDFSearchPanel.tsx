import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import {
  searchDocument,
  type SearchHighlights,
  type SearchOptions,
  type TextMatch,
} from "./pdf-search";
export default function PDFSearchPanel({
  doc,
  pages,
  onNavigate,
  onHighlights,
  focusRequest,
}: {
  doc: PDFDocumentProxy;
  pages: number[];
  onNavigate: (page: number) => void;
  onHighlights: (value: SearchHighlights | null) => void;
  focusRequest: number;
}) {
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<SearchOptions>({
    matchCase: false,
    wholeWords: false,
  });
  const [matches, setMatches] = useState<TextMatch[]>([]),
    [active, setActive] = useState(-1),
    [shown, setShown] = useState(50);
  const [message, setMessage] = useState(""),
    [running, setRunning] = useState(false);
  const [failures, setFailures] = useState<{ page: number; message: string }[]>(
    [],
  );
  const pending = useRef<AbortController | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (focusRequest) {
      input.current?.focus();
      input.current?.select();
    }
  }, [focusRequest]);
  useEffect(() => {
    panel.current
      ?.querySelector('[aria-current="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [active, shown]);
  const pageKey = pages.join(",");
  const clear = () => {
    pending.current?.abort();
    pending.current = null;
    setRunning(false);
    setMatches([]);
    setActive(-1);
    setShown(50);
    setMessage("");
    setFailures([]);
    onHighlights(null);
  };
  useLayoutEffect(() => {
    clear();
    return () => {
      pending.current?.abort();
      pending.current = null;
      onHighlights(null);
    };
  }, [doc, pageKey, onHighlights]);
  const navigate = (index: number, found = matches) => {
    if (!found.length) return;
    const next = (index + found.length) % found.length;
    setActive(next);
    setShown((value) => Math.max(value, next + 1));
    onNavigate(found[next].page);
    onHighlights({ matches: found, active: found[next] });
  };
  const search = async () => {
    clear();
    if (!query.trim()) return;
    const controller = new AbortController();
    pending.current = controller;
    setRunning(true);
    setMessage(`Searching 0 of ${pages.length} sheets…`);
    try {
      const result = await searchDocument(
        doc,
        pages,
        query,
        options,
        controller.signal,
        (n) => {
          if (!controller.signal.aborted)
            setMessage(`Searching ${n} of ${pages.length} sheets…`);
        },
      );
      if (controller.signal.aborted) return;
      setMatches(result.matches);
      setFailures(result.failures);
      setMessage(
        `${result.matches.length} match${result.matches.length === 1 ? "" : "es"}${result.failures.length ? " · incomplete search" : ""}`,
      );
      if (result.matches.length) navigate(0, result.matches);
    } catch (error) {
      if (!controller.signal.aborted)
        setMessage(
          `Search failed: ${error instanceof Error ? error.message : String(error)}`,
        );
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setRunning(false);
      }
    }
  };
  return (
    <div ref={panel} className="document-search" aria-label="PDF search">
      <label htmlFor="pdf-search-query">Find PDF text</label>
      <div className="search-input">
        <input
          ref={input}
          id="pdf-search-query"
          aria-label="Search PDF text"
          placeholder="Search drawing…"
          value={query}
          onChange={(e) => {
            clear();
            setQuery(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (matches.length) navigate(active + (e.shiftKey ? -1 : 1));
              else void search();
            }
          }}
        />
        <button
          aria-label="Search document"
          onClick={() => void search()}
          disabled={!query.trim()}
        >
          Find
        </button>
      </div>
      <div className="search-options">
        {(
          [
            ["matchCase", "Match case"],
            ["wholeWords", "Whole words"],
          ] as const
        ).map(([key, name]) => (
          <label key={key}>
            <input
              type="checkbox"
              checked={options[key]}
              onChange={(e) => {
                clear();
                setOptions({ ...options, [key]: e.target.checked });
              }}
            />
            {name}
          </label>
        ))}
      </div>
      {running ? (
        <button
          onClick={() => {
            clear();
            setMessage("Search canceled.");
          }}
        >
          Cancel search
        </button>
      ) : (
        <button onClick={clear} disabled={!message && !matches.length}>
          Clear search
        </button>
      )}
      <div role="status" className="search-status">
        {message}
        {matches.length > 0 && ` · ${active + 1} of ${matches.length}`}
      </div>
      {matches.length > 0 && (
        <div className="search-navigation">
          <button
            aria-label="Previous match"
            onClick={() => navigate(active - 1)}
          >
            Previous
          </button>
          <button aria-label="Next match" onClick={() => navigate(active + 1)}>
            Next
          </button>
        </div>
      )}
      {failures.length > 0 && (
        <details>
          <summary>{failures.length} sheet(s) could not be searched</summary>
          {failures.map((f) => (
            <p key={f.page}>
              Page {pages.indexOf(f.page) + 1}: {f.message}
            </p>
          ))}
        </details>
      )}
      <div className="search-results">
        {matches.slice(0, shown).map((match, i) => (
          <button
            className="search-result"
            key={`${match.page}:${match.ordinal}`}
            aria-current={i === active ? "true" : undefined}
            onClick={() => navigate(i)}
          >
            Page {pages.indexOf(match.page) + 1} · Match {match.ordinal + 1}
            <small>{match.snippet}</small>
          </button>
        ))}
        {shown < matches.length && (
          <button onClick={() => setShown(shown + 50)}>
            Show more matches
          </button>
        )}
      </div>
      {message && (
        <small>
          Embedded text only. Restore cropped sheets to search omitted text.
        </small>
      )}
    </div>
  );
}
