import { expect, test } from "vitest";
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFString,
} from "pdf-lib";
import { bookmarkPDF } from "../../tests/fixtures/bookmarks";
import { cropFixture } from "../../tests/fixtures/crops";
import { emptyProject } from "../model";
import { readBookmarks, readOutline } from "../bookmarks";
import { loadProject, saveProject, type DocumentSnapshot } from "../project";
import { prepareRenderingSource } from "../rendering-source";
import { organizePDFPages } from "../page-export";
import { duplicateSheets } from "../page-authoring/duplicate-sheets";
import { editNavigation } from "./authoring";
import { readPageLinks } from "./targets";
import { navigationFixture } from "./navigation-fixture";
const snapshot = (pdf: Uint8Array): DocumentSnapshot => ({
  pdf,
  project: emptyProject("navigation.pdf"),
  originals: {},
});

test("bookmark edits preserve unknown actions, unicode, closed hierarchy counts, originals and archive roundtrips", async () => {
  const f = await bookmarkPDF();
  f.group.set(PDFName.of("Count"), PDFNumber.of(-6));
  f.children[4].set(PDFName.of("C"), f.pdf.context.obj([1, 0, 0]));
  const current = snapshot(await f.pdf.save());
  const renamed = await editNavigation(current, {
    kind: "bookmark",
    id: 5,
    title: "Reference Ω",
    parent: 0,
    position: 0,
  });
  const parsed = await PDFDocument.load(renamed.pdf),
    tree = readOutline(parsed);
  expect(tree.entries[1].title).toBe("Reference Ω");
  expect(tree.entries[1].target).toEqual({
    kind: "uri",
    url: "https://example.com/",
  });
  expect(
    tree.nodes
      .get(1)!
      .dict.lookup(PDFName.of("A"), PDFDict)
      .lookup(PDFName.of("URI"), PDFString)
      .decodeText(),
  ).toBe("https://example.com/");
  expect(tree.nodes.get(1)!.dict.get(PDFName.of("C"))?.toString()).toBe(
    "[ 1 0 0 ]",
  );
  expect(
    tree.nodes.get(0)!.dict.lookup(PDFName.of("Count"), PDFNumber).asNumber(),
  ).toBe(-6);
  expect(tree.root!.lookup(PDFName.of("Count"), PDFNumber).asNumber()).toBe(1);
  const moved = await editNavigation(renamed, {
    kind: "bookmark",
    id: 1,
    title: "Local reference Ω",
    parent: null,
    position: 0,
    target: {
      kind: "page",
      page: 2,
      view: { kind: "XYZ", left: null, top: 250, zoom: 2 },
    },
  });
  const result = readOutline(await PDFDocument.load(moved.pdf));
  expect(result.entries[0]).toMatchObject({
    title: "Local reference Ω",
    depth: 0,
    parent: null,
    target: {
      kind: "page",
      page: 2,
      view: { kind: "XYZ", left: null, top: 250, zoom: 2 },
    },
  });
  expect(result.nodes.get(0)!.dict.has(PDFName.of("A"))).toBe(false);
  expect(moved.project.documentDigest).not.toBe(renamed.project.documentDigest);
  expect(Object.values(moved.originals)).toEqual([current.pdf]);
  const archive = await loadProject(
    (await saveProject(moved.project, moved.pdf, moved.originals))
      .buffer as ArrayBuffer,
  );
  expect(archive).toEqual(moved);
  expect(current.project.sourceDocuments).toBeUndefined();
});

test("create, nest, reorder and delete bookmark branches without changing destination identity during sheet export", async () => {
  const f = await navigationFixture();
  let current = snapshot(f.bytes);
  current = await editNavigation(current, {
    kind: "bookmark",
    id: null,
    title: "Set",
    parent: null,
    position: 0,
    target: { kind: "group" },
  });
  current = await editNavigation(current, {
    kind: "bookmark",
    id: 1,
    title: "Detail",
    parent: 0,
    position: 0,
  });
  const parsed = await PDFDocument.load(current.pdf);
  expect(readBookmarks(parsed).entries.slice(0, 2)).toMatchObject([
    { title: "Set", parent: null },
    { title: "Detail", parent: 0, target: { page: 1 } },
  ]);
  organizePDFPages(parsed, [1, 0]);
  expect(
    readBookmarks(await PDFDocument.load(await parsed.save())).entries[1]
      .target,
  ).toMatchObject({ page: 0, view: { kind: "XYZ", zoom: 2 } });
  const deleted = await editNavigation(current, {
    kind: "delete-bookmark",
    id: 0,
  });
  expect(
    readBookmarks(await PDFDocument.load(deleted.pdf)).entries.some((b) =>
      ["Set", "Detail"].includes(b.title),
    ),
  ).toBe(false);
  expect(Object.values(deleted.originals)).toEqual([f.bytes]);
  await expect(
    editNavigation(current, {
      kind: "bookmark",
      id: 0,
      title: "Cycle",
      parent: 1,
      position: 0,
    }),
  ).rejects.toThrow("descendants");
  await expect(
    editNavigation(current, {
      kind: "bookmark",
      id: 1,
      title: "Bad",
      parent: null,
      position: 99,
    }),
  ).rejects.toThrow("position");
});

