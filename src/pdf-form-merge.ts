import {
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFString,
  PDFBool,
  type PDFDocument,
  type PDFObjectCopier,
} from "pdf-lib";

// Default appearance is a PDF content program, not a string-substitution format.
// Only resource operands of known operators are renamed; strings/comments stay intact.
export function renameAppearanceResources(
  text: string,
  resources: Map<string, Map<string, string>>,
) {
  type Token = {
    start: number;
    end: number;
    text: string;
    kind: "name" | "value" | "operator";
  };
  const operands: Token[] = [],
    replacements: { start: number; end: number; text: string }[] = [];
  const delimiter = /[\s\0()<>\[\]{}/%]/;
  let i = 0;
  while (i < text.length) {
    if (/[\s\0]/.test(text[i])) {
      i++;
      continue;
    }
    if (text[i] === "%") {
      while (i < text.length && !/[\r\n]/.test(text[i])) i++;
      continue;
    }
    const start = i;
    let kind: Token["kind"] = "value";
    if (text[i] === "(") {
      let depth = 1;
      i++;
      while (i < text.length && depth) {
        if (text[i] === "\\") {
          i += 2;
          continue;
        }
        if (text[i] === "(") depth++;
        if (text[i] === ")") depth--;
        i++;
      }
      if (depth)
        throw new Error(
          "A form default appearance contains an unterminated string.",
        );
    } else if (text[i] === "<" && text[i + 1] !== "<") {
      i = text.indexOf(">", i + 1);
      if (i < 0)
        throw new Error(
          "A form default appearance contains an unterminated hex string.",
        );
      i++;
    } else if (text[i] === "/") {
      kind = "name";
      i++;
      while (i < text.length && !delimiter.test(text[i])) i++;
    } else if (delimiter.test(text[i])) i++;
    else {
      while (i < text.length && !delimiter.test(text[i])) i++;
      const word = text.slice(start, i);
      if (
        !/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(word) &&
        !["true", "false", "null"].includes(word)
      )
        kind = "operator";
    }
    const token = { start, end: i, text: text.slice(start, i), kind };
    if (kind !== "operator") {
      operands.push(token);
      continue;
    }
    const category: Record<string, string> = {
      Tf: "Font",
      gs: "ExtGState",
      CS: "ColorSpace",
      cs: "ColorSpace",
      Do: "XObject",
      sh: "Shading",
      SCN: "Pattern",
      scn: "Pattern",
      BDC: "Properties",
      DP: "Properties",
    };
    const resource = operands.at(token.text === "Tf" ? -2 : -1);
    if (resource?.kind === "name" && category[token.text]) {
      const name = PDFName.of(
        resource.text.slice(1).replace(/#[a-f\d]{2}/gi, (v) => v.toUpperCase()),
      ).decodeText();
      const replacement = resources.get(category[token.text])?.get(name);
      if (replacement)
        replacements.push({
          ...resource,
          text: PDFName.of(replacement).toString(),
        });
    }
    operands.length = 0;
  }
  for (const replacement of replacements.reverse())
    text =
      text.slice(0, replacement.start) +
      replacement.text +
      text.slice(replacement.end);
  return text;
}

export function mergeAcroForm(
  target: PDFDocument,
  source: PDFDocument,
  copier: PDFObjectCopier,
  groupName: string,
  resourcePrefix: string,
) {
  const incoming = source.catalog.lookupMaybe(PDFName.of("AcroForm"), PDFDict);
  if (!incoming) return [];
  const warnings: string[] = [];
  if (incoming.has(PDFName.of("XFA")))
    warnings.push(
      "XFA form data remains in the original PDF; only its PDF page and AcroForm representations are combined.",
    );
  const fields = incoming.lookupMaybe(PDFName.of("Fields"), PDFArray);
  if (!fields?.size()) return warnings;
  let destination = target.catalog.lookupMaybe(PDFName.of("AcroForm"), PDFDict);
  if (!destination) {
    destination = target.context.obj({ Fields: [] });
    target.catalog.set(
      PDFName.of("AcroForm"),
      target.context.register(destination),
    );
  }
  let destFields = destination.lookupMaybe(PDFName.of("Fields"), PDFArray);
  if (!destFields) {
    destFields = target.context.obj([]);
    destination.set(PDFName.of("Fields"), destFields);
  }
  const aliases = new Map<string, Map<string, string>>();
  const incomingDR = incoming.lookupMaybe(PDFName.of("DR"), PDFDict);
  if (incomingDR) {
    let destDR = destination.lookupMaybe(PDFName.of("DR"), PDFDict);
    if (!destDR) {
      destDR = target.context.obj({});
      destination.set(PDFName.of("DR"), destDR);
    }
    for (const [category, raw] of incomingDR.entries()) {
      const resources = source.context.lookup(raw);
      if (!(resources instanceof PDFDict)) {
        if (!destDR.has(category)) destDR.set(category, copier.copy(raw));
        continue;
      }
      let merged = destDR.lookupMaybe(category, PDFDict);
      if (!merged) {
        merged = target.context.obj({});
        destDR.set(category, merged);
      }
      const names = new Map<string, string>();
      aliases.set(category.decodeText(), names);
      for (const [name, value] of resources.entries()) {
        let alias = resourcePrefix + "_" + name.decodeText();
        while (merged.has(PDFName.of(alias))) alias += "_";
        names.set(name.decodeText(), alias);
        merged.set(PDFName.of(alias), copier.copy(value));
      }
    }
  }
  const copied = copier.copy(fields);
  const group = target.context.obj({
    T: PDFHexString.fromText(groupName),
    Kids: copied,
  });
  const groupRef = target.context.register(group);
  const rewriteDA = (dict: PDFDict) => {
    const da = dict.lookup(PDFName.of("DA"));
    if (da instanceof PDFString || da instanceof PDFHexString)
      dict.set(
        PDFName.of("DA"),
        PDFString.of(renameAppearanceResources(da.decodeText(), aliases)),
      );
  };
  for (const key of ["DA", "Q"]) {
    const value = incoming.get(PDFName.of(key));
    if (value) group.set(PDFName.of(key), copier.copy(value));
  }
  rewriteDA(group);
  const seen = new Set<PDFDict>();
  const visit = (dict: PDFDict) => {
    if (seen.has(dict)) return;
    seen.add(dict);
    rewriteDA(dict);
    if (dict.has(PDFName.of("AA")))
      warnings.push(
        "Imported form actions may refer to their old field names; review calculations and scripts in a form editor.",
      );
    const kids = dict.lookupMaybe(PDFName.of("Kids"), PDFArray);
    if (kids)
      for (let i = 0; i < kids.size(); i++) visit(kids.lookup(i, PDFDict));
  };
  for (let i = 0; i < copied.size(); i++) {
    const field = copied.lookup(i, PDFDict);
    field.set(PDFName.of("Parent"), groupRef);
    visit(field);
  }
  destFields.push(groupRef);
  const co = incoming.lookupMaybe(PDFName.of("CO"), PDFArray);
  if (co) {
    let order = destination.lookupMaybe(PDFName.of("CO"), PDFArray);
    if (!order) {
      order = target.context.obj([]);
      destination.set(PDFName.of("CO"), order);
    }
    for (let i = 0; i < co.size(); i++) order.push(copier.copy(co.get(i)));
    warnings.push(
      "Imported form calculations may need adjustment for the new field group names.",
    );
  }
  if (incoming.lookup(PDFName.of("NeedAppearances")) === PDFBool.True)
    destination.set(PDFName.of("NeedAppearances"), PDFBool.True);
  const flags = incoming.lookupMaybe(PDFName.of("SigFlags"), PDFNumber);
  if (flags)
    destination.set(
      PDFName.of("SigFlags"),
      PDFNumber.of(
        flags.asNumber() |
          (destination
            .lookupMaybe(PDFName.of("SigFlags"), PDFNumber)
            ?.asNumber() ?? 0),
      ),
    );
  // A copied signature cannot authenticate the newly combined document.
  if ([...seen].some((d) => d.get(PDFName.of("FT")) === PDFName.of("Sig")))
    warnings.push(
      "Signature fields are copied as source data; existing signatures do not authenticate the combined PDF.",
    );
  warnings.unshift(
    `Form fields from this file are grouped under “${groupName}” to keep their names distinct.`,
  );
  return [...new Set(warnings)];
}
