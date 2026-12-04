const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("desktop", {
  openExternal: (url) => ipcRenderer.invoke("open-external", url),
  openFiles: () => ipcRenderer.invoke("open-files"),
  onDocumentCommand: (callback) => {
    const listener = (_event, command) => callback(command);
    ipcRenderer.on("document-command", listener);
    return () => ipcRenderer.removeListener("document-command", listener);
  },
  onEditCommand: (callback) => {
    const listener = (_event, command) => callback(command);
    ipcRenderer.on("edit-command", listener);
    return () => ipcRenderer.removeListener("edit-command", listener);
  },
  editText: (command) => ipcRenderer.invoke("edit-text", command),
  writeTextClipboard: (text) =>
    ipcRenderer.invoke("write-text-clipboard", text),
  writeMarkupClipboard: (text) =>
    ipcRenderer.invoke("write-markup-clipboard", text),
  readMarkupClipboard: () => ipcRenderer.invoke("read-markup-clipboard"),
  saveFile: (input) => ipcRenderer.invoke("save-file", input),
  printSheets: (input) => ipcRenderer.invoke("print-sheets", input),
});