test("malformed hierarchy, invalid destinations, excluded sheets and invalid rectangles fail without altering inputs", async () => {
  const f = await bookmarkPDF();
  f.children.at(-1)!.set(PDFName.of("Next"), f.refs[0]);
  const bad = snapshot(await f.pdf.save()),
    before = Uint8Array.from(bad.pdf);
  await expect(
    editNavigation(bad, { kind: "delete-bookmark", id: 0 }),
  ).rejects.toThrow("cyclic");
  expect(bad.pdf).toEqual(before);
  const incomplete = await bookmarkPDF();
  const root = incomplete.pdf.catalog.lookup(PDFName.of("Outlines"), PDFDict);
  root.delete(PDFName.of("First"));
  const incompleteSnapshot = snapshot(await incomplete.pdf.save());
  await expect(
    editNavigation(incompleteSnapshot, {
      kind: "bookmark",
      id: null,
      title: "New",
      parent: null,
      position: 0,
      target: { kind: "group" },
    }),
  ).rejects.toThrow("incomplete");
  const blank = await PDFDocument.create();
  blank.addPage();
  const created = await editNavigation(snapshot(await blank.save()), {
    kind: "bookmark",
    id: null,
    title: "First",
    parent: null,
    position: 0,
    target: { kind: "page", page: 0, view: { kind: "Fit" } },
  });
  expect(
    readBookmarks(await PDFDocument.load(created.pdf)).entries,
  ).toMatchObject([
    { title: "First", target: { page: 0, view: { kind: "Fit" } } },
  ]);
  const good = snapshot((await navigationFixture()).bytes);
  await expect(
    editNavigation(good, {
      kind: "link",
      page: 0,
      id: null,
      label: "Bad",
      rect: [0, 0, 0, 10],
      target: { kind: "page", page: 1, view: { kind: "Fit" } },
    }),
  ).rejects.toThrow("positive");
  await expect(
    editNavigation(good, {
      kind: "bookmark",
      id: 0,
      title: "Bad",
      parent: null,
      position: 0,
      target: {
        kind: "page",
        page: 1,
        view: { kind: "FitR", left: 10, bottom: 10, right: 0, top: 20 },
      },
    }),
  ).rejects.toThrow("valid destination");
  good.project.pageOrder = [0];
  await expect(
    editNavigation(good, {
      kind: "bookmark",
      id: 0,
      title: "Bad",
      parent: null,
      position: 0,
      target: { kind: "page", page: 1, view: { kind: "Fit" } },
    }),
  ).rejects.toThrow("included");
});

test("link labels preserve quadrilaterals/actions; replacement removes old chains and shared annotations remain independent", async () => {
  const f = await navigationFixture();
  const annots = f.index.node.lookup(PDFName.of("Annots"), PDFArray),
    dict = f.pdf.context.lookup(annots.get(0), PDFDict);
  dict.set(
    PDFName.of("QuadPoints"),
    f.pdf.context.obj([40, 350, 100, 350, 100, 390, 40, 390]),
  );
  dict.set(
    PDFName.of("AA"),
    f.pdf.context.obj({
      E: { S: "JavaScript", JS: PDFString.of("never execute") },
    }),
  );
  // A shared source dictionary/array must not make a sheet-local edit affect a neighbor.
  f.detail.node.set(PDFName.of("Annots"), annots);
  const source = snapshot(await f.pdf.save());
  const renamed = await editNavigation(source, {
    kind: "link",
    page: 0,
    id: 0,
    label: "Renamed",
  });
  let parsed = await PDFDocument.load(renamed.pdf);
  expect(readPageLinks(parsed, 0).links[0].regions[0]).toHaveLength(4);
  expect(readPageLinks(parsed, 1).links[0].label).toBe("Detail callout");
  const original = parsed.context.lookup(
    parsed.getPage(0).node.Annots()!.get(0),
    PDFDict,
  );
  expect(original.has(PDFName.of("QuadPoints"))).toBe(true);
  expect(original.has(PDFName.of("AA"))).toBe(true);
  const changed = await editNavigation(renamed, {
    kind: "link",
    page: 0,
    id: 0,
    label: "Retargeted",
    rect: [10, 20, 80, 100],
    target: {
      kind: "page",
      page: 1,
      view: { kind: "FitR", left: 300, bottom: 300, right: 600, top: 550 },
    },
  });
  parsed = await PDFDocument.load(changed.pdf);
  const modified = parsed.context.lookup(
    parsed.getPage(0).node.Annots()!.get(0),
    PDFDict,
  );
  expect(modified.has(PDFName.of("QuadPoints"))).toBe(false);
  expect(modified.has(PDFName.of("AA"))).toBe(false);
  expect(readPageLinks(parsed, 0).links[0]).toMatchObject({
    rect: [10, 20, 80, 100],
    target: { page: 1, view: { kind: "FitR" } },
  });
  const deleted = await editNavigation(changed, {
    kind: "delete-link",
    page: 0,
    id: 0,
  });
  parsed = await PDFDocument.load(deleted.pdf);
  expect(readPageLinks(parsed, 0).links.map((l) => l.label)).toEqual([
    "External reference",
  ]);
  expect(readPageLinks(parsed, 1).links).toHaveLength(2);
});

