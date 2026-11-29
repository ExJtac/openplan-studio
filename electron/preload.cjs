const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("desktop", {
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
});
