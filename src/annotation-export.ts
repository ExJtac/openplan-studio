import { linkPDFImageAsset } from "./image-markup/pdf-assets";
import type { ImageAssets } from "./image-markup/assets";
import { isTextMarkupKind } from "./text-markup";
import { isBoxedTextKind } from "./callout/markup";
import { normalizeGroups } from "./markup-groups";
import { measureDictionary } from "./pdf-measure";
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
  dimensionLabel,
  areaBreakdownLabels,
  appearanceStyle,
  isRadialMeasurementKind,
  polylengthLabels,
  wallAreaLabels,
  measurementKinds,
  markupScale,
  type Markup,
  type Scale,
} from "./model";
import {
  appearanceBounds,
  renderMarkupSVG,
  prepareMarkupAppearance,
  svgPNG,
} from "./appearance";
import { setAnnotationMetadata } from "./annotation-data";
// PDF 1.7, section 8.4: annotations and appearance streams.
// https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/pdfreference1.7old.pdf
const subtypes: Record<Markup["kind"], string> = {
  "text-highlight": "Highlight",
  underline: "Underline",
  strikeout: "StrikeOut",
  squiggle: "Squiggly",
  line: "Line",
  arrow: "Line",
  length: "Line",
  radius: "Line",
  diameter: "Line",
  rectangle: "Square",
  cloud: "Square",
  highlight: "Square",
  ellipse: "Circle",
  arc: "Stamp",
  pen: "Ink",
  text: "FreeText",
  callout: "Stamp",
  "text-box": "Stamp",
  image: "Stamp",
  polyline: "PolyLine",
  area: "Polygon",
  perimeter: "PolyLine",
  angle: "PolyLine",
  count: "Stamp",
  volume: "Polygon",
  "wall-area": "Stamp",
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
  assets?: ImageAssets,
) {
  await prepareMarkupAppearance(marks);
  const context = pdf.context;
  const font = marks.some((m) => m.kind === "text")
    ? await pdf.embedFont(StandardFonts.Helvetica)
    : null;
  if (font) await font.embed();
  for (const m of normalizeGroups(marks)) {
    const scale = markupScale(m, pageScale);
    const style = appearanceStyle(m);
    const bounds = appearanceBounds(m, view, scale);
    const image = await pdf.embedPng(
      await svgPNG(
        await renderMarkupSVG(m, view, scale, bounds, assets),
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
      context.flateStream(
        `q ${style.blendMode === "multiply" ? "/HighlightBlend gs " : ""}${matrix.join(" ")} cm /Image Do Q`,
        {
          Type: "XObject",
          Subtype: "Form",
          FormType: 1,
          BBox: [0, 0, rect[2] - rect[0], rect[3] - rect[1]],
          Resources: {
            XObject: { Image: image.ref },
            ...(style.blendMode === "multiply"
              ? {
                  ExtGState: {
                    HighlightBlend: { Type: "ExtGState", BM: "Multiply" },
                  },
                }
              : {}),
            ...(font ? { Font: { Helv: font.ref } } : {}),
          },
        },
      ),
    );
    const color = [1, 3, 5].map(
      (i) => parseInt(m.color.slice(i, i + 2), 16) / 255,
    );
    const withRise = m.kind === "polyline" && (m.riseDropMeters ?? 0) > 0;
    const withCutouts = !!m.cutouts?.length;
    const wall = wallAreaLabels(m, scale);
    const arc = m.kind === "arc";
    const boxedText = isBoxedTextKind(m.kind);
    const curvedPolylength = m.kind === "polyline" && !!m.segmentArcs;
    // A native Square or Circle is square to the page, so a turned box is
    // carried by its appearance.
    const turnedBox = m.boxAngle !== undefined;
    // A native FreeText reads along the page, so a turned note is carried by
    // its appearance as well.
    const turnedText = m.textAngle !== undefined;
    const appearanceStamp =
      withCutouts ||
      !!wall ||
      arc ||
      curvedPolylength ||
      boxedText ||
      turnedBox ||
      turnedText ||
      m.kind === "image";
    const subtype = appearanceStamp ? "Stamp" : subtypes[m.kind];
    let valuesText: string[] = [];
    if (withCutouts) {
      const parts = areaBreakdownLabels(m, scale);
      valuesText = [
        `Gross area ${parts.gross}`,
        `Total cutout deduction ${parts.deduction}`,
        `Net area ${parts.net}`,
        ...(parts.netVolume ? [`Net volume ${parts.netVolume}`] : []),
        ...(parts.hasEllipses
          ? ["Ellipse cutout quantities are approximate."]
          : []),
        ...(parts.curveOverestimate
          ? [`Net area curve overestimate at most ${parts.curveOverestimate}.`]
          : []),
        ...(parts.volumeCurveOverestimate
          ? [
              `Net volume curve overestimate at most ${parts.volumeCurveOverestimate}.`,
            ]
          : []),
        ...(parts.curveOverestimate
          ? ["Curve bounds are before numeric and display rounding."]
          : []),
      ];
    } else if (wall) {
      valuesText = [
        `Plan run ${wall.run}`,
        `Wall height ${wall.height}`,
        `Gross wall area ${wall.gross}`,
        `Opening deductions ${wall.deduction}`,
        ...wall.openings,
        `Net wall area ${wall.net}`,
      ];
    } else if (withRise || curvedPolylength) {
      const parts = polylengthLabels(m, scale);
      valuesText = [
        `Plan length ${parts.plan}`,
        `Rise/drop ${parts.riseDrop}`,
        `Total ${parts.total}`,
        ...(curvedPolylength && parts.curveBound
          ? [
              `Curved Polylength tolerance ±${parts.curveBound} before numeric and display rounding.`,
            ]
          : []),
      ];
    } else if (measurementKinds.has(m.kind)) {
      valuesText = [dimensionLabel(m, scale)];
    }
    const values = {
      Type: "Annot",
      Subtype: subtype,
      Rect: rect,
      F: 4,
      C: color,
      ...(!appearanceStamp && {
        BS: {
          Type: "Border",
          W: m.width / userUnit,
          S: style.dash.length ? "D" : "S",
          ...(style.dash.length
            ? { D: style.dash.map((v) => v / userUnit) }
            : {}),
        },
      }),
      CA: style.opacity * (m.kind === "text-highlight" ? style.fillOpacity : 1),
      T: PDFHexString.fromText(m.author),
      Contents: PDFHexString.fromText(
        [...valuesText, m.text].filter(Boolean).join("\n"),
      ),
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
    const vertices =
      m.kind === "perimeter" ? [...m.points, m.points[0]] : m.points;
    const flat = vertices.flatMap((p) => [p.x, p.y]);
    if (isTextMarkupKind(m.kind))
      dict.set(PDFName.of("QuadPoints"), context.obj(flat));
    if (subtype === "Line") dict.set(PDFName.of("L"), context.obj(flat));
    if (subtype === "Polygon" || subtype === "PolyLine")
      dict.set(PDFName.of("Vertices"), context.obj(flat));
    if (m.kind === "pen") dict.set(PDFName.of("InkList"), context.obj([flat]));
    if (m.kind === "arrow")
      dict.set(PDFName.of("LE"), context.obj(["None", "OpenArrow"]));
    if (m.kind === "cloud" && !turnedBox)
      dict.set(PDFName.of("BE"), context.obj({ S: "C", I: 1 }));
    if (!appearanceStamp && style.fill && style.fillOpacity > 0)
      dict.set(
        PDFName.of("IC"),
        context.obj(
          [1, 3, 5].map((i) => parseInt(style.fill!.slice(i, i + 2), 16) / 255),
        ),
      );
    if (m.kind === "count")
      dict.set(PDFName.of("Name"), PDFName.of("OpenPlanCount"));
    if (withCutouts) dict.set(PDFName.of("Name"), PDFName.of("OpenPlanCutout"));
    if (wall) dict.set(PDFName.of("Name"), PDFName.of("OpenPlanWallArea"));
    if (arc) dict.set(PDFName.of("Name"), PDFName.of("OpenPlanArc"));
    if (turnedBox)
      dict.set(PDFName.of("Name"), PDFName.of("OpenPlanTurnedBox"));
    if (turnedText)
      dict.set(PDFName.of("Name"), PDFName.of("OpenPlanTurnedText"));
    if (boxedText)
      dict.set(
        PDFName.of("Name"),
        PDFName.of(
          m.kind === "callout" ? "OpenPlanCallout" : "OpenPlanTextBox",
        ),
      );
    if (curvedPolylength)
      dict.set(PDFName.of("Name"), PDFName.of("OpenPlanCurvedPolylength"));
    if (m.kind === "image") {
      const id = m.imageAssetId!;
      dict.set(PDFName.of("Name"), PDFName.of("OpenPlanImage"));
      linkPDFImageAsset(dict, context, id, assets![id]);
    }
    if (m.kind === "text" && !turnedText)
      dict.set(
        PDFName.of("DA"),
        PDFString.of(`${color.join(" ")} rg /Helv ${13 / userUnit} Tf`),
      );
    if (
      !turnedBox &&
      ["rectangle", "cloud", "highlight", "ellipse"].includes(m.kind)
    ) {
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
    const lineDimension =
      m.kind === "length" || isRadialMeasurementKind(m.kind);
    const intent =
      withRise || appearanceStamp
        ? undefined
        : lineDimension
          ? "LineDimension"
          : ["polyline", "perimeter"].includes(m.kind)
            ? "PolyLineDimension"
            : m.kind === "area"
              ? "PolygonDimension"
              : undefined;
    if (intent) {
      dict.set(PDFName.of("IT"), PDFName.of(intent));
      if (scale)
        dict.set(PDFName.of("Measure"), measureDictionary(context, scale));
    }
    await setAnnotationMetadata(dict, context, m, scale);
    page.node.addAnnot(context.register(dict));
  }
}
