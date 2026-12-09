const {
  app,
  BrowserWindow,
  protocol,
  session,
  ipcMain,
  dialog,
  Menu,
  clipboard,
  shell,
} = require("electron");
const path = require("node:path");
const fs = require("node:fs/promises");
const { createSheetPrinter } = require("./printing.cjs");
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
    title: "OpenPlan Studio — Open-source PDF Review & Takeoff",
    backgroundColor: "#e6ebe8",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });
  // One owner for native edit shortcuts: prevent both renderer key handlers and
  // menu accelerators from dispatching the same undo/redo operation twice.
  const contents = main.webContents;
  contents.on("before-input-event", (event, input) => {
    if (
      input.type !== "keyDown" ||
      input.alt ||
      (!input.control && !input.meta)
    )
      return;
    const key = input.key.toLowerCase();
    const documentCommand =
      key === "tab" && input.control
        ? input.shift
          ? "previous"
          : "next"
        : key === "s"
          ? input.shift
            ? "save-all"
            : "save"
          : !input.shift && key === "o"
            ? "open"
            : !input.shift && key === "n"
              ? "new"
              : !input.shift && key === "p"
                ? "print"
                : !input.shift && key === "w"
                  ? "close"
                  : null;
    if (documentCommand) {
      event.preventDefault();
      contents.send("document-command", documentCommand);
      return;
    }
    const command =
      key === "a"
        ? "select-all"
        : key === "z"
          ? input.shift
            ? "redo"
            : "undo"
          : key === "y"
            ? "redo"
            : null;
    if (command) {
      event.preventDefault();
      contents.send("edit-command", command);
    }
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
      title: "Close workspace",
      message: "Close all documents and discard unsaved changes?",
      detail:
        "Documents have unsaved changes or an operation is still running. Keep editing to finish operations and save editable .ops projects.",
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
      const root = app.isPackaged
        ? path.join(app.getAppPath(), "dist")
        : require("../scripts/artifacts.cjs").artifactPaths().dist;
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
    const printSheets = await createSheetPrinter();
    ipcMain.handle("print-sheets", (event, input) => {
      trustedRequest(event);
      return printSheets(main, input);
    });
    ipcMain.handle("open-external", async (event, value) => {
      trustedRequest(event);
      const { externalURL } = await import("./external-url.mjs");
      const url = externalURL(value);
      if (process.platform === "win32" && url.length > 2081)
        throw new Error(
          "This URL exceeds the Windows browser handoff limit of 2081 characters.",
        );
      const choice = await dialog.showMessageBox(main, {
        type: "question",
        title: "Open external PDF link",
        message: "Open this link in your default browser?",
        detail: url,
        buttons: ["Cancel", "Open link"],
        defaultId: 0,
        cancelId: 0,
      });
      if (choice.response !== 1) return false;
      await shell.openExternal(url);
      return true;
    });
    ipcMain.handle("open-files", async (event) => {
      trustedRequest(event);
      const result = await dialog.showOpenDialog(main, {
        title: "Open PDFs or projects",
        properties: ["openFile", "multiSelections"],
        filters: [
          { name: "PDFs and OpenPlan projects", extensions: ["pdf", "ops"] },
        ],
      });
      if (result.canceled) return [];
      const files = [];
      for (const selected of result.filePaths) {
        files.push({
          name: path.basename(selected),
          data: await fs.readFile(selected),
        });
      }
      return files;
    });
    ipcMain.handle("edit-text", (event, command) => {
      trustedRequest(event);
      if (!["undo", "redo", "select-all"].includes(command))
        throw new Error("Unsupported text editing command");
      main.webContents[command === "select-all" ? "selectAll" : command]();
    });
    ipcMain.handle("write-text-clipboard", (event, text) => {
      trustedRequest(event);
      if (typeof text !== "string")
        throw new Error("Invalid text clipboard data");
      return clipboard.writeText(text);
    });
    ipcMain.handle("write-markup-clipboard", (event, text) => {
      trustedRequest(event);
      if (typeof text !== "string" || text.length > 24 * 1024 * 1024)
        throw new Error("Invalid or oversized markup clipboard data");
      const data = JSON.parse(text);
      if (
        data?.format !== "openplan-markups" ||
        ![1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17].includes(
          data.version,
        ) ||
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
        {
          label: "File",
          submenu: [
            ...[
              ["new", "New Document Tab", "CmdOrCtrl+N"],
              ["open", "Open PDFs or Projects…", "CmdOrCtrl+O"],
              ["save", "Save Project…", "CmdOrCtrl+S"],
              ["save-all", "Save All Edited Projects…", "CmdOrCtrl+Shift+S"],
              ["print", "Print Sheets…", "CmdOrCtrl+P"],
              ["close", "Close Document", "CmdOrCtrl+W"],
              ["next", "Next Document", "Ctrl+Tab"],
              ["previous", "Previous Document", "Ctrl+Shift+Tab"],
            ].map(([command, label, accelerator]) => ({
              id: `document-${command}`,
              label,
              accelerator,
              click: () => main?.webContents.send("document-command", command),
            })),
            { type: "separator" },
            {
              role: "close",
              label: "Close Window",
              accelerator: "CmdOrCtrl+Shift+W",
            },
          ],
        },
        {
          label: "Edit",
          submenu: [
            {
              id: "undo",
              label: "Undo",
              accelerator: "CmdOrCtrl+Z",
              click: () => main?.webContents.send("edit-command", "undo"),
            },
            {
              id: "redo",
              label: "Redo",
              accelerator:
                process.platform === "darwin" ? "CmdOrCtrl+Shift+Z" : "Ctrl+Y",
              click: () => main?.webContents.send("edit-command", "redo"),
            },
            { type: "separator" },
            { role: "cut" },
            { role: "copy" },
            { role: "paste" },
            {
              id: "select-all",
              label: "Select All",
              accelerator: "CmdOrCtrl+A",
              click: () => main?.webContents.send("edit-command", "select-all"),
            },
          ],
        },
        {
          label: "View",
          submenu: [
            {
              id: "document-review",
              label: "Side-by-Side Review…",
              click: () => main?.webContents.send("document-command", "review"),
            },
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
