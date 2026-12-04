import { externalURL } from "../../electron/external-url.mjs";
import { textQuads } from "../text-markup";
import type { Point } from "../model";
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFString,
} from "pdf-lib";
import {
  bookmarkBranch,
  readOutline,
  setBookmarkStyle,
  type BookmarkStyle,
} from "../bookmarks";
import { validateImportedAnnotations } from "../annotation-data";
import { orderedPages, projectSchema } from "../model";
import { validateSourceFiles, type DocumentSnapshot } from "../project";
import {
  archiveInitialSource,
  bindWorkingPDF,
} from "../page-authoring/source-pages";
import {
  createTargetReader,
  readPageLinks,
  type PageDestination,
  type PageLink,
} from "./targets";

import {
  editNamedDestination,
  namedReference,
  type NamedDestinationEdit,
} from "./named-destinations";

export type EditedTarget =
  | PageDestination
  | { kind: "named"; id: string }
  | { kind: "uri"; url: string }
  | { kind: "group" };
export type NavigationEdit =
  | NamedDestinationEdit
  | {
      kind: "bookmark";
      id: number | null;
      title: string;
      parent: number | null;
      position: number;
      target?: EditedTarget;
      style?: Partial<BookmarkStyle>;
    }
  | {
      kind: "move-bookmark";
      id: number;
      parent: number | null;
      position: number;
    }
  | { kind: "delete-bookmark"; id: number }
  | {
      kind: "link";
      page: number;
      id: number | null;
      label: string;
      rect?: PageLink["rect"];
      quads?: Point[];
      target?: EditedTarget;
    }
  | { kind: "links"; links: Extract<NavigationEdit, { kind: "link" }>[] }
  | { kind: "delete-link"; page: number; id: number };

function setTarget(
  pdf: PDFDocument,
  dict: PDFDict,
  target: EditedTarget,
  included: number[],
) {
  for (const key of ["Dest", "A", "AA"]) dict.delete(PDFName.of(key));
  if (target.kind === "group") return;
  if (target.kind === "uri") {
    dict.set(
      PDFName.of("A"),
      pdf.context.obj({ S: "URI", URI: PDFString.of(externalURL(target.url)) }),
    );
    return;
  }
  if (target.kind === "named") {
    const reference = namedReference(
      createTargetReader(pdf, new Set()),
      target.id,
    );
    if (!included.includes(reference.page))
      throw new Error("Choose a named destination on an included sheet.");
    dict.set(PDFName.of("Dest"), reference.key);
    return;
  }
  dict.set(PDFName.of("Dest"), explicitDestination(pdf, target, included));
}

function explicitDestination(
  pdf: PDFDocument,
  target: PageDestination,
  included: number[],
) {
  if (!included.includes(target.page))
    throw new Error("Choose an included destination sheet.");
  const v = target.view;
  const operands =
    v.kind === "XYZ"
      ? [v.left, v.top, v.zoom]
      : v.kind === "FitH" || v.kind === "FitBH"
        ? [v.top]
        : v.kind === "FitV" || v.kind === "FitBV"
          ? [v.left]
          : v.kind === "FitR"
            ? [v.left, v.bottom, v.right, v.top]
            : [];
  if (operands.some((x) => x !== null && !Number.isFinite(x)))
    throw new Error("Destination coordinates must be finite numbers.");
  const destination = pdf.context.obj([
    pdf.getPage(target.page).ref,
    v.kind,
    ...operands,
  ]);
  const parsed = createTargetReader(pdf, new Set(), null).destination(
    destination,
  );
  if (parsed.kind !== "page" || parsed.warning)
    throw new Error(
      "Enter a valid destination view; rectangle edges must be ordered and zoom cannot be negative.",
    );
  return destination;
}

