import {
  PDFName,
  PDFHexString,
  PDFString,
  StandardFonts,
  type PDFDocument,
  type PDFPage,
} from "pdf-lib";
import type { PageViewport } from "pdfjs-dist";
import {
  label,
  appearanceStyle,
  measurementKinds,
  units,
  markupScale,
  type Markup,
  type Scale,
} from "./model";
import { appearanceBounds, overlaySVG, svgPNG } from "./appearance";
import { setAnnotationMetadata } from "./annotation-data";
// PDF 1.7, section 8.4: annotations and appearance streams.
// https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/pdfreference1.7old.pdf
const subtypes: Record<Markup["kind"], string> = {
  line: "Line",
  arrow: "Line",
  length: "Line",
  rectangle: "Square",
  cloud: "Square",
  highlight: "Square",
  ellipse: "Circle",
  pen: "Ink",
  text: "FreeText",
  polyline: "PolyLine",
  area: "Polygon",
  perimeter: "Polygon",
  angle: "PolyLine",
  count: "Stamp",
  volume: "Polygon",
  polygon: "Polygon",
  path: "PolyLine",
};
export async function appendAnnotations(
  pdf: PDFDocument,
  page: PDFPage,
  marks: Markup[],
  view: PageViewport,
  userUnit: number,
  pageScale?: Scale,
) {
  const context = pdf.context;
  const font = marks.some((m) => m.kind === "text")
    ? await pdf.embedFont(StandardFonts.Helvetica)
    : null;
  if (font) await font.embed();
  for (const m of marks) {
    const scale = markupScale(m, pageScale);
    const bounds = appearanceBounds(m, view, scale);
    const image = await pdf.embedPng(
      await svgPNG(
        overlaySVG([m], view, scale, bounds),
        bounds.width,
        bounds.height,
        16_000_000 / marks.length,
      ),
    );
    await image.embed();
    const origin = view.convertToPdfPoint(bounds.x, bounds.y + bounds.height);
    const across = view.convertToPdfPoint(
      bounds.x + bounds.width,
      bounds.y + bounds.height,
    );
    const up = view.convertToPdfPoint(bounds.x, bounds.y);
    const opposite = view.convertToPdfPoint(bounds.x + bounds.width, bounds.y);
    const xs = [origin[0], across[0], up[0], opposite[0]],
      ys = [origin[1], across[1], up[1], opposite[1]];
    const rect = [
      Math.min(...xs),
      Math.min(...ys),
      Math.max(...xs),
      Math.max(...ys),
    ];
    const matrix = [
      across[0] - origin[0],
      across[1] - origin[1],
      up[0] - origin[0],
      up[1] - origin[1],
      origin[0] - rect[0],
      origin[1] - rect[1],
    ];
    const appearance = context.register(
      context.flateStream(`q ${matrix.join(" ")} cm /Image Do Q`, {
        Type: "XObject",
        Subtype: "Form",
        FormType: 1,
        BBox: [0, 0, rect[2] - rect[0], rect[3] - rect[1]],
        Resources: {
          XObject: { Image: image.ref },
          ...(font ? { Font: { Helv: font.ref } } : {}),
        },
      }),
    );
    const style = appearanceStyle(m);
    const color = [1, 3, 5].map(
      (i) => parseInt(m.color.slice(i, i + 2), 16) / 255,
    );
    const contents = measurementKinds.has(m.kind)
      ? [label(m, scale), m.text].filter(Boolean).join("\n")
      : m.text;
    const values = {
      Type: "Annot",
      Subtype: subtypes[m.kind],
      Rect: rect,
      F: 4,
      C: color,
      BS: {
        Type: "Border",
        W: m.width / userUnit,
        S: style.dash.length ? "D" : "S",
        ...(style.dash.length
          ? { D: style.dash.map((v) => v / userUnit) }
          : {}),
      },
      CA: style.opacity,
      T: PDFHexString.fromText(m.author),
      Contents: PDFHexString.fromText(contents),
      NM: PDFHexString.fromText(m.id),
      M: PDFString.fromDate(new Date()),
      AP: { N: appearance },
      StateModel: PDFString.of("Review"),
      State: PDFString.of(
        {
          Open: "Unmarked",
          Accepted: "Accepted",
          Rejected: "Rejected",
          Resolved: "Completed",
        }[m.status],
      ),
    };
    const dict = context.obj(values);
    if (m.subject !== undefined)
      dict.set(PDFName.of("Subj"), PDFHexString.fromText(m.subject));
    const created = new Date(m.created);
    if (Number.isFinite(created.getTime()))
      dict.set(PDFName.of("CreationDate"), PDFString.fromDate(created));
    const flat = m.points.flatMap((p) => [p.x, p.y]);
    if (subtypes[m.kind] === "Line")
      dict.set(PDFName.of("L"), context.obj(flat));
    if (subtypes[m.kind] === "Polygon" || subtypes[m.kind] === "PolyLine")
      dict.set(PDFName.of("Vertices"), context.obj(flat));
    if (m.kind === "pen") dict.set(PDFName.of("InkList"), context.obj([flat]));
    if (m.kind === "arrow")
      dict.set(PDFName.of("LE"), context.obj(["None", "OpenArrow"]));
    if (m.kind === "cloud")
      dict.set(PDFName.of("BE"), context.obj({ S: "C", I: 1 }));
    if (style.fill)
      dict.set(
        PDFName.of("IC"),
        context.obj(
          [1, 3, 5].map((i) => parseInt(style.fill!.slice(i, i + 2), 16) / 255),
        ),
      );
    if (m.kind === "count")
      dict.set(PDFName.of("Name"), PDFName.of("OpenPlanCount"));
    if (m.kind === "text")
      dict.set(
        PDFName.of("DA"),
        PDFString.of(`${color.join(" ")} rg /Helv ${13 / userUnit} Tf`),
      );
    if (["rectangle", "cloud", "highlight", "ellipse"].includes(m.kind)) {
      const px = m.points.map((p) => p.x),
        py = m.points.map((p) => p.y);
      dict.set(
        PDFName.of("RD"),
        context.obj([
          Math.max(0, Math.min(...px) - rect[0]),
          Math.max(0, Math.min(...py) - rect[1]),
          Math.max(0, rect[2] - Math.max(...px)),
          Math.max(0, rect[3] - Math.max(...py)),
        ]),
      );
    }
    if (m.kind === "length")
      dict.set(PDFName.of("IT"), PDFName.of("LineDimension"));
    if (scale && ["length", "polyline", "area", "perimeter"].includes(m.kind)) {
      const factor = scale.metersPerPoint / units[scale.unit];
      const numberFormat = (unit: string, value: number) => ({
        Type: "NumberFormat",
        U: PDFHexString.fromText(unit),
        C: value,
        F: "D",
        D: 100,
      });
      dict.set(
        PDFName.of("Measure"),
        context.obj({
          Type: "Measure",
          Subtype: "RL",
          R: PDFHexString.fromText(
            scale.metersPerPointY !== undefined &&
              scale.metersPerPointY !== scale.metersPerPoint
              ? `X: 1 PDF unit = ${factor} ${scale.unit}; Y: 1 PDF unit = ${scale.metersPerPointY / units[scale.unit]} ${scale.unit}`
              : `1 PDF unit = ${factor} ${scale.unit}`,
          ),
          X: [numberFormat(scale.unit, factor)],
          ...(scale.metersPerPointY !== undefined &&
          scale.metersPerPointY !== scale.metersPerPoint
            ? {
                Y: [
                  numberFormat(
                    scale.unit,
                    scale.metersPerPointY / units[scale.unit],
                  ),
                ],
                CYX: 1,
              }
            : {}),
          // ISO 32000-1 Table 262: D starts in X's units, A in X's units
          // squared. The coordinate scale is already applied by X.
          D: [numberFormat(scale.unit, 1)],
          A: [numberFormat(scale.unit + "²", 1)],
        }),
      );
    }
    await setAnnotationMetadata(dict, context, m, scale);
    page.node.addAnnot(context.register(dict));
  }
}
