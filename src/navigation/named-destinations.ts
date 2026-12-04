import {
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFString,
  type PDFDocument,
  type PDFObject,
} from "pdf-lib";
import { readOutline } from "../bookmarks";
import { destinationByteKey, visitPDFDictionaries } from "../pdf-destinations";
import type {
  createTargetReader,
  NavigationTarget,
  PageDestination,
} from "./targets";

type DestinationKey = PDFString | PDFHexString | PDFName;
type TargetReader = ReturnType<typeof createTargetReader>;
type Definitions = NonNullable<TargetReader["definitions"]>;
export type NamedDestination = {
  id: string;
  name: string;
  label: string;
  storage: "Name tree" | "Legacy PDF name";
  target: NavigationTarget;
};
export type NamedDestinationInventory = {
  entries: NamedDestination[];
  error: string;
};
export type NamedDestinationEdit =
  | {
      kind: "named-destination";
      id: string | null;
      name?: string;
      target?: PageDestination;
    }
  | { kind: "delete-named-destination"; id: string };

function destinationIdentity(key: PDFObject | undefined) {
  if (key instanceof PDFName) return `legacy:${key.asString()}`;
  if (key instanceof PDFString || key instanceof PDFHexString)
    return `tree:${destinationByteKey(key)}`;
  return undefined;
}

export function readNamedDestinationInventory(
  reader: TargetReader,
): NamedDestinationInventory {
  const entries: NamedDestination[] = [];
  const collect = (key: DestinationKey, value: PDFObject) => {
    const name = key.decodeText();
    entries.push({
      id: destinationIdentity(key)!,
      name,
      label: name || "(Empty name)",
      storage: key instanceof PDFName ? "Legacy PDF name" : "Name tree",
      target: reader.destination(value),
    });
  };
  if (reader.definitions) {
    for (const entry of reader.definitions.named.values())
      collect(entry.key, entry.value);
    for (const [name, value] of reader.definitions.legacy)
      collect(PDFName.of(name.slice(1)), value);
  }
  // Distinct native byte strings may render as exactly the same text.
  const groups = new Map<string, NamedDestination[]>();
  for (const item of entries) {
    const label = `${item.storage}:${item.label}`;
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label)!.push(item);
  }
  for (const group of groups.values())
    if (group.length > 1)
      group.forEach((item, i) => {
        item.label += ` (${i + 1} of ${group.length})`;
      });
  return {
    entries: entries.sort((a, b) => a.name.localeCompare(b.name)),
    error: reader.definitionError
      ? `${reader.definitionError} Repair the destination definitions before editing them.`
      : "",
  };
}

function definition(definitions: Definitions, id: string) {
  if (id.startsWith("legacy:")) {
    const name = id.slice("legacy:".length);
    const value = definitions.legacy.get(name);
    return value && { key: PDFName.of(name.slice(1)), value };
  }
  return id.startsWith("tree:")
    ? definitions.named.get(id.slice("tree:".length))
    : undefined;
}

export function namedReference(reader: TargetReader, id: string) {
  const entry = reader.definitions && definition(reader.definitions, id);
  const target = entry && reader.destination(entry.value);
  if (!entry || target?.kind !== "page" || !target.view)
    throw new Error("Choose a named destination that resolves to a sheet.");
  return { key: entry.key, page: target.page };
}

function encodeName(name: string, legacy: boolean): DestinationKey {
  if (!name.trim() || /[\0\r\n]/.test(name))
    throw new Error("Enter a destination name on one line.");
  if (legacy) {
    if (/[^\x01-\xff]/.test(name))
      throw new Error("This legacy PDF name uses single-byte characters.");
    // The PDFName constructor interprets #XX escapes. Escape a literal hash
    // before passing it in so e.g. "A#20" never becomes "A ".
    return PDFName.of(name.replaceAll("#", "#23"));
  }
  if (/^[\x20-\x7e]+$/.test(name))
    return PDFHexString.of(
      Array.from(name, (c) => c.charCodeAt(0).toString(16)).join(""),
    );
  return PDFHexString.fromText(name);
}

const namesKey = PDFName.of("Names");
const destsKey = PDFName.of("Dests");
const valueKey = PDFName.of("D");
const directKey = PDFName.of("Dest");
const limitsKey = PDFName.of("Limits");
const kidsKey = PDFName.of("Kids");

