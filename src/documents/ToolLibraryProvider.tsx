import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import {
  emptyToolLibrary,
  readToolLibrary,
  type SavedTool,
} from "../tool-library";
import type { ImageAssets } from "../image-markup/assets";
import { prepareImageAssets } from "../image-markup/rendition";

export type RecentTools = { tools: SavedTool[]; imageAssets?: ImageAssets };

function useLibraryState() {
  const [library, setLibrary] = useState(emptyToolLibrary);
  const [libraryError, setLibraryError] = useState("");
  const [libraryPending, setLibraryPending] = useState(true);
  const [recentTools, setRecentTools] = useState<RecentTools>({ tools: [] });
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const stored = readToolLibrary(localStorage);
        await prepareImageAssets(stored.imageAssets);
        if (active) setLibrary(stored);
      } catch (error) {
        if (active)
          setLibraryError(
            error instanceof Error
              ? error.message
              : "Tool library could not be read.",
          );
      } finally {
        if (active) setLibraryPending(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);
  return {
    library,
    setLibrary,
    libraryError,
    setLibraryError,
    libraryPending,
    recentTools,
    setRecentTools,
  };
}
const LibraryContext = createContext<ReturnType<typeof useLibraryState> | null>(
  null,
);
export function useToolLibrary() {
  const state = useContext(LibraryContext);
  if (!state) throw new Error("Tool library requires a workspace.");
  return state;
}
export default function ToolLibraryProvider({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <LibraryContext.Provider value={useLibraryState()}>
      {children}
    </LibraryContext.Provider>
  );
}
