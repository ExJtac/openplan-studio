import SideBySideReview from "./SideBySideReview";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import App from "../App";
import BlankSheetsDialog from "../page-authoring/BlankSheetsDialog";
import type { SheetClip } from "../page-authoring/sheet-clipboard";
import ToolLibraryProvider from "./ToolLibraryProvider";
import {
  documentName,
  type DocumentActions,
  type DocumentSeed,
  type DocumentStatus,
} from "./session";
import { commandChord } from "../shell/shortcuts";
import "./documents.css";

type Entry = DocumentStatus & { id: string; seed?: DocumentSeed };
function entry(seed?: DocumentSeed): Entry {
  return {
    id: crypto.randomUUID(),
    seed,
    name: documentName(seed),
    loaded: false,
    dirty: false,
    busy: "",
  };
}
function Workspace() {
  const [sheetClip, setSheetClip] = useState<SheetClip | null>(null);
  const [newProject, setNewProject] = useState(false);
  const [documents, setDocuments] = useState(() => [entry()]);
  const [active, setActive] = useState(documents[0].id);
  const [review, setReview] = useState<{
    left: string;
    right: string;
    ids: string[];
  } | null>(null);
  const [operation, setOperation] = useState("");
  const operationRef = useRef(false);
  const [notice, setNotice] = useState("");
  const [closing, setClosing] = useState<{
    id: string;
    cleanup: boolean;
    error: string;
  } | null>(null);
  const actions = useRef(new Map<string, DocumentActions>());
  const input = useRef<HTMLInputElement>(null);
  const current = documents.find((document) => document.id === active)!;
  const blocked = !!operation || !!closing || !!review || newProject;
  const unavailable = blocked || !!current.busy || !!current.seed;
  const canCommand = () =>
    !unavailable && !document.querySelector('[role="dialog"]');
  const prepareReview = useCallback(async (id: string) => {
    const session = actions.current.get(id);
    if (!session) throw new Error("This document is no longer open.");
    return session.review();
  }, []);
  const closeReview = useCallback(() => {
    setReview(null);
    requestAnimationFrame(() =>
      document.getElementById("open-side-review")?.focus(),
    );
  }, []);
  const openReview = () => {
    if (!canCommand() || !current.loaded) return;
    const ids = documents
      .filter((item) => item.loaded || item.seed)
      .map((item) => item.id);
    setReview({
      left: active,
      right: ids.find((id) => id !== active) ?? active,
      ids,
    });
  };
  useLayoutEffect(() => {
    document
      .getElementById(`document-tab-${active}`)
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active, documents.length, current.name, !!review]);
  const onRegister = useCallback(
    (id: string, value: DocumentActions | null) => {
      if (value) actions.current.set(id, value);
      else actions.current.delete(id);
    },
    [],
  );
  const onStatus = useCallback((id: string, status: DocumentStatus) => {
    setDocuments((previous) => {
      const existing = previous.find((item) => item.id === id);
      if (
        !existing ||
        Object.entries(status).every(
          ([key, value]) => existing[key as keyof DocumentStatus] === value,
        )
      )
        return previous;
      return previous.map((item) =>
        item.id === id ? { ...item, ...status } : item,
      );
    });
  }, []);
  const onLoaded = useCallback((id: string) => {
    setDocuments((previous) =>
      previous.map((item) =>
        item.id === id ? { ...item, seed: undefined } : item,
      ),
    );
  }, []);
  const addDocuments = (seeds: DocumentSeed[]) => {
    if (!seeds.length) return;
    const additions = seeds.map(entry);
    // An unused desk has no PDF resources or edits; give its session the first file.
    if (!current.loaded && !current.seed) additions[0].id = current.id;
    setDocuments((previous) => [
      ...previous.filter((item) => item.id !== additions[0].id),
      ...additions,
    ]);
    setActive(additions[0].id);
    setNotice("");
  };
  const open = (seeds: DocumentSeed[]) => {
    if (canCommand()) addDocuments(seeds);
  };
  const newDocument = () => {
    if (!canCommand()) return;
    const next = entry();
    setDocuments((previous) => [...previous, next]);
    setActive(next.id);
  };
  const activate = (id: string, focus = false) => {
    if (!canCommand()) return;
    setActive(id);
    if (focus)
      requestAnimationFrame(() =>
        document.getElementById(`document-tab-${id}`)?.focus(),
      );
  };
  const adjacent = (direction: number) => {
    const index = documents.findIndex((item) => item.id === active);
    activate(
      documents[(index + direction + documents.length) % documents.length].id,
      true,
    );
  };
  const run = async (message: string, fn: () => Promise<void>) => {
    if (operationRef.current) return;
    operationRef.current = true;
    setOperation(message);
    setNotice("");
    try {
      await fn();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    } finally {
      operationRef.current = false;
      setOperation("");
    }
  };
  const openPicker = () => {
    if (!canCommand()) return;
    if (!window.desktop) {
      input.current?.click();
      return;
    }
    void run("Opening files…", async () => {
      const selected = await window.desktop!.openFiles();
      addDocuments(
        selected.map(
          ({ name, data }) => new File([new Uint8Array(data)], name),
        ),
      );
    });
  };
  const saveAll = () =>
    void run("Saving open projects…", async () => {
      for (const item of documents.filter((item) => item.dirty)) {
        const saved = await actions.current.get(item.id)?.save();
        if (!saved) {
          setActive(item.id);
          setNotice(
            `Save All stopped at ${item.name}. Its changes are still open.`,
          );
          return;
        }
      }
      setNotice("All edited projects saved.");
    });
  const finishClose = async (id: string) => {
    setClosing({ id, cleanup: true, error: "" });
    try {
      await actions.current.get(id)?.dispose();
      const remaining = documents.filter((item) => item.id !== id);
      if (!remaining.length) remaining.push(entry());
      setDocuments(remaining);
      if (active === id) {
        const index = documents.findIndex((item) => item.id === id);
        setActive(remaining[Math.min(index, remaining.length - 1)].id);
      }
      setClosing(null);
    } catch (error) {
      setClosing({
        id,
        cleanup: true,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  };
  const requestClose = (id: string) => {
    if (!canCommand()) return;
    const target = documents.find((item) => item.id === id);
    if (!target || target.busy || (target.seed && id === active)) return;
    if (target.dirty) {
      setActive(id);
      setClosing({ id, cleanup: false, error: "" });
    } else void run("Closing document…", () => finishClose(id));
  };
  const saveAndClose = () => {
    if (!closing) return;
    const id = closing.id;
    void run("Saving project…", async () => {
      setClosing({ id, cleanup: false, error: "" });
      if (await actions.current.get(id)?.save()) await finishClose(id);
      else
        setClosing({
          id,
          cleanup: false,
          error: "The project was not saved. Your document remains open.",
        });
    });
  };
  useLayoutEffect(() => {
    const before = (event: BeforeUnloadEvent) => {
      if (
        operationRef.current ||
        documents.some((item) => item.dirty || item.busy)
      ) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    const command = (value: DocumentCommand) => {
      if (!canCommand()) return;
      if (value === "open") openPicker();
      if (value === "review") openReview();
      if (value === "new") setNewProject(true);
      if (value === "close") requestClose(active);
      if (value === "save") void actions.current.get(active)?.save();
      if (value === "print") actions.current.get(active)?.print();
      if (value === "save-all") saveAll();
      if (value === "next") adjacent(1);
      if (value === "previous") adjacent(-1);
    };
    const keydown = (event: KeyboardEvent) => {
      let value: DocumentCommand | undefined;
      if (event.key === "Escape" && newProject) setNewProject(false);
      if (event.ctrlKey && event.key === "Tab")
        value = event.shiftKey ? "previous" : "next";
      else if ((event.ctrlKey || event.metaKey) && !event.altKey) {
        const key = event.key.toLowerCase();
        if (key === "s") value = event.shiftKey ? "save-all" : "save";
        if (!event.shiftKey) {
          if (key === "o") value = "open";
          if (key === "n") value = "new";
          if (key === "w") value = "close";
          if (key === "p" && window.desktop?.printSheets) value = "print";
        }
      }
      if (value) {
        event.preventDefault();
        command(value);
      }
      if (
        event.key === "Escape" &&
        closing &&
        !closing.cleanup &&
        !operationRef.current
      )
        setClosing(null);
    };
    const unsubscribe = window.desktop?.onDocumentCommand?.(command);
    window.addEventListener("beforeunload", before);
    window.addEventListener("keydown", keydown);
    return () => {
      unsubscribe?.();
      window.removeEventListener("beforeunload", before);
      window.removeEventListener("keydown", keydown);
    };
  });
  // The document editor shows these in its Window menu; the commands stay here.
  const windowMenu = {
    commands: [
      {
        label: "New Document Tab",
        disabled: unavailable,
        onSelect: newDocument,
      },
      {
        label: "Close Document",
        shortcut: commandChord("W"),
        disabled: unavailable,
        onSelect: () => requestClose(active),
      },
      {
        label: "Next Document",
        shortcut: "Ctrl+Tab",
        disabled: unavailable || documents.length < 2,
        onSelect: () => adjacent(1),
      },
      {
        label: "Previous Document",
        shortcut: "Ctrl+Shift+Tab",
        disabled: unavailable || documents.length < 2,
        onSelect: () => adjacent(-1),
      },
      {
        label: "Review Side by Side",
        disabled: unavailable || !current.loaded,
        onSelect: openReview,
      },
    ],
    documents: documents.map((item, index) => ({
      label: `${index + 1} ${item.name}`,
      checked: item.id === active,
      disabled: unavailable,
      onSelect: () => activate(item.id),
    })),
  };
  const tabs = (
    <div className="document-bar">
      <div role="tablist" aria-label="Open documents" className="document-tabs">
        {documents.map((item, index) => (
          <div
            className={`document-tab ${item.id === active ? "active" : ""}`}
            key={item.id}
          >
            <button
              role="tab"
              id={`document-tab-${item.id}`}
              aria-selected={item.id === active}
              aria-controls={`document-panel-${item.id}`}
              tabIndex={item.id === active ? 0 : -1}
              disabled={unavailable}
              title={item.name}
              onClick={() => activate(item.id)}
              onKeyDown={(event) => {
                const next =
                  event.key === "ArrowRight"
                    ? (index + 1) % documents.length
                    : event.key === "ArrowLeft"
                      ? (index - 1 + documents.length) % documents.length
                      : event.key === "Home"
                        ? 0
                        : event.key === "End"
                          ? documents.length - 1
                          : null;
                if (next !== null) {
                  event.preventDefault();
                  activate(documents[next].id, true);
                }
              }}
            >
              <span className="document-name">{item.name}</span>
              {item.dirty && <span aria-label="Unsaved changes">●</span>}
            </button>
            <button
              className="close-document"
              aria-label={`Close ${item.name}`}
              disabled={unavailable || !!item.busy}
              onClick={() => requestClose(item.id)}
            >
              <X size={13} />
            </button>
          </div>
        ))}
      </div>
      <button
        id="open-side-review"
        disabled={unavailable || !current.loaded}
        onClick={openReview}
      >
        Review side by side
      </button>
      <button
        aria-label="New document tab"
        title="New document tab"
        disabled={unavailable}
        onClick={newDocument}
      >
        <Plus size={16} />
      </button>
      <button
        disabled={unavailable || !documents.some((item) => item.dirty)}
        onClick={saveAll}
      >
        Save all
      </button>
    </div>
  );
  return (
    <div className="document-workspace">
      <input
        ref={input}
        aria-label="Open PDF or project"
        type="file"
        accept=".pdf,.ops"
        multiple
        hidden
        onChange={(event) => {
          open(Array.from(event.target.files ?? []));
          event.target.value = "";
        }}
      />
      <div className="document-panels" inert={blocked}>
        {documents.map((item) => (
          <App
            key={item.id}
            id={item.id}
            active={item.id === active && !review}
            blocked={blocked}
            seed={item.seed}
            tabs={tabs}
            windowMenu={windowMenu}
            onNew={() => {
              if (canCommand()) setNewProject(true);
            }}
            sheetClip={sheetClip}
            onCopySheets={setSheetClip}
            onOpen={openPicker}
            onFiles={open}
            onSample={() => open(["sample"])}
            onStatus={onStatus}
            onLoaded={onLoaded}
            onRegister={onRegister}
          />
        ))}
      </div>
      {newProject && (
        <BlankSheetsDialog
          newProject
          busy={false}
          onCancel={() => setNewProject(false)}
          onCreate={(blank) => {
            setNewProject(false);
            addDocuments([{ blank }]);
          }}
        />
      )}
      {review && (
        <SideBySideReview
          left={review.left}
          right={review.right}
          documents={documents.filter((item) => review.ids.includes(item.id))}
          prepare={prepareReview}
          onClose={closeReview}
          onEdit={(id, page) => {
            actions.current.get(id)?.navigate(page);
            setActive(id);
            setReview(null);
          }}
        />
      )}
      {(notice || operation) && (
        <div
          className="workspace-message"
          role="status"
          aria-label="Workspace status"
          inert={!!closing || !!review}
        >
          {operation || notice}
          {!operation && (
            <button
              aria-label="Dismiss workspace message"
              onClick={() => setNotice("")}
            >
              <X size={14} />
            </button>
          )}
        </div>
      )}
      {closing && (
        <div className="modal-backdrop">
          <section
            className="modal document-close"
            role="dialog"
            aria-modal="true"
            aria-labelledby="close-document-title"
            onKeyDown={(event) => {
              if (event.key !== "Tab") return;
              const buttons = Array.from(
                event.currentTarget.querySelectorAll<HTMLButtonElement>(
                  "button:not(:disabled)",
                ),
              );
              const next = event.shiftKey ? buttons.at(-1) : buttons[0];
              const boundary = event.shiftKey ? buttons[0] : buttons.at(-1);
              if (!buttons.length || document.activeElement === boundary) {
                event.preventDefault();
                next?.focus();
              }
            }}
          >
            <h2 id="close-document-title">
              {closing.cleanup
                ? "Closing document"
                : "Save changes before closing?"}
            </h2>
            <p>{documents.find((item) => item.id === closing.id)?.name}</p>
            <p>
              {closing.cleanup
                ? "Releasing this document’s PDF resources."
                : "Save an editable .ops project to keep its markups, page changes and scales."}
            </p>
            {closing.error && <p role="alert">{closing.error}</p>}
            <div className="modal-actions">
              {!closing.cleanup && (
                <>
                  <button
                    autoFocus
                    disabled={!!operation}
                    onClick={() => setClosing(null)}
                  >
                    Keep open
                  </button>
                  <button
                    disabled={!!operation}
                    onClick={() =>
                      void run("Closing document…", () =>
                        finishClose(closing.id),
                      )
                    }
                  >
                    Discard and close
                  </button>
                  <button
                    className="primary"
                    disabled={!!operation}
                    onClick={saveAndClose}
                  >
                    Save and close
                  </button>
                </>
              )}
              {closing.cleanup && closing.error && (
                <button
                  autoFocus
                  disabled={!!operation}
                  onClick={() =>
                    void run("Closing document…", () => finishClose(closing.id))
                  }
                >
                  Retry closing
                </button>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
export default function DocumentWorkspace() {
  return (
    <ToolLibraryProvider>
      <Workspace />
    </ToolLibraryProvider>
  );
}