export function editNamedDestination(
  pdf: PDFDocument,
  reader: TargetReader,
  edit: NamedDestinationEdit,
  makeDestination: (target: PageDestination) => PDFArray,
) {
  const definitions = reader.definitions;
  if (!definitions)
    throw new Error(
      `${reader.definitionError} Repair the destination definitions before editing them.`,
    );
  const existing = edit.id !== null ? definition(definitions, edit.id) : null;
  if (edit.id !== null && !existing)
    throw new Error("The selected named destination no longer exists.");

  const { legacy, named, names, destTree, oldDests } = definitions;
  let treeChanged = false;
  let legacyChanged = false;
  const remove = (key: DestinationKey) => {
    if (key instanceof PDFName) {
      legacy.delete(key.asString());
      legacyChanged = true;
    } else {
      named.delete(destinationByteKey(key));
      treeChanged = true;
    }
  };
  const set = (key: DestinationKey, value: PDFObject) => {
    if (key instanceof PDFName) {
      legacy.set(key.asString(), value);
      legacyChanged = true;
    } else {
      named.set(destinationByteKey(key), { key, value });
      treeChanged = true;
    }
  };

  if (edit.kind === "delete-named-destination") {
    // Keep the original native reference slots. They can resolve again if the
    // exact definition is restored, and the viewer reports them as unavailable.
    remove(existing!.key);
  } else {
    const key =
      existing &&
      (edit.name === undefined || existing.key.decodeText() === edit.name)
        ? existing.key
        : encodeName(edit.name ?? "", existing?.key instanceof PDFName);
    const id = destinationIdentity(key)!;
    if (id !== edit.id && definition(definitions, id))
      throw new Error("A destination already uses that exact PDF name.");
    if (!existing && !edit.target)
      throw new Error("Choose a destination sheet and view.");
    let value = existing?.value ?? makeDestination(edit.target!);
    if (existing && edit.target) {
      const target = makeDestination(edit.target);
      const wrapper = pdf.context.lookup(value);
      if (wrapper instanceof PDFDict) {
        const copy = wrapper.clone(pdf.context);
        copy.set(valueKey, target);
        value = copy;
      } else value = target;
    }
    if (existing && id !== edit.id) remove(existing.key);
    if (!existing || id !== edit.id || edit.target) set(key, value);
    if (existing && id !== edit.id)
      rewriteReferences(pdf, edit.id!, key, reader, definitions, set);
  }

  if (treeChanged) {
    // A flat, byte-sorted root is a valid name tree. Keep opaque definition
    // values and catalog name services, and decline unknown child metadata.
    for (const node of definitions.seenTrees)
      if (
        node !== destTree &&
        node.keys().some((key) => ![namesKey, limitsKey, kidsKey].includes(key))
      )
        throw new Error(
          "The destination name tree contains unsupported child metadata. Repair the tree before editing its definitions.",
        );
    const catalogNames =
      names instanceof PDFDict ? names.clone(pdf.context) : pdf.context.obj({});
    const extraRootData =
      destTree instanceof PDFDict &&
      destTree
        .keys()
        .some((key) => ![namesKey, limitsKey, kidsKey].includes(key));
    if (named.size || extraRootData) {
      const root =
        destTree instanceof PDFDict
          ? destTree.clone(pdf.context)
          : pdf.context.obj({});
      root.delete(kidsKey);
      root.delete(limitsKey);
      const pairs = [...named].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
      root.set(
        namesKey,
        pdf.context.obj(pairs.flatMap(([, entry]) => [entry.key, entry.value])),
      );
      catalogNames.set(destsKey, pdf.context.register(root));
    } else catalogNames.delete(destsKey);
    if (catalogNames.keys().length)
      pdf.catalog.set(namesKey, pdf.context.register(catalogNames));
    else pdf.catalog.delete(namesKey);
  }
  if (legacyChanged) {
    const dict =
      oldDests instanceof PDFDict
        ? oldDests.clone(pdf.context)
        : pdf.context.obj({});
    for (const key of dict.keys()) dict.delete(key);
    for (const [key, value] of legacy)
      dict.set(PDFName.of(key.slice(1)), value);
    if (dict.keys().length)
      pdf.catalog.set(destsKey, pdf.context.register(dict));
    else pdf.catalog.delete(destsKey);
  }
}

function rewriteReferences(
  pdf: PDFDocument,
  oldId: string,
  key: DestinationKey,
  reader: TargetReader,
  definitions: Definitions,
  updateDefinition: (key: DestinationKey, value: PDFObject) => void,
) {
  const outline = readOutline(pdf, reader);
  if (!outline.complete)
    throw new Error(
      "Repair the incomplete bookmark hierarchy before renaming a destination.",
    );
  const resolve = (raw: PDFObject | undefined) =>
    raw === undefined ? undefined : pdf.context.lookup(raw);
  const rewrite = (raw: PDFObject | undefined): PDFObject | undefined => {
    // Destination wrappers are tolerated by the reader. Copy the wrapper path
    // when changing it so a shared object in another context stays untouched.
    const wrappers: PDFDict[] = [];
    const seen = new Set<PDFDict>();
    let value = resolve(raw);
    while (value instanceof PDFDict && !seen.has(value)) {
      seen.add(value);
      wrappers.push(value);
      value = resolve(value.get(valueKey));
    }
    if (destinationIdentity(value) !== oldId) return undefined;
    let replacement: PDFObject = key;
    for (const wrapper of wrappers.reverse()) {
      const copy = wrapper.clone(pdf.context);
      copy.set(valueKey, replacement);
      replacement = copy;
    }
    return replacement;
  };
  const update = (dict: PDFDict, slot: PDFName) => {
    const updated = rewrite(dict.get(slot));
    if (updated) dict.set(slot, updated);
  };

  for (const { dict } of outline.nodes.values()) update(dict, directKey);
  visitPDFDictionaries(pdf, (dict) => {
    if (resolve(dict.get(PDFName.of("S"))) === PDFName.of("GoTo"))
      update(dict, valueKey);
    if (resolve(dict.get(PDFName.of("Subtype"))) === PDFName.of("Link"))
      update(dict, directKey);
  });
  const openAction = PDFName.of("OpenAction");
  if (destinationIdentity(resolve(pdf.catalog.get(openAction))) === oldId)
    pdf.catalog.set(openAction, key);

  for (const entry of definitions.named.values()) {
    const updated = rewrite(entry.value);
    if (updated) updateDefinition(entry.key, updated);
  }
  for (const [name, value] of definitions.legacy) {
    const updated = rewrite(value);
    if (updated) updateDefinition(PDFName.of(name.slice(1)), updated);
  }
}
