const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("desktop", {
  saveFile: (input) => ipcRenderer.invoke("save-file", input),
});
