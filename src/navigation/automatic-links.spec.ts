import { test, expect } from "@playwright/test";
import { PDFDocument, PDFName, PDFNumber, degrees } from "pdf-lib";
import fs from "node:fs/promises";
import { loadProject } from "../project";
import { readPageLinks } from "./targets";

async function fixture() {
  const pdf = await PDFDocument.create();
  for (const rotation of [0, 90]) {
    const page = pdf.addPage([500, 400]);
    page.setCropBox(20, 30, 450, 350);
    page.setRotation(degrees(rotation));
    page.node.set(PDFName.of("UserUnit"), PDFNumber.of(2));
    page.drawText("SEE A101 / A101", { x: 60, y: 300, size: 18 });
    page.drawText("A101", { x: 80, y: 100, size: 18, rotate: degrees(30) });
    page.drawText("A1010", { x: 250, y: 200, size: 18 });
  }
  return pdf.save();
}

test("automatic reference links use glyph geometry, review selection, avoid duplicates, undo as a batch and survive export/reopen", async ({
  page,
}, info) => {
  const original = await fixture();
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "Automatic.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(original),
  });
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  const auto = page.getByRole("dialog", { name: "Automatic PDF links" });
  await page
    .getByRole("button", { name: "Automatic links", exact: true })
    .click();
  await auto.getByLabel("Reference text", { exact: true }).fill("A101");
  await auto.getByLabel("Destination sheet").selectOption("1");
  await auto
    .getByRole("button", { name: "Preview links", exact: true })
    .click();
  await expect(auto.getByRole("status")).toContainText("6 candidate links");
  await auto.getByLabel("Link candidate 6", { exact: true }).uncheck();
  await page.setViewportSize({ width: 980, height: 700 });
  await auto.getByLabel("Link candidates", { exact: true }).evaluate((e) => {
    e.scrollTop = 0;
  });
  await auto
    .getByRole("button", { name: "Create 5 links", exact: true })
    .scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("automatic-link-review.png") });
  await auto
    .getByRole("button", { name: "Create 5 links", exact: true })
    .click();
  await expect(auto).toBeHidden();
  await expect(
    page.getByRole("link", { name: "PDF link: A101", exact: true }),
  ).toHaveCount(3);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(
    page.getByRole("link", { name: "PDF link: A101", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(
    page.getByRole("link", { name: "PDF link: A101", exact: true }),
  ).toHaveCount(3);
  await page
    .getByRole("button", { name: "Automatic links", exact: true })
    .click();
  await auto.getByLabel("Reference text", { exact: true }).fill("A101");
  await auto
    .getByRole("button", { name: "Preview links", exact: true })
    .click();
  await expect(auto.getByRole("status")).toContainText("1 candidate links");
  await expect(auto.getByRole("status")).toContainText("5 overlapping");
  // Editing the rule invalidates its preview; closing never creates links.
  await auto.getByLabel("Reference text", { exact: true }).fill("A1010");
  await expect(
    auto.getByRole("button", { name: /Create \d+ links/ }),
  ).toHaveCount(0);
  await auto.getByRole("button", { name: "Close", exact: true }).click();
  const saving = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  const saved = info.outputPath("automatic.ops");
  await (await saving).saveAs(saved);
  const snapshot = await loadProject(
    Uint8Array.from(await fs.readFile(saved)).buffer,
  );
  expect(Object.values(snapshot.originals)).toEqual([original]);
  const pdf = await PDFDocument.load(snapshot.pdf);
  const first = readPageLinks(pdf, 0).links;
  expect(first).toHaveLength(3);
  expect(readPageLinks(pdf, 1).links).toHaveLength(2);
  expect(first[0].rect[0]).toBeGreaterThan(80);
  expect(first[0].rect[2] - first[0].rect[0]).toBeLessThan(60);
  expect(
    first[2].regions[0].some(
      (p, i, ps) => p.x !== ps[(i + 1) % 4].x && p.y !== ps[(i + 1) % 4].y,
    ),
  ).toBe(true);
  for (const mode of ["annotations", "flattened"]) {
    await page.getByLabel("PDF export mode").selectOption(mode);
    const exporting = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export PDF", exact: true }).click();
    const file = info.outputPath(`${mode}.pdf`);
    await (await exporting).saveAs(file);
    expect(
      readPageLinks(await PDFDocument.load(await fs.readFile(file)), 0).links,
    ).toHaveLength(3);
  }
  await page.getByLabel("Open PDF or project").setInputFiles(saved);
  await expect(
    page.getByText("Document opened locally", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("link", { name: "PDF link: A101", exact: true })
    .first()
    .click();
  await expect(page.getByTestId("drawing-surface")).toHaveAttribute(
    "data-source-page",
    "2",
  );
  await page
    .getByRole("button", { name: "Previous view", exact: true })
    .click();
  await expect(page.getByTestId("drawing-surface")).toHaveAttribute(
    "data-source-page",
    "1",
  );
});

test("external PDF destinations can be authored and canceled without leaving the drawing or modifying history", async ({
  page,
}, info) => {
  await page.goto("/");
  await page.getByLabel("Open PDF or project").setInputFiles({
    name: "External.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await fixture()),
  });
  await page
    .getByRole("button", { name: "Automatic links", exact: true })
    .click();
  const auto = page.getByRole("dialog", { name: "Automatic PDF links" });
  await auto.getByLabel("Reference text", { exact: true }).fill("A101");
  await auto.getByLabel("Link destination").selectOption("uri");
  await auto
    .getByLabel("External URL", { exact: true })
    .fill("https://example.com/specification.pdf#page=8");
  await auto
    .getByRole("button", { name: "Preview links", exact: true })
    .click();
  await auto
    .getByRole("button", { name: "Create 6 links", exact: true })
    .click();
  await expect(auto).toBeHidden();
  let prompt = "";
  page.once("dialog", async (d) => {
    prompt = d.message();
    await d.dismiss();
  });
  await page
    .getByRole("link", { name: "PDF link: A101", exact: true })
    .first()
    .click();
  await expect.poll(() => prompt).toContain("specification.pdf#page=8");
  await expect(
    page.getByRole("button", { name: "Previous view", exact: true }),
  ).toBeDisabled();
  const editor = page.getByRole("dialog", { name: "Edit PDF navigation" });
  await page
    .getByRole("button", { name: "Edit PDF links", exact: true })
    .click();
  await editor.getByLabel("Destination action").selectOption("uri");
  await expect(editor.getByLabel("External URL", { exact: true })).toHaveValue(
    "https://example.com/specification.pdf#page=8",
  );
  await editor
    .getByLabel("External URL", { exact: true })
    .fill("https://example.com/revised.pdf#page=2");
  await editor.getByRole("button", { name: "Apply link", exact: true }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  const file = info.outputPath("external.ops");
  await (await download).saveAs(file);
  const saved = await loadProject(
    Uint8Array.from(await fs.readFile(file)).buffer,
  );
  expect(
    readPageLinks(await PDFDocument.load(saved.pdf), 0).links[0].target,
  ).toEqual({ kind: "uri", url: "https://example.com/revised.pdf#page=2" });
});

test("automatic scanning releases canceled text streams, reports partial sheets and respects PDF permissions", async ({
  page,
}) => {
  await page.goto("/");
  const bytes = Array.from(await fixture());
  const result = await page.evaluate(async (bytes) => {
    const { openPDF } = await import("/src/pdf.tsx" as string);
    const { previewAutomaticLinks } = await import(
      "/src/navigation/automatic-links.ts" as string
    );
    const doc = await openPDF(new Uint8Array(bytes));
    const realPermissions = doc.getPermissions.bind(doc),
      realPage = doc.getPage.bind(doc);
    const options = {
      doc,
      pages: [0, 1],
      query: "A101",
      options: { matchCase: false, wholeWords: true },
      target: { kind: "page", page: 1, view: { kind: "Fit" } },
      links: () => ({ links: [] }),
      crops: {},
      progress: () => {},
    };
    try {
      const first = await realPage(1),
        originalStream = first.streamTextContent.bind(first);
      let canceled = false,
        started = false;
      const controller = new AbortController();
      first.streamTextContent = () =>
        new ReadableStream({
          start() {
            started = true;
            setTimeout(() => controller.abort(), 0);
          },
          cancel() {
            canceled = true;
          },
        });
      let aborted = false;
      try {
        await previewAutomaticLinks({ ...options, signal: controller.signal });
      } catch {
        aborted = controller.signal.aborted;
      }
      first.streamTextContent = originalStream;
      await new Promise((resolve) => setTimeout(resolve, 0));
      const orphanLayers = document.querySelectorAll(
        "body > .pdf-text-layer",
      ).length;
      doc.getPage = async (number: number) => {
        if (number === 2) throw new Error("Unreadable second sheet");
        return realPage(number);
      };
      const partial = await previewAutomaticLinks({
        ...options,
        signal: new AbortController().signal,
      });
      doc.getPage = realPage;
      doc.getPermissions = async () => new Set([32]); // MODIFY_ANNOTATIONS, without COPY.
      const restricted = await previewAutomaticLinks({
        ...options,
        signal: new AbortController().signal,
      });
      doc.getPermissions = async () => new Set([16]); // COPY, without MODIFY_ANNOTATIONS.
      let refused = "";
      try {
        await previewAutomaticLinks({
          ...options,
          signal: new AbortController().signal,
        });
      } catch (e) {
        refused = String(e);
      }
      doc.getPermissions = realPermissions;
      return {
        started,
        canceled,
        aborted,
        orphanLayers,
        partial: {
          examined: partial.examined,
          failures: partial.failures,
          count: partial.candidates.length,
        },
        snippets: restricted.candidates.map(
          (c: { snippet: string }) => c.snippet,
        ),
        refused,
      };
    } finally {
      await doc.loadingTask.destroy();
    }
  }, bytes);
  expect(result).toMatchObject({
    started: true,
    canceled: true,
    aborted: true,
    orphanLayers: 0,
    partial: {
      examined: 1,
      count: 3,
      failures: [{ page: 1, message: "Unreadable second sheet" }],
    },
  });
  expect(result.snippets).toEqual(
    Array(6).fill("Text preview restricted by this PDF"),
  );
  expect(result.refused).toContain("restricts annotations");
});
