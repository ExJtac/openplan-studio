/// <reference types="vite/client" />
type DocumentCommand =
  | "open"
  | "new"
  | "save"
  | "save-all"
  | "close"
  | "next"
  | "previous"
  | "review"
  | "print";
interface Window {
  desktop?: {
    openExternal(url: string): Promise<boolean>;
    openFiles(): Promise<{ name: string; data: Uint8Array }[]>;
    onDocumentCommand(callback: (command: DocumentCommand) => void): () => void;
    onEditCommand(
      callback: (command: "undo" | "redo" | "select-all") => void,
    ): () => void;
    editText(command: "undo" | "redo" | "select-all"): Promise<void>;
    writeTextClipboard(text: string): Promise<void>;
    writeMarkupClipboard(text: string): Promise<void>;
    readMarkupClipboard(): Promise<string>;
    saveFile(input: { data: Uint8Array; name: string }): Promise<boolean>;
    printSheets?(
      input: import("../electron/print-contract.mjs").PrintRequest,
    ): Promise<import("../electron/print-contract.mjs").PrintResult>;
  };
}

declare const __APP_VERSION__: string;
