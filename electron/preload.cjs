const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("desktop", {
  writeMarkupClipboard: (text) =>
    ipcRenderer.invoke("write-markup-clipboard", text),
  readMarkupClipboard: () => ipcRenderer.invoke("read-markup-clipboard"),
  saveFile: (input) => ipcRenderer.invoke("save-file", input),
});
