/// <reference types="vite/client" />
interface Window {
  desktop?: {
    onSelectAll(callback: () => void): () => void;
    selectAllText(): Promise<void>;
    writeTextClipboard(text: string): Promise<void>;
    writeMarkupClipboard(text: string): Promise<void>;
    readMarkupClipboard(): Promise<string>;
    saveFile(input: { data: Uint8Array; name: string }): Promise<boolean>;
  };
}

declare const __APP_VERSION__: string;
