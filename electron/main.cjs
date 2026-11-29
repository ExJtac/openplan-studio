const {
  app,
  BrowserWindow,
  protocol,
  session,
  ipcMain,
  dialog,
  Menu,
  clipboard,
} = require("electron");
const path = require("node:path");
const fs = require("node:fs/promises");
protocol.registerSchemesAsPrivileged([
  {
    scheme: "openplan",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);
let main;
async function createWindow() {
  main = new BrowserWindow({
    width: 1440,
    height: 980,
    minWidth: 980,
    minHeight: 700,
    title: "OpenPlan Studio",
    backgroundColor: "#e6ebe8",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });
  main.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  main.webContents.on("will-navigate", (event, url) => {
    if (url !== "openplan://app/index.html") event.preventDefault();
  });
  main.webContents.on("will-prevent-unload", (event) => {
    const choice = dialog.showMessageBoxSync(main, {
      type: "question",
      buttons: ["Keep editing", "Discard changes"],
      defaultId: 0,
      cancelId: 0,
      title: "Unsaved project",
      message: "Discard unsaved project changes?",
      detail:
        "Save an editable .ops project to keep your markups and page scales.",
    });
    if (choice === 1) event.preventDefault();
  });
  await main.loadURL("openplan://app/index.html");
}
app
  .whenReady()
  .then(async () => {
    protocol.handle("openplan", async (request) => {
      const url = new URL(request.url);
      if (url.hostname !== "app")
        return new Response("Not found", { status: 404 });
      const root = path.join(app.getAppPath(), "dist");
      let relative;
      try {
        relative = decodeURIComponent(url.pathname);
      } catch {
        return new Response("Invalid path", { status: 400 });
      }
      const file = path.resolve(root, "." + relative);
      if (!file.startsWith(root + path.sep))
        return new Response("Not found", { status: 404 });
      try {
        const types = {
          ".html": "text/html",
          ".js": "text/javascript",
          ".mjs": "text/javascript",
          ".css": "text/css",
          ".json": "application/json",
          ".wasm": "application/wasm",
          ".ttf": "font/ttf",
          ".png": "image/png",
          ".svg": "image/svg+xml",
        };
        return new Response(await fs.readFile(file), {
          headers: {
            "Content-Type":
              types[path.extname(file)] || "application/octet-stream",
          },
        });
      } catch {
        return new Response("Not found", { status: 404 });
      }
    });
    session.defaultSession.setPermissionRequestHandler(
      (_wc, _permission, callback) => callback(false),
    );
    session.defaultSession.setPermissionCheckHandler(() => false);
    session.defaultSession.webRequest.onBeforeRequest((details, callback) =>
      callback({
        cancel: !["openplan:", "blob:", "data:", "devtools:"].includes(
          new URL(details.url).protocol,
        ),
      }),
    );
    const trustedRequest = (event) => {
      if (
        event.sender !== main?.webContents ||
        event.senderFrame !== main.webContents.mainFrame ||
        event.senderFrame.url !== "openplan://app/index.html"
      )
        throw new Error("Untrusted desktop request");
    };
    ipcMain.handle("select-all-text", (event) => {
      trustedRequest(event);
      main.webContents.selectAll();
    });
    ipcMain.handle("write-text-clipboard", (event, text) => {
      trustedRequest(event);
      if (typeof text !== "string")
        throw new Error("Invalid text clipboard data");
      return clipboard.writeText(text);
    });
    ipcMain.handle("write-markup-clipboard", (event, text) => {
      trustedRequest(event);
      if (typeof text !== "string")
        throw new Error("Invalid markup clipboard data");
      const data = JSON.parse(text);
      if (
        data?.format !== "openplan-markups" ||
        ![1, 2].includes(data.version) ||
        !Array.isArray(data.markups)
      )
        throw new Error("Unsupported markup clipboard format");
      return clipboard.writeText(text);
    });
    ipcMain.handle("read-markup-clipboard", (event) => {
      trustedRequest(event);
      return clipboard.readText();
    });
    ipcMain.handle("save-file", async (event, input) => {
      trustedRequest(event);
      if (
        !input ||
        typeof input.name !== "string" ||
        !(input.data instanceof Uint8Array)
      )
        throw new Error("Invalid save request");
      const name = path.basename(input.name);
      const extension = path.extname(name).slice(1);
      if (
        !["pdf", "ops", "csv"].includes(extension) &&
        !name.endsWith(".optools.json")
      )
        throw new Error("Unsupported export format");
      const result = await dialog.showSaveDialog(main, {
        defaultPath: name,
        filters: [{ name: extension.toUpperCase(), extensions: [extension] }],
      });
      if (result.canceled || !result.filePath) return false;
      const temp = path.join(
        path.dirname(result.filePath),
        `.${path.basename(result.filePath)}.${require("node:crypto").randomUUID()}.tmp`,
      );
      try {
        await fs.writeFile(temp, input.data, { flag: "wx" });
        await fs.rename(temp, result.filePath);
      } finally {
        await fs.rm(temp, { force: true }).catch(() => {});
      }
      return true;
    });
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        ...(process.platform === "darwin"
          ? [
              {
                label: app.name,
                submenu: [
                  { role: "about" },
                  { type: "separator" },
                  { role: "hide" },
                  { role: "hideOthers" },
                  { role: "unhide" },
                  { type: "separator" },
                  { role: "quit" },
                ],
              },
            ]
          : []),
        { label: "File", submenu: [{ role: "close" }] },
        {
          label: "Edit",
          submenu: [
            { role: "undo" },
            { role: "redo" },
            { type: "separator" },
            { role: "cut" },
            { role: "copy" },
            { role: "paste" },
            {
              id: "select-all",
              label: "Select All",
              accelerator: "CmdOrCtrl+A",
              click: () => main?.webContents.send("select-all"),
            },
          ],
        },
        {
          label: "View",
          submenu: [
            { role: "togglefullscreen" },
            ...(!app.isPackaged ? [{ role: "toggleDevTools" }] : []),
          ],
        },
      ]),
    );
    await createWindow();
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0)
        void createWindow().catch(reportStartupError);
    });
  })
  .catch(reportStartupError);
function reportStartupError(error) {
  dialog.showErrorBox(
    "OpenPlan Studio could not start",
    error instanceof Error ? error.message : String(error),
  );
  app.quit();
}
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
