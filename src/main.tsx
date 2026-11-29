import React from "react";
import { createRoot } from "react-dom/client";
import DocumentWorkspace from "./documents/Workspace";
import "./style.css";
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <DocumentWorkspace />
  </React.StrictMode>,
);