function editOutline(
  pdf: PDFDocument,
  edit: Extract<
    NavigationEdit,
    { kind: "bookmark" | "move-bookmark" | "delete-bookmark" }
  >,
  included: number[],
) {
  const tree = readOutline(pdf);
  if (!tree.complete)
    throw new Error(
      "This PDF has an incomplete or cyclic bookmark tree. It has been preserved; repair its hierarchy before editing.",
    );
  const nodes = tree.entries.map((entry) => ({
    ...entry,
    ...tree.nodes.get(entry.id)!,
    open: true,
  }));
  for (const node of nodes) {
    const count = node.dict.lookup(PDFName.of("Count"));
    node.open = !(count instanceof PDFNumber && count.asNumber() < 0);
  }
  if (edit.id !== null && !tree.nodes.has(edit.id))
    throw new Error("The selected bookmark no longer exists.");
  const descendants =
    edit.id === null
      ? new Set<number>()
      : bookmarkBranch(tree.entries, edit.id);
  let remaining =
    edit.kind === "delete-bookmark"
      ? nodes.filter((n) => !descendants.has(n.id))
      : nodes;
  if (edit.kind !== "delete-bookmark") {
    if (
      edit.parent !== null &&
      (!nodes.some((n) => n.id === edit.parent) || descendants.has(edit.parent))
    )
      throw new Error(
        "A bookmark cannot be placed inside itself or its descendants.",
      );
    let node = nodes.find((n) => n.id === edit.id);
    if (!node && edit.kind === "bookmark") {
      const dict = pdf.context.obj({});
      node = {
        id: nodes.length,
        parent: edit.parent,
        depth: 0,
        title: edit.title,
        target: { kind: "group" },
        dict,
        ref: null,
        open: true,
      };
    }
    if (!node) throw new Error("The selected bookmark no longer exists.");
    remaining = nodes.filter((n) => n.id !== node.id);
    const siblings = remaining.filter((n) => n.parent === edit.parent);
    if (
      !Number.isInteger(edit.position) ||
      edit.position < 0 ||
      edit.position > siblings.length
    )
      throw new Error("Choose a valid bookmark position.");
    node.parent = edit.parent;
    if (edit.kind === "bookmark") {
      if (edit.title !== node.title || edit.id === null) {
        const title = edit.title.trim();
        if (!title) throw new Error("Enter a bookmark title.");
        node.dict.set(PDFName.of("Title"), PDFHexString.fromText(title));
      }
      if (edit.style) setBookmarkStyle(node.dict, edit.style);
      if (edit.target) setTarget(pdf, node.dict, edit.target, included);
    }
    const next = siblings[edit.position];
    remaining.splice(
      next ? remaining.indexOf(next) : remaining.length,
      0,
      node,
    );
  }
  const root = tree.root ?? pdf.context.obj({ Type: "Outlines" });
  const rootRef = pdf.context.getObjectRef(root) ?? pdf.context.register(root);
  pdf.catalog.set(PDFName.of("Outlines"), rootRef);
  for (const node of remaining) node.ref ??= pdf.context.register(node.dict);
  const children = new Map<number | null, typeof remaining>();
  const byId = new Map(remaining.map((node) => [node.id, node]));
  for (const node of remaining) {
    if (!children.has(node.parent)) children.set(node.parent, []);
    children.get(node.parent)!.push(node);
  }
  for (const parent of [null, ...remaining.map((n) => n.id)]) {
    const dict = parent === null ? root : byId.get(parent)!.dict;
    const ref = parent === null ? rootRef : byId.get(parent)!.ref!;
    const group = children.get(parent) ?? [];
    for (const key of ["First", "Last", "Count"]) dict.delete(PDFName.of(key));
    if (group.length) {
      dict.set(PDFName.of("First"), group[0].ref!);
      dict.set(PDFName.of("Last"), group.at(-1)!.ref!);
    }
    group.forEach((node, i) => {
      node.dict.set(PDFName.of("Parent"), ref);
      for (const key of ["Prev", "Next"]) node.dict.delete(PDFName.of(key));
      if (i) node.dict.set(PDFName.of("Prev"), group[i - 1].ref!);
      if (i + 1 < group.length)
        node.dict.set(PDFName.of("Next"), group[i + 1].ref!);
    });
  }
  const ordered: typeof remaining = [],
    stack = [...(children.get(null) ?? [])].reverse();
  while (stack.length) {
    const node = stack.pop()!;
    ordered.push(node);
    stack.push(...[...(children.get(node.id) ?? [])].reverse());
  }
  const counts = new Map<number, number>();
  for (const node of ordered.reverse()) {
    const count = (children.get(node.id) ?? []).reduce(
      (sum, c) => sum + 1 + (c.open ? counts.get(c.id)! : 0),
      0,
    );
    counts.set(node.id, count);
    if (count)
      node.dict.set(
        PDFName.of("Count"),
        PDFNumber.of(node.open ? count : -count),
      );
  }
  root.set(
    PDFName.of("Count"),
    PDFNumber.of(
      (children.get(null) ?? []).reduce(
        (sum, n) => sum + 1 + (n.open ? counts.get(n.id)! : 0),
        0,
      ),
    ),
  );
}

