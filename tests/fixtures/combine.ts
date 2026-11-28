import {
  PDFDocument,
  PDFName,
  PDFString,
  PDFDict,
  StandardFonts,
} from "pdf-lib";
import { convertNativeAnnotations } from "../../src/native-import";
import { emptyProject, type Markup } from "../../src/model";
import { setAnnotationMetadata } from "../../src/annotation-data";
import type { DocumentSnapshot } from "../../src/project";
export async function combineFixtures() {
  const base = await PDFDocument.create(),
    basePage = base.addPage([400, 500]);
  basePage.node.addAnnot(
    base.context.register(
      base.context.obj({
        Type: "Annot",
        Subtype: "Square",
        Rect: [20, 20, 80, 80],
        C: [1, 0, 0],
      }),
    ),
  );
  const baseField = base.getForm().createTextField("Room");
  baseField.setText("Base");
  baseField.addToPage(basePage, { x: 100, y: 100, width: 150, height: 20 });
  const baseFont = await base.embedFont(StandardFonts.Helvetica);
  base.getForm().updateFieldAppearances(baseFont);
  baseField.acroField.setDefaultAppearance("0 0 0 rg /Shared 15 Tf");
  base.catalog
    .lookup(PDFName.of("AcroForm"), PDFDict)
    .set(
      PDFName.of("DR"),
      base.context.obj({ Font: { Shared: baseFont.ref } }),
    );
  const baseBytes = await base.save({ updateFieldAppearances: false });
  const converted = await convertNativeAnnotations(
    baseBytes,
    emptyProject("base.pdf"),
  );
  converted.project.markups[0].id = "shared-id";
  const current: DocumentSnapshot = {
    project: converted.project,
    pdf: baseBytes,
    originals: {},
  };
  const donor = await PDFDocument.create(),
    pages = [donor.addPage([600, 400]), donor.addPage([700, 450])];
  const field = donor.getForm().createTextField("Room");
  field.setText("Donor");
  field.addToPage(pages[1], { x: 100, y: 100, width: 150, height: 20 });
  pages[0].node.addAnnot(
    donor.context.register(
      donor.context.obj({
        Type: "Annot",
        Subtype: "Link",
        Rect: [10, 10, 50, 50],
        Dest: [pages[1].ref, "Fit"],
      }),
    ),
  );
  pages[0].node.addAnnot(
    donor.context.register(
      donor.context.obj({
        Type: "Annot",
        Subtype: "Link",
        Rect: [60, 10, 100, 50],
        A: { S: "GoTo", D: PDFString.of("target") },
      }),
    ),
  );
  const group = donor.context.register(
    donor.context.obj({
      Type: "OCG",
      Name: PDFString.of("Hidden donor layer"),
    }),
  );
  donor.catalog.set(
    PDFName.of("OCProperties"),
    donor.context.obj({
      OCGs: [group],
      D: { BaseState: "OFF", Order: [group] },
    }),
  );
  const mark: Markup = {
    id: "shared-id",
    page: 1,
    kind: "length",
    points: [
      { x: 100, y: 200 },
      { x: 200, y: 200 },
    ],
    color: "#ff0000",
    width: 2,
    text: "Donor dimension",
    author: "",
    status: "Open",
    layer: "General",
    created: "",
    depthMeters: 0,
  };
  const annotation = donor.context.obj({
    Type: "Annot",
    Subtype: "Line",
    L: [100, 200, 200, 200],
    Rect: [95, 190, 205, 210],
    C: [1, 0, 0],
  });
  await setAnnotationMetadata(annotation, donor.context, mark, {
    metersPerPoint: 0.01,
    unit: "m",
    label: "Known",
  });
  pages[1].node.addAnnot(donor.context.register(annotation));
  donor.catalog.set(
    PDFName.of("Names"),
    donor.context.obj({
      Dests: { Names: [PDFString.of("target"), [pages[1].ref, "Fit"]] },
    }),
  );
  const root = donor.context.obj({ Type: "Outlines", Count: 1 }),
    rootRef = donor.context.register(root);
  const item = donor.context.register(
    donor.context.obj({
      Title: PDFString.of("Second donor sheet"),
      Dest: PDFString.of("target"),
      Parent: rootRef,
    }),
  );
  root.set(PDFName.of("First"), item);
  root.set(PDFName.of("Last"), item);
  donor.catalog.set(PDFName.of("Outlines"), rootRef);
  donor.catalog.set(
    PDFName.of("PageLabels"),
    donor.context.obj({ Nums: [0, { S: "D", P: PDFString.of("B-"), St: 1 }] }),
  );
  const donorFont = await donor.embedFont(StandardFonts.Courier);
  donor.getForm().updateFieldAppearances(donorFont);
  field.acroField.setDefaultAppearance("0 0 0 rg /Shared 15 Tf");
  donor.catalog
    .lookup(PDFName.of("AcroForm"), PDFDict)
    .set(
      PDFName.of("DR"),
      donor.context.obj({ Font: { Shared: donorFont.ref } }),
    );
  return {
    current,
    donor: new Uint8Array(await donor.save({ updateFieldAppearances: false })),
  };
}
