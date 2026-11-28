/// <reference types="vite/client" />
interface Window {
  desktop?: {
    saveFile(input: { data: Uint8Array; name: string }): Promise<boolean>;
  };
}
