import { expect, test } from "vitest";
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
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
import { createTargetReader, readPageLinks } from "./targets";
import { readNamedDestinationInventory } from "./named-destinations";
import { readNamedDestinations } from "../pdf-destinations";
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

test("native bookmark style and subtree moves retain exact title, action and unknown flag bits", async () => {
  const { pdf, group, children } = await bookmarkPDF();
  const action = PDFName.of("A");
  const flags = PDFName.of("F");
  const title = PDFName.of("Title");
  group.set(title, PDFString.of(" Drawing set "));
  children[3].set(flags, PDFNumber.of(17));
  children[3].set(PDFName.of("C"), pdf.context.obj([0.123, 0.25, 1]));
  const initial = snapshot(await pdf.save());
  const styled = await editNavigation(initial, {
    kind: "bookmark",
    id: 4,
    title: "Unicode destination",
    parent: 0,
    position: 3,
    style: { bold: true },
  });
  let tree = readOutline(await PDFDocument.load(styled.pdf));
  expect(tree.entries[4].style).toEqual({
    color: [0.123, 0.25, 1],
    bold: true,
    italic: true,
  });
  expect(tree.nodes.get(4)!.dict.lookup(flags, PDFNumber).asNumber()).toBe(19);
  const oldAction = tree.nodes.get(4)!.dict.get(action)?.toString();

  const moved = await editNavigation(styled, {
    kind: "move-bookmark",
    id: 4,
    parent: null,
    position: 0,
  });
  tree = readOutline(await PDFDocument.load(moved.pdf));
  expect(tree.entries.slice(0, 3)).toMatchObject([
    { title: "Unicode destination", parent: null },
    { title: " Drawing set ", parent: null },
    { title: "Direct detail", parent: 1 },
  ]);
  expect(tree.nodes.get(0)!.dict.get(action)?.toString()).toBe(oldAction);
  expect(tree.nodes.get(1)!.dict.get(title)?.toString()).toBe(
    "( Drawing set )",
  );

  const cleared = await editNavigation(moved, {
    kind: "bookmark",
    id: 0,
    title: "Unicode destination",
    parent: null,
    position: 0,
    style: { color: null, italic: false },
  });
  tree = readOutline(await PDFDocument.load(cleared.pdf));
  expect(tree.entries[0].style).toEqual({
    color: null,
    bold: true,
    italic: false,
  });
  expect(tree.nodes.get(0)!.dict.lookup(flags, PDFNumber).asNumber()).toBe(18);
  expect(tree.nodes.get(0)!.dict.has(PDFName.of("C"))).toBe(false);
});

