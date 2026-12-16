import type { PDFDocumentProxy } from "pdfjs-dist";
import type { BlankSheetsOptions } from "../page-authoring/blank-sheets";
import type { SheetClip } from "../page-authoring/sheet-clipboard";
import type { Project } from "../model";
import type { ReactNode } from "react";
import type { MenuItem } from "../shell/MenuBar";

export type DocumentSeed = File | "sample" | { blank: BlankSheetsOptions };
export function documentName(seed?: DocumentSeed) {
  return seed === "sample"
    ? "Sample drawing"
    : seed && "blank" in seed
      ? seed.blank.name
      : (seed?.name ?? "Drawing desk");
}
export type DocumentStatus = {
  name: string;
  loaded: boolean;
  dirty: boolean;
  busy: string;
};
export type ReviewDocument = {
  doc: PDFDocumentProxy;
  project: Project;
  page: number;
};
export type DocumentActions = {
  review: () => Promise<ReviewDocument>;
  navigate: (page: number) => void;
  save: () => Promise<boolean | undefined>;
  print: () => void;
  dispose: () => Promise<void>;
};
export type DocumentSessionProps = {
  id: string;
  active: boolean;
  blocked: boolean;
  seed?: DocumentSeed;
  tabs: ReactNode;
  /** Workspace-owned Window menu entries: document commands, then open documents. */
  windowMenu: { commands: MenuItem[]; documents: MenuItem[] };
  onNew: () => void;
  sheetClip: SheetClip | null;
  onCopySheets: (clip: SheetClip | null) => void;
  onOpen: () => void;
  onFiles: (files: File[]) => void;
  onSample: () => void;
  onStatus: (id: string, status: DocumentStatus) => void;
  onLoaded: (id: string) => void;
  onRegister: (id: string, actions: DocumentActions | null) => void;
};

/** A document keeps ownership until PDF.js confirms worker cleanup. */
export class DocumentResources<
  T extends { loadingTask: { destroy(): Promise<void> } },
> {
  private owned = new Set<T>();
  own(document: T): T {
    this.owned.add(document);
    return document;
  }
  async release(document: T) {
    await document.loadingTask.destroy();
    this.owned.delete(document);
  }
  async dispose() {
    const results = await Promise.allSettled(
      [...this.owned].map((document) => this.release(document)),
    );
    const failures = results.filter((result) => result.status === "rejected");
    if (failures.length)
      throw new Error(
        "PDF resources could not be closed. Retry closing this document.",
      );
  }
}
