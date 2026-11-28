import { PDFDocument, PDFHexString, PDFName, PDFString } from "pdf-lib";
export async function bookmarkPDF() {
  const pdf = await PDFDocument.create();
  for (let i = 0; i < 3; i++)
    pdf
      .addPage([500, 400])
      .drawText(`BOOKMARK SOURCE ${i + 1}`, { x: 40, y: 300 });
  const dest = (page: number) =>
    pdf.context.obj([pdf.getPage(page).ref, "Fit"]);
  pdf.catalog.set(PDFName.of("Dests"), pdf.context.obj({ same: dest(1) }));
  pdf.catalog.set(
    PDFName.of("Names"),
    pdf.context.obj({
      Dests: {
        Names: [
          PDFString.of("same"),
          dest(0),
          PDFHexString.fromText("same"),
          dest(2),
        ],
      },
    }),
  );
  const group = pdf.context.obj({ Title: PDFString.of("Drawing set") });
  const children = [
    pdf.context.obj({ Title: PDFString.of("Direct detail"), Dest: dest(2) }),
    pdf.context.obj({
      Title: PDFString.of("Legacy destination"),
      Dest: PDFName.of("same"),
    }),
    pdf.context.obj({
      Title: PDFString.of("ASCII destination"),
      Dest: PDFString.of("same"),
    }),
    pdf.context.obj({
      Title: PDFString.of("Unicode destination"),
      A: { S: "GoTo", D: PDFHexString.fromText("same") },
    }),
    pdf.context.obj({
      Title: PDFString.of("External reference"),
      A: { S: "URI", URI: PDFString.of("https://example.com/") },
    }),
    pdf.context.obj({
      Title: PDFString.of("Missing destination"),
      Dest: PDFString.of("missing"),
    }),
  ];
  const root = pdf.context.obj({ Type: "Outlines" });
  const rootRef = pdf.context.register(root),
    groupRef = pdf.context.register(group),
    refs = children.map((c) => pdf.context.register(c));
  root.set(PDFName.of("First"), groupRef);
  root.set(PDFName.of("Last"), groupRef);
  group.set(PDFName.of("Parent"), rootRef);
  group.set(PDFName.of("First"), refs[0]);
  group.set(PDFName.of("Last"), refs.at(-1)!);
  children.forEach((c, i) => {
    c.set(PDFName.of("Parent"), groupRef);
    if (i > 0) c.set(PDFName.of("Prev"), refs[i - 1]);
    if (i < refs.length - 1) c.set(PDFName.of("Next"), refs[i + 1]);
  });
  pdf.catalog.set(PDFName.of("Outlines"), rootRef);
  return { pdf, group, children, refs };
}
