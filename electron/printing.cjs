const { randomUUID } = require("node:crypto");
const { BrowserWindow, session } = require("electron");

const printOrigin = "openplan://print";
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function validateRequest(input, { printRasterSize, checkPrintJobBudget }) {
  if (!Array.isArray(input?.sheets) || !input.sheets.length)
    throw new Error("The print job has no sheets.");
  let pixels = 0,
    bytes = 0;
  for (const sheet of input.sheets) {
    const { pixelWidth, pixelHeight } = printRasterSize(
      sheet?.width,
      sheet?.height,
      input.dpi,
    );
    if (!(sheet.png instanceof Uint8Array) || sheet.png.length < 33)
      throw new Error("The print job contains an invalid sheet image.");
    const header = Buffer.from(sheet.png.buffer, sheet.png.byteOffset, 24);
    if (
      !header.subarray(0, 8).equals(pngSignature) ||
      header.readUInt32BE(8) !== 13 ||
      header.toString("ascii", 12, 16) !== "IHDR" ||
      header.readUInt32BE(16) !== pixelWidth ||
      header.readUInt32BE(20) !== pixelHeight
    )
      throw new Error("A print image does not match its sheet dimensions.");
    pixels += pixelWidth * pixelHeight;
    bytes += sheet.png.length;
    checkPrintJobBudget(pixels, bytes);
  }
}

function printDocument(sheets) {
  const sizes = sheets.map(
    ({ width, height }, index) => `
    @page sheet${index} { size: ${width}pt ${height}pt; margin: 0 }
    #sheet${index} { page: sheet${index}; width: ${width}pt; height: ${height}pt }
  `,
  );
  const pages = sheets.map(
    (_, index) =>
      `<section id="sheet${index}"><img src="${index}.png" alt=""></section>`,
  );
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
  <title>OpenPlan Studio sheets</title><style>
    @page { margin: 0 }
    html, body { margin: 0; padding: 0 }
    section { display: block; break-inside: avoid; break-after: page; overflow: hidden }
    section:last-child { break-after: auto }
    img { display: block; width: 100%; height: 100% }
    ${sizes.join("\n")}
  </style></head><body>${pages.join("\n")}</body></html>`;
}

function nativeHandoff(contents, options) {
  return new Promise((resolve, reject) => {
    const interrupted = () =>
      finish(
        new Error("The print window closed before the print job finished."),
      );
    const finish = (error, result) => {
      contents.off("destroyed", interrupted);
      contents.off("render-process-gone", interrupted);
      if (error) reject(error);
      else resolve(result);
    };
    contents.once("destroyed", interrupted);
    contents.once("render-process-gone", interrupted);
    try {
      contents.print(options, (success, reason) => {
        if (success) finish(null, "submitted");
        else if (reason === "Print job canceled") finish(null, "cancelled");
        else
          finish(
            new Error(reason || "The printer could not start the print job."),
          );
      });
    } catch (error) {
      finish(error);
    }
  });
}

async function createSheetPrinter() {
  const contract = await import("./print-contract.mjs");
  const partition = session.fromPartition("openplan-print");
  let job;
  partition.setPermissionRequestHandler((_contents, _permission, callback) =>
    callback(false),
  );
  partition.setPermissionCheckHandler(() => false);
  partition.on("will-download", (event) => event.preventDefault());
  partition.webRequest.onBeforeRequest(({ url }, callback) =>
    callback({ cancel: !job?.resources.has(url) }),
  );
  partition.protocol.handle("openplan", ({ url }) => {
    const resource = job?.resources.get(url);
    if (!resource) return new Response("Not found", { status: 404 });
    return new Response(resource.body, {
      headers: {
        "Cache-Control": "no-store",
        "Content-Security-Policy":
          "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'",
        "Content-Type": resource.type,
        "X-Content-Type-Options": "nosniff",
      },
    });
  });
  return async (parent, input) => {
    if (job)
      throw new Error("Finish the current print job before starting another.");
    validateRequest(input, contract);
    const base = `${printOrigin}/${randomUUID()}`;
    const target = `${base}/index.html`;
    const resources = new Map([
      [
        target,
        { body: printDocument(input.sheets), type: "text/html; charset=utf-8" },
      ],
    ]);
    input.sheets.forEach(({ png }, index) =>
      resources.set(`${base}/${index}.png`, { body: png, type: "image/png" }),
    );
    job = { resources };
    let window;
    const destroy = () => {
      if (window && !window.isDestroyed()) window.destroy();
    };
    try {
      window = new BrowserWindow({
        parent,
        show: false,
        webPreferences: {
          session: partition,
          sandbox: true,
          nodeIntegration: false,
          contextIsolation: true,
          devTools: false,
        },
      });
      parent.once("closed", destroy);
      const contents = window.webContents;
      contents.setWindowOpenHandler(() => ({ action: "deny" }));
      contents.on("will-frame-navigate", (event) => event.preventDefault());
      await window.loadURL(target);
      await contents.executeJavaScript(
        "Promise.all(Array.from(document.images, image => image.decode())).then(() => true)",
      );
      const { width, height } = input.sheets[0];
      const microns = (points) => Math.round((points * 25_400) / 72);
      return await nativeHandoff(contents, {
        silent: false,
        printBackground: true,
        margins: { marginType: "none" },
        scaleFactor: 100,
        pageSize: { width: microns(width), height: microns(height) },
      });
    } finally {
      parent.off("closed", destroy);
      destroy();
      job = undefined;
    }
  };
}

module.exports = { createSheetPrinter };
