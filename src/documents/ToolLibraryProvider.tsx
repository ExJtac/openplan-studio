import { createContext, useContext, useState, type ReactNode } from "react";
import {
  emptyToolLibrary,
  readToolLibrary,
  type SavedTool,
} from "../tool-library";

function useLibraryState() {
  const [initial] = useState(() => {
    try {
      return { library: readToolLibrary(localStorage), error: "" };
    } catch (error) {
      return {
        library: emptyToolLibrary(),
        error:
          error instanceof Error
            ? error.message
            : "Tool library could not be read.",
      };
    }
  });
  const [library, setLibrary] = useState(initial.library);
  const [libraryError, setLibraryError] = useState(initial.error);
  const [recentTools, setRecentTools] = useState<SavedTool[]>([]);
  return {
    library,
    setLibrary,
    libraryError,
    setLibraryError,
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