test("native destination edits distinguish equivalent text, keep aliases and remote actions, and leave deleted targets unresolved", async () => {
  const { pdf, children } = await bookmarkPDF();
  const key = PDFName.of("D");
  const inheritedNames = pdf.catalog.lookup(PDFName.of("Names"), PDFDict);
  const originalTree = inheritedNames.lookup(PDFName.of("Dests"), PDFDict);
  inheritedNames.set(
    PDFName.of("EmbeddedFiles"),
    pdf.context.obj({ Names: [] }),
  );
  const names = originalTree.lookup(PDFName.of("Names"), PDFArray);
  const indirectName = pdf.context.register(PDFString.of("same"));
  const wrappedAlias = pdf.context.register(
    pdf.context.obj({
      D: indirectName,
      CustomMetadata: PDFString.of("retain alias metadata"),
    }),
  );
  const originalDefinition = {
    D: names.get(1),
    CustomMetadata: PDFString.of("retain destination metadata"),
  };
  names.set(1, pdf.context.register(pdf.context.obj(originalDefinition)));
  names.push(PDFString.of("alias"));
  names.push(wrappedAlias);
  names.push(PDFString.of("opaque"));
  names.push(PDFNumber.of(17));
  const child = pdf.context.register(originalTree);
  inheritedNames.set(PDFName.of("Dests"), pdf.context.obj({ Kids: [child] }));
  children[3].lookup(PDFName.of("A"), PDFDict).set(
    PDFName.of("Next"),
    pdf.context.obj({
      S: "GoToR",
      F: PDFString.of("remote.pdf"),
      D: indirectName,
    }),
  );
  const catalogAction = pdf.context.obj({ S: "GoTo", D: indirectName });
  pdf.catalog.set(
    PDFName.of("OpenAction"),
    pdf.context.register(catalogAction),
  );
  const pageNode = pdf.getPage(1).node;
  pageNode.set(
    PDFName.of("Annots"),
    pdf.context.obj([
      {
        Type: "Annot",
        Subtype: "Link",
        Rect: [5, 5, 20, 20],
        Dest: indirectName,
      },
      {
        Type: "Annot",
        Subtype: "Link",
        Rect: [25, 5, 40, 20],
        F: 2,
        A: { S: "GoTo", D: indirectName },
      },
    ]),
  );
  const original = snapshot(await pdf.save());
  const source = await PDFDocument.load(original.pdf);
  const inventory = readNamedDestinationInventory(
    createTargetReader(source, new Set()),
  );
  expect(
    inventory.entries
      .filter((item) => item.name === "same")
      .map((item) => item.label),
  ).toEqual(["same (1 of 2)", "same (2 of 2)", "same"]);
  const modern = inventory.entries.find(
    (item) =>
      item.name === "same" &&
      item.target.kind === "page" &&
      item.target.page === 0,
  )!;
  const renamed = await editNavigation(original, {
    kind: "named-destination",
    id: modern.id,
    name: "Detail Ω",
  });
  let reopened = await PDFDocument.load(renamed.pdf);
  let tree = readOutline(reopened);
  expect(tree.entries.slice(2, 5).map((item) => item.target)).toMatchObject([
    { page: 1 },
    { page: 0 },
    { page: 2 },
  ]);
  expect(
    tree.nodes
      .get(3)!
      .dict.lookup(PDFName.of("Dest"), PDFHexString)
      .decodeText(),
  ).toBe("Detail Ω");
  const remote = tree.nodes
    .get(4)!
    .dict.lookup(PDFName.of("A"), PDFDict)
    .lookup(PDFName.of("Next"), PDFDict);
  expect(remote.lookup(key, PDFString).decodeText()).toBe("same");
  expect(
    reopened.catalog
      .lookup(PDFName.of("OpenAction"), PDFDict)
      .lookup(key, PDFHexString)
      .decodeText(),
  ).toBe("Detail Ω");
  const linkAnnots = reopened.getPage(1).node.Annots()!;
  expect(
    linkAnnots
      .lookup(1, PDFDict)
      .lookup(PDFName.of("A"), PDFDict)
      .lookup(key, PDFHexString)
      .decodeText(),
  ).toBe("Detail Ω");
  const definitions = readNamedDestinations(reopened);
  const alias = definitions.named.get("616c696173")!.value;
  expect(
    reopened.context
      .lookup(alias, PDFDict)
      .lookup(PDFName.of("CustomMetadata"), PDFString)
      .decodeText(),
  ).toBe("retain alias metadata");
  expect(definitions.named.get("6f7061717565")!.value.toString()).toBe("17");
  expect(definitions.names).toBeInstanceOf(PDFDict);
  expect((definitions.names as PDFDict).has(PDFName.of("EmbeddedFiles"))).toBe(
    true,
  );
  expect([...definitions.named.keys()]).toEqual(
    [...definitions.named.keys()].sort(),
  );
  const newName = readNamedDestinationInventory(
    createTargetReader(reopened, new Set()),
  ).entries.find((item) => item.name === "Detail Ω")!;

  const retargeted = await editNavigation(renamed, {
    kind: "named-destination",
    id: newName.id,
    target: { kind: "page", page: 2, view: { kind: "FitH", top: 275 } },
  });
  reopened = await PDFDocument.load(retargeted.pdf);
  expect(readPageLinks(reopened, 1).links[0].target).toEqual({
    kind: "page",
    page: 2,
    view: { kind: "FitH", top: 275 },
  });
  const targets = createTargetReader(reopened, new Set());
  const after = readNamedDestinationInventory(targets);
  expect(after.entries.find((item) => item.name === "alias")?.target).toEqual(
    readPageLinks(reopened, 1).links[0].target,
  );
  const editedDefinition = [...targets.definitions!.named.values()].find(
    (entry) => entry.key.decodeText() === "Detail Ω",
  )!;
  expect(
    reopened.context
      .lookup(editedDefinition.value, PDFDict)
      .lookup(PDFName.of("CustomMetadata"), PDFString)
      .decodeText(),
  ).toBe("retain destination metadata");

  const removed = await editNavigation(retargeted, {
    kind: "delete-named-destination",
    id: newName.id,
  });
  reopened = await PDFDocument.load(removed.pdf);
  tree = readOutline(reopened);
  expect(
    tree.nodes
      .get(3)!
      .dict.lookup(PDFName.of("Dest"), PDFHexString)
      .decodeText(),
  ).toBe("Detail Ω");
  expect(tree.entries.slice(2, 5).map((item) => item.target)).toMatchObject([
    { kind: "page", page: 1 },
    { kind: "unavailable" },
    { kind: "page", page: 2 },
  ]);
  expect(readPageLinks(reopened, 1).links[0].target.kind).toBe("unavailable");
  const remaining = readNamedDestinationInventory(
    createTargetReader(reopened, new Set()),
  ).entries;
  expect(remaining.find((item) => item.name === "alias")?.target.kind).toBe(
    "unavailable",
  );
  expect(remaining.some((item) => item.name === "Detail Ω")).toBe(false);
  expect(Object.values(removed.originals)).toEqual([original.pdf]);
});