test("navigation authoring retains calibrated native markup bindings through render, save and sheet duplication", async () => {
  const f = await cropFixture();
  const current = { pdf: f.source, project: f.project, originals: {} };
  const next = await editNavigation(current, {
    kind: "link",
    page: 0,
    id: null,
    label: "Detail",
    rect: [150, 150, 250, 200],
    target: { kind: "page", page: 1, view: { kind: "Fit" } },
  });
  expect(next.project.markups).toEqual(current.project.markups);
  expect(next.project.scales).toEqual(current.project.scales);
  const rendered = await PDFDocument.load(
    (await prepareRenderingSource(next.pdf, next.project)).bytes,
  );
  expect(rendered.getPage(0).node.Annots()?.size()).toBe(1);
  expect(readPageLinks(rendered, 0).links[0].label).toBe("Detail");
  const copied = await duplicateSheets(next, [0]);
  expect(
    readPageLinks(await PDFDocument.load(copied.snapshot.pdf), 4).links[0]
      .target,
  ).toMatchObject({ page: 1 });
  expect(Object.values(copied.snapshot.originals)).toEqual([f.source]);
});

test("external destinations and atomic automatic batches preserve originals and reject unsafe or malformed targets", async () => {
  const current = snapshot((await navigationFixture()).bytes);
  const rect: [number, number, number, number] = [20, 20, 100, 40];
  const quads = [
    { x: 20, y: 40 },
    { x: 100, y: 40 },
    { x: 20, y: 20 },
    { x: 100, y: 20 },
  ];
  const url = "https://example.com/drawings.pdf#page=3";
  const changed = await editNavigation(current, {
    kind: "links",
    links: [
      {
        kind: "link",
        page: 0,
        id: null,
        label: "A101",
        rect,
        quads,
        target: { kind: "uri", url },
      },
      {
        kind: "link",
        page: 1,
        id: null,
        label: "A101",
        rect,
        quads,
        target: { kind: "page", page: 0, view: { kind: "Fit" } },
      },
    ],
  });
  const parsed = await PDFDocument.load(changed.pdf);
  expect(readPageLinks(parsed, 0).links.at(-1)).toMatchObject({
    target: { kind: "uri", url },
    regions: [expect.any(Array)],
  });
  expect(readPageLinks(parsed, 1).links.at(-1)?.target).toMatchObject({
    kind: "page",
    page: 0,
  });
  expect(Object.values(changed.originals)).toEqual([current.pdf]);
  const marked = await editNavigation(changed, {
    kind: "bookmark",
    id: null,
    title: "Specification",
    parent: null,
    position: 0,
    target: { kind: "uri", url },
  });
  expect(
    readBookmarks(await PDFDocument.load(marked.pdf)).entries[0].target,
  ).toEqual({ kind: "uri", url });
  for (const unsafe of [
    "javascript:alert(1)",
    "file:///private/report.pdf",
    "https://user:secret@example.com/",
    "https://example.com/\nfoo",
    "other.pdf",
    "https://example.com/\\foo",
  ])
    await expect(
      editNavigation(current, {
        kind: "link",
        page: 0,
        id: null,
        label: "Unsafe",
        rect,
        target: { kind: "uri", url: unsafe },
      }),
    ).rejects.toThrow();
  await expect(
    editNavigation(current, {
      kind: "links",
      links: [
        {
          kind: "link",
          page: 0,
          id: null,
          label: "valid",
          rect,
          target: { kind: "uri", url },
        },
        {
          kind: "link",
          page: 1,
          id: null,
          label: "invalid",
          rect,
          quads: [...quads.slice(0, 3), { x: 110, y: 20 }],
          target: { kind: "uri", url },
        },
      ],
    }),
  ).rejects.toThrow("fit within");
  expect(current.originals).toEqual({});
  expect(
    readPageLinks(await PDFDocument.load(current.pdf), 0).links,
  ).toHaveLength(2);
});
