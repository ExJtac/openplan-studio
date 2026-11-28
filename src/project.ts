import JSZip from "jszip";
import { projectSchema, type Project } from "./model";
export async function saveProject(project: Project, pdf: Uint8Array) {
  const zip = new JSZip();
  zip.file("project.json", JSON.stringify(project, null, 2));
  zip.file("document.pdf", pdf);
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}
export async function loadProject(bytes: ArrayBuffer) {
  const zip = await JSZip.loadAsync(bytes);
  const meta = zip.file("project.json"),
    doc = zip.file("document.pdf");
  if (!meta || !doc)
    throw new Error("This project must contain project.json and document.pdf.");
  const project = projectSchema.parse(JSON.parse(await meta.async("string")));
  const pdf = await doc.async("uint8array");
  return { project, pdf };
}
export async function download(
  bytes: Uint8Array | string,
  name: string,
  type: string,
) {
  const blob = new Blob(
    [typeof bytes === "string" ? bytes : new Uint8Array(bytes)],
    { type },
  );
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
