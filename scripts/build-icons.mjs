import { createCanvas, loadImage } from "@napi-rs/canvas";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { ensureArtifacts } from "./artifacts.cjs";
import path from "node:path";
const artifacts = ensureArtifacts();
await mkdir(artifacts.build, { recursive: true });
const canvas = createCanvas(1024, 1024);
const ctx = canvas.getContext("2d");
ctx.drawImage(await loadImage(await readFile("public/icon.svg")), 0, 0);
await writeFile(
  path.join(artifacts.build, "icon.png"),
  canvas.toBuffer("image/png"),
);
