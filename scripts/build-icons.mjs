import { createCanvas, loadImage } from "@napi-rs/canvas";
import { mkdir, readFile, writeFile } from "node:fs/promises";
await mkdir("build", { recursive: true });
const canvas = createCanvas(1024, 1024);
const ctx = canvas.getContext("2d");
ctx.drawImage(await loadImage(await readFile("public/icon.svg")), 0, 0);
await writeFile("build/icon.png", canvas.toBuffer("image/png"));
