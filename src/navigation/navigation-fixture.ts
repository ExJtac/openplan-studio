import {
  PDFDocument,
  type PDFRef,
  PDFName,
  PDFNumber,
  PDFString,
  degrees,
  rgb,
} from "pdf-lib";
export async function navigationFixture(rotation = 0, userUnit = 1) {
  const pdf = await PDFDocument.create(),
    index = pdf.addPage([700, 500]),
    detail = pdf.addPage([1000, 800]);
  index.drawText("INDEX / LOCAL DRAWING LINKS", { x: 40, y: 450, size: 18 });
  index.drawText("OPEN DETAIL", { x: 45, y: 365, size: 14 });
  index.drawText("EXTERNAL REFERENCE", { x: 45, y: 305, size: 14 });
  detail.setCropBox(100, 80, 800, 600);
  detail.setRotation(degrees(rotation));
  detail.node.set(PDFName.of("UserUnit"), PDFNumber.of(userUnit));
  detail.drawRectangle({
    x: 300,
    y: 300,
    width: 300,
    height: 250,
    borderColor: rgb(0, 0, 0),
    borderWidth: 2,
  });
  detail.drawText("DETAIL / RETURN TO INDEX", { x: 320, y: 500, size: 13 });
  const destinations: [string, (PDFRef | string | number | null)[]][] = [
    ["Position and zoom", [detail.ref, "XYZ", 300, 600, 2]],
    ["Keep position", [detail.ref, "XYZ", null, null, 0]],
    ["Detail rectangle", [detail.ref, "FitR", 300, 300, 600, 550]],
    ["Paper fit", [detail.ref, "Fit"]],
    ["Width fit", [detail.ref, "FitH", 600]],
    ["Height fit", [detail.ref, "FitV", 300]],
    ["Content fit", [detail.ref, "FitB"]],
    ["Content width", [detail.ref, "FitBH", 550]],
    ["Content height", [detail.ref, "FitBV", 300]],
    ["Outside crop", [detail.ref, "XYZ", 0, 800, 2]],
    ["Malformed view", [detail.ref, "XYZ", "invalid", 600, 2]],
    ["Index", [index.ref, "Fit"]],
  ];
  const root = pdf.context.obj({ Type: "Outlines" }),
    rootRef = pdf.context.register(root);
  const items = destinations.map(([title, destination]) =>
    pdf.context.obj({
      Title: PDFString.of(title),
      Parent: rootRef,
      Dest: destination,
    }),
  );
  const refs = items.map((item) => pdf.context.register(item));
  items.forEach((item, i) => {
    if (i) item.set(PDFName.of("Prev"), refs[i - 1]);
    if (i + 1 < refs.length) item.set(PDFName.of("Next"), refs[i + 1]);
  });
  root.set(PDFName.of("First"), refs[0]);
  root.set(PDFName.of("Last"), refs.at(-1)!);
  pdf.catalog.set(PDFName.of("Outlines"), rootRef);
  pdf.catalog.set(
    PDFName.of("Names"),
    pdf.context.obj({
      Dests: { Names: [PDFString.of("detail"), destinations[0][1]] },
    }),
  );
  index.node.set(
    PDFName.of("Annots"),
    pdf.context.obj([
      pdf.context.register(
        pdf.context.obj({
          Type: "Annot",
          Subtype: "Link",
          Rect: [40, 350, 230, 390],
          Contents: PDFString.of("Detail callout"),
          Border: [0, 0, 0],
          Dest: PDFString.of("detail"),
        }),
      ),
      pdf.context.register(
        pdf.context.obj({
          Type: "Annot",
          Subtype: "Link",
          Rect: [40, 290, 260, 330],
          Contents: PDFString.of("External reference"),
          Border: [0, 0, 0],
          A: { S: "URI", URI: PDFString.of("https://example.com/") },
        }),
      ),
    ]),
  );
  detail.node.set(
    PDFName.of("Annots"),
    pdf.context.obj([
      pdf.context.register(
        pdf.context.obj({
          Type: "Annot",
          Subtype: "Link",
          Rect: [310, 480, 590, 530],
          Contents: PDFString.of("Return to index"),
          Border: [0, 0, 0],
          A: { S: "GoTo", D: [index.ref, "Fit"] },
        }),
      ),
    ]),
  );
  return { pdf, index, detail, items, bytes: await pdf.save() };
}