test("write new native definitions and refuse ambiguous edits without changing the source", async () => {
  const { pdf } = await bookmarkPDF();
  const first = snapshot(await pdf.save());
  const created = await editNavigation(first, {
    kind: "named-destination",
    id: null,
    name: "Drawing chapter",
    target: { kind: "page", page: 2, view: { kind: "Fit" } },
  });
  const reopened = await PDFDocument.load(created.pdf);
  const definitions = readNamedDestinations(reopened);
  const definition = [...definitions.named.values()].find(
    ({ key }) => key.decodeText() === "Drawing chapter",
  )!;
  expect(definition.key.asBytes()).toEqual(
    new TextEncoder().encode("Drawing chapter"),
  );
  expect(reopened.context.lookup(definition.value, PDFArray).get(0)).toBe(
    reopened.getPage(2).ref,
  );
  await expect(
    editNavigation(created, {
      kind: "named-destination",
      id: null,
      name: "Drawing chapter",
      target: { kind: "page", page: 0, view: { kind: "Fit" } },
    }),
  ).rejects.toThrow("exact PDF name");
  const legacy = await editNavigation(created, {
    kind: "named-destination",
    id: "legacy:/same",
    name: "Index#20",
  });
  const parsed = await PDFDocument.load(legacy.pdf);
  const tree = readOutline(parsed);
  const name = tree.nodes.get(2)!.dict.lookup(PDFName.of("Dest"), PDFName);
  expect(name.decodeText()).toBe("Index#20");
  expect(tree.entries[2].target).toMatchObject({ kind: "page", page: 1 });
  const parsedNames = parsed.catalog.lookup(PDFName.of("Names"), PDFDict);
  const complete = parsedNames.lookup(PDFName.of("Dests"), PDFDict);
  complete.set(PDFName.of("VendorMetadata"), PDFNumber.of(21));
  parsedNames.set(
    PDFName.of("Dests"),
    parsed.context.obj({
      Kids: [parsed.context.register(complete)],
    }),
  );
  const unsupported = snapshot(await parsed.save());
  await expect(
    editNavigation(unsupported, {
      kind: "named-destination",
      id: null,
      name: "Blocked",
      target: { kind: "page", page: 0, view: { kind: "Fit" } },
    }),
  ).rejects.toThrow("unsupported child metadata");
  expect(
    (await PDFDocument.load(unsupported.pdf)).catalog
      .lookup(PDFName.of("Names"), PDFDict)
      .lookup(PDFName.of("Dests"), PDFDict)
      .lookup(PDFName.of("Kids"), PDFArray)
      .lookup(0, PDFDict)
      .get(PDFName.of("VendorMetadata"))
      ?.toString(),
  ).toBe("21");
  const incomplete = parsed.context.obj({
    Names: [PDFString.of("dangling pair")],
  });
  parsed.catalog.set(
    PDFName.of("Names"),
    parsed.context.obj({ Dests: incomplete }),
  );
  const malformed = snapshot(await parsed.save());
  const originalBytes = malformed.pdf.slice();
  await expect(
    editNavigation(malformed, {
      kind: "delete-named-destination",
      id: "legacy:/Index#2320",
    }),
  ).rejects.toThrow("Repair the destination definitions");
  expect(malformed.pdf).toEqual(originalBytes);
});
