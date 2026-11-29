const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("desktop", {
  onSelectAll: (callback) => {
    const listener = () => callback();
    ipcRenderer.on("select-all", listener);
    return () => ipcRenderer.removeListener("select-all", listener);
  },
  selectAllText: () => ipcRenderer.invoke("select-all-text"),
  writeTextClipboard: (text) =>
    ipcRenderer.invoke("write-text-clipboard", text),
  writeMarkupClipboard: (text) =>
    ipcRenderer.invoke("write-markup-clipboard", text),
  readMarkupClipboard: () => ipcRenderer.invoke("read-markup-clipboard"),
  saveFile: (input) => ipcRenderer.invoke("save-file", input),
});