function editLink(
  pdf: PDFDocument,
  edit: Extract<NavigationEdit, { kind: "link" | "delete-link" }>,
  included: number[],
  ownedAnnotations?: PDFArray,
) {
  if (!included.includes(edit.page))
    throw new Error("Choose an included sheet for the link.");
  const page = pdf.getPage(edit.page);
  const original = page.node.lookupMaybe(PDFName.of("Annots"), PDFArray);
  const annotations =
    ownedAnnotations ?? original?.clone(pdf.context) ?? pdf.context.obj([]);
  if (
    edit.id !== null &&
    !readPageLinks(pdf, edit.page).links.some((link) => link.id === edit.id)
  )
    throw new Error(
      "This link is missing or has unsupported visibility/geometry. Its source is preserved.",
    );
  if (edit.kind === "delete-link") annotations.remove(edit.id);
  else {
    if (!edit.label.trim()) throw new Error("Enter a link label.");
    const dict =
      edit.id === null
        ? pdf.context.obj({
            Type: "Annot",
            Subtype: "Link",
            Border: [0, 0, 0],
            F: 4,
          })
        : pdf.context
            .lookup(annotations.get(edit.id), PDFDict)
            .clone(pdf.context);
    if (edit.rect) {
      const [left, bottom, right, top] = edit.rect;
      if (!edit.rect.every(Number.isFinite) || left >= right || bottom >= top)
        throw new Error(
          "The link rectangle must have positive width and height.",
        );
      dict.set(PDFName.of("Rect"), pdf.context.obj(edit.rect));
      dict.delete(PDFName.of("QuadPoints"));
      dict.delete(PDFName.of("AP"));
    } else if (edit.id === null)
      throw new Error("Draw or enter a link rectangle.");
    if (edit.quads) {
      const quads = textQuads(edit.quads);
      if (
        !edit.rect ||
        edit.quads.some(
          (p) =>
            p.x < edit.rect![0] ||
            p.y < edit.rect![1] ||
            p.x > edit.rect![2] ||
            p.y > edit.rect![3],
        )
      )
        throw new Error(
          "Link quadrilaterals must fit within the hotspot rectangle.",
        );
      dict.set(
        PDFName.of("QuadPoints"),
        pdf.context.obj(
          quads.flatMap((q) =>
            [q[2], q[3], q[1], q[0]].flatMap((p) => [p.x, p.y]),
          ),
        ),
      );
    }
    if (edit.target?.kind === "group")
      throw new Error("A link needs a destination sheet.");
    if (edit.target) setTarget(pdf, dict, edit.target, included);
    else if (edit.id === null) throw new Error("Choose a link destination.");
    dict.set(PDFName.of("Contents"), PDFHexString.fromText(edit.label.trim()));
    dict.set(PDFName.of("P"), page.ref);
    const ref = pdf.context.register(dict);
    if (edit.id === null) annotations.push(ref);
    else annotations.set(edit.id, ref);
  }
  page.node.set(PDFName.of("Annots"), annotations);
}

/** Mutate a private working copy; archive originals and rebind existing native
 * annotation/viewport identities through the same owner as sheet operations. */
export async function editNavigation(
  current: DocumentSnapshot,
  edit: NavigationEdit,
): Promise<DocumentSnapshot> {
  await validateSourceFiles(current.project, current.pdf, current.originals);
  const pdf = await PDFDocument.load(current.pdf);
  await validateImportedAnnotations(
    pdf,
    current.project.annotationSources,
    current.pdf,
  );
  const included = orderedPages(current.project, pdf.getPageCount());
  if (
    edit.kind === "bookmark" ||
    edit.kind === "move-bookmark" ||
    edit.kind === "delete-bookmark"
  )
    editOutline(pdf, edit, included);
  else if (
    edit.kind === "named-destination" ||
    edit.kind === "delete-named-destination"
  )
    editNamedDestination(
      pdf,
      createTargetReader(pdf, new Set()),
      edit,
      (target) => explicitDestination(pdf, target, included),
    );
  else if (edit.kind === "links") {
    if (!edit.links.length || edit.links.some((link) => link.id !== null))
      throw new Error(
        "Choose new link candidates before applying automatic links.",
      );
    // Each page owns one cloned array for the whole batch, so adding many
    // links does not copy all preceding annotations on every insertion.
    const annotations = new Map<number, PDFArray>();
    for (const link of edit.links) {
      if (!included.includes(link.page))
        throw new Error("Choose an included sheet for the link.");
      if (!annotations.has(link.page)) {
        const source = pdf
          .getPage(link.page)
          .node.lookupMaybe(PDFName.of("Annots"), PDFArray);
        annotations.set(
          link.page,
          source?.clone(pdf.context) ?? pdf.context.obj([]),
        );
      }
      editLink(pdf, link, included, annotations.get(link.page));
    }
  } else editLink(pdf, edit, included);
  const project = structuredClone(current.project),
    originals = { ...current.originals };
  await archiveInitialSource(project, originals, current, pdf.getPageCount());
  const bytes = await pdf.save({ updateFieldAppearances: false });
  await bindWorkingPDF(project, bytes);
  const snapshot = {
    project: projectSchema.parse(project),
    pdf: bytes,
    originals,
  };
  await validateSourceFiles(snapshot.project, bytes, originals);
  await validateImportedAnnotations(
    pdf,
    snapshot.project.annotationSources,
    bytes,
  );
  return snapshot;
}
