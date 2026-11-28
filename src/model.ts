import { z } from "zod";
export const pointSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
});
export type Point = z.infer<typeof pointSchema>;
export const kinds = [
  "line",
  "arrow",
  "rectangle",
  "ellipse",
  "cloud",
  "pen",
  "highlight",
  "text",
  "length",
  "polyline",
  "area",
  "perimeter",
  "angle",
  "count",
  "volume",
  "polygon",
  "path",
] as const;
export type Kind = (typeof kinds)[number];
export type Tool = Kind | "select" | "calibrate";
export const units = { ft: 0.3048, in: 0.0254, m: 1, mm: 0.001 };
export type Unit = keyof typeof units;
export const scaleSchema = z.object({
  metersPerPoint: z.number().positive().finite(),
  unit: z.enum(["ft", "in", "m", "mm"]),
  label: z.string(),
});
export type Scale = z.infer<typeof scaleSchema>;
export const markupSchema = z
  .object({
    id: z.string().min(1),
    page: z.number().int().nonnegative(),
    kind: z.enum(kinds),
    points: z.array(pointSchema).min(1),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    width: z.number().nonnegative().finite(),
    opacity: z.number().min(0).max(1).optional(),
    fillColor: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .optional(),
    fillOpacity: z.number().min(0).max(1).optional(),
    dash: z
      .array(z.number().nonnegative().finite())
      .refine(
        (values) => values.length === 0 || values.some((v) => v > 0),
        "Dash pattern must include a positive segment.",
      )
      .optional(),
    text: z.string(),
    subject: z.string().optional(),
    author: z.string(),
    status: z.enum(["Open", "Accepted", "Rejected", "Resolved"]),
    layer: z.string(),
    created: z.string(),
    depthMeters: z.number().nonnegative().finite(),
  })
  .superRefine((m, ctx) => {
    const min = ["area", "perimeter", "angle", "volume", "polygon"].includes(
      m.kind,
    )
      ? 3
      : ["text", "count"].includes(m.kind)
        ? 1
        : 2;
    const variable = [
      "pen",
      "polyline",
      "area",
      "perimeter",
      "volume",
      "polygon",
      "path",
    ].includes(m.kind);
    if (m.points.length < min || (!variable && m.points.length !== min))
      ctx.addIssue({
        code: "custom",
        message: `${m.kind} requires ${variable ? "at least " : "exactly "}${min} points`,
      });
  });
export type Markup = z.infer<typeof markupSchema>;
export const annotationSourceSchema = z.object({
  page: z.number().int().nonnegative(),
  ref: z.string().regex(/^\d+ \d+ R$/),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  scope: z.enum(["annotation", "document"]).optional(),
});
export type AnnotationSource = z.infer<typeof annotationSourceSchema>;
export const cropBoxSchema = z
  .object({
    x: z.number().finite(),
    y: z.number().finite(),
    width: z.number().positive().finite(),
    height: z.number().positive().finite(),
  })
  .refine(
    (b) => Number.isFinite(b.x + b.width) && Number.isFinite(b.y + b.height),
    "Crop coordinates must be finite.",
  );
export type CropBox = z.infer<typeof cropBoxSchema>;
const currentProjectSchema = z
  .object({
    format: z.literal("openplan-studio"),
    version: z.literal(5),
    crops: z
      .record(z.string().regex(/^(0|[1-9]\d*)$/), cropBoxSchema)
      .default({}),
    sourceDocuments: z
      .array(
        z.object({
          id: z.string().regex(/^[a-zA-Z0-9_-]+$/),
          name: z.string().min(1),
          digest: z.string().regex(/^[a-f0-9]{64}$/),
          pageStart: z.number().int().nonnegative(),
          pageCount: z.number().int().positive(),
        }),
      )
      .min(1)
      .optional(),
    documentDigest: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    pageOrder: z.array(z.number().int().nonnegative()).min(1).optional(),
    name: z.string(),
    markups: z.array(markupSchema),
    annotationSources: z.array(annotationSourceSchema).default([]),
    scales: z.record(z.string().regex(/^(0|[1-9]\d*)$/), scaleSchema),
    hiddenLayers: z.array(z.string()),
    rotations: z.record(
      z.string().regex(/^(0|[1-9]\d*)$/),
      z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
    ),
  })
  .superRefine((project, ctx) => {
    if (!!project.sourceDocuments !== !!project.documentDigest)
      ctx.addIssue({
        code: "custom",
        message:
          "Source documents and working PDF digest must be recorded together.",
      });
    let nextPage = 0;
    const sourceIds = new Set<string>();
    for (const source of project.sourceDocuments ?? []) {
      if (sourceIds.has(source.id) || source.pageStart !== nextPage)
        ctx.addIssue({
          code: "custom",
          path: ["sourceDocuments"],
          message:
            "Source documents must have unique IDs and contiguous page ranges.",
        });
      sourceIds.add(source.id);
      nextPage += source.pageCount;
    }

    if (
      project.pageOrder &&
      new Set(project.pageOrder).size !== project.pageOrder.length
    )
      ctx.addIssue({
        code: "custom",
        path: ["pageOrder"],
        message: "Each source page may appear only once in the sheet order.",
      });
    const refs = new Set<string>();
    project.annotationSources.forEach((source, index) => {
      const key = source.page + ":" + source.ref;
      if (refs.has(key))
        ctx.addIssue({
          code: "custom",
          path: ["annotationSources", index],
          message: "Imported annotation sources must be unique.",
        });
      refs.add(key);
    });
    const ids = new Set<string>();
    project.markups.forEach((markup, index) => {
      if (ids.has(markup.id))
        ctx.addIssue({
          code: "custom",
          path: ["markups", index, "id"],
          message: "Markup IDs must be unique.",
        });
      ids.add(markup.id);
    });
  });
export const projectSchema = z.preprocess((value) => {
  if (value && typeof value === "object" && "version" in value) {
    const legacy = value as Record<string, unknown>;
    if (legacy.version === 5) return value;
    if (
      legacy.crops !== undefined &&
      (!legacy.crops ||
        typeof legacy.crops !== "object" ||
        Array.isArray(legacy.crops) ||
        Object.keys(legacy.crops).length)
    )
      return value;
    if (legacy.version === 4) return { ...legacy, version: 5 };
    if (
      legacy.sourceDocuments !== undefined ||
      legacy.documentDigest !== undefined
    )
      return value;
    if (legacy.version === 3) return { ...legacy, version: 5 };
    if (legacy.pageOrder !== undefined) return value;
    if (
      legacy.version === 2 ||
      (legacy.version === 1 &&
        (legacy.annotationSources === undefined ||
          (Array.isArray(legacy.annotationSources) &&
            legacy.annotationSources.length === 0)))
    )
      return { ...legacy, version: 5 };
  }
  return value;
}, currentProjectSchema);
export type Project = z.infer<typeof projectSchema>;
export const emptyProject = (name: string): Project => ({
  format: "openplan-studio",
  version: 5,
  crops: {},
  name,
  markups: [],
  annotationSources: [],
  scales: {},
  hiddenLayers: [],
  rotations: {},
});
// Source page indices remain stable; pageOrder only selects and orders the working sheets.
export function orderedPages(project: Project, pageCount: number): number[] {
  const order =
    project.pageOrder ?? Array.from({ length: pageCount }, (_, i) => i);
  if (!order.length || order.some((i) => i >= pageCount))
    throw new Error(
      "Project sheet order references a page outside its source PDF.",
    );
  return order;
}
export function validateProjectPages(project: Project, pageCount: number) {
  orderedPages(project, pageCount);
  if (
    project.markups.some((m) => m.page >= pageCount) ||
    project.annotationSources.some((s) => s.page >= pageCount) ||
    [
      ...Object.keys(project.scales),
      ...Object.keys(project.rotations),
      ...Object.keys(project.crops),
    ].some((k) => Number(k) >= pageCount) ||
    (project.sourceDocuments &&
      project.sourceDocuments.reduce((sum, s) => sum + s.pageCount, 0) !==
        pageCount)
  )
    throw new Error("Project references do not match its working PDF pages.");
}
export function sourcePageDescription(project: Project, page: number) {
  const source = project.sourceDocuments?.find(
    (s) => page >= s.pageStart && page < s.pageStart + s.pageCount,
  );
  return source
    ? `${source.name} · page ${page - source.pageStart + 1}`
    : `Source page ${page + 1}`;
}
export function includesPage(project: Project, sourcePage: number) {
  return !project.pageOrder || project.pageOrder.includes(sourcePage);
}
export function pageNumber(
  project: Project,
  sourcePage: number,
): number | null {
  if (!project.pageOrder) return sourcePage + 1;
  const index = project.pageOrder.indexOf(sourcePage);
  return index < 0 ? null : index + 1;
}
export function includedMarkups(project: Project) {
  return project.markups.filter((m) => includesPage(project, m.page));
}
export const distance = (a: Point, b: Point) =>
  Math.hypot(a.x - b.x, a.y - b.y);
export function pathLength(points: Point[], closed = false) {
  let v = 0;
  for (let i = 1; i < points.length; i++)
    v += distance(points[i - 1], points[i]);
  if (closed && points.length > 2) v += distance(points.at(-1)!, points[0]);
  return v;
}
export function area(points: Point[]) {
  return (
    Math.abs(
      points.reduce((sum, p, i) => {
        const q = points[(i + 1) % points.length];
        return sum + p.x * q.y - q.x * p.y;
      }, 0),
    ) / 2
  );
}
export function angle(points: Point[]) {
  if (points.length < 3) return 0;
  const [a, b, c] = points;
  const den = distance(a, b) * distance(b, c);
  return den === 0
    ? 0
    : (Math.acos(
        Math.max(
          -1,
          Math.min(
            1,
            ((a.x - b.x) * (c.x - b.x) + (a.y - b.y) * (c.y - b.y)) / den,
          ),
        ),
      ) *
        180) /
        Math.PI;
}
export const measurementKinds = new Set<Kind>([
  "length",
  "polyline",
  "area",
  "perimeter",
  "angle",
  "count",
  "volume",
]);
export function measurement(
  m: Markup,
  scale?: Scale,
): { value: number; unit: string } | null {
  if (m.kind === "count") return { value: 1, unit: "count" };
  if (m.kind === "angle") return { value: angle(m.points), unit: "°" };
  if (!measurementKinds.has(m.kind) || !scale) return null;
  const factor = scale.metersPerPoint / units[scale.unit];
  if (m.kind === "area" || m.kind === "volume")
    return {
      value:
        area(m.points) *
        factor ** 2 *
        (m.kind === "volume" ? m.depthMeters / units[scale.unit] : 1),
      unit: scale.unit + (m.kind === "volume" ? "³" : "²"),
    };
  return {
    value: pathLength(m.points, m.kind === "perimeter") * factor,
    unit: scale.unit,
  };
}
export function label(m: Markup, scale?: Scale) {
  const result = measurement(m, scale);
  return result
    ? `${result.value.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${result.unit}`
    : measurementKinds.has(m.kind)
      ? "Set page scale"
      : m.text;
}
export function calibrate(a: Point, b: Point, real: number, unit: Unit): Scale {
  const d = distance(a, b);
  if (d < 1e-6 || !Number.isFinite(real) || real <= 0)
    throw new Error(
      "Choose two different points and enter a positive distance.",
    );
  return {
    metersPerPoint: (real * units[unit]) / d,
    unit,
    label: `Calibrated in ${unit}`,
  };
}
export function ratioScale(ratio: number, unit: Unit, userUnit = 1): Scale {
  if (!Number.isFinite(ratio) || ratio <= 0)
    throw new Error("Scale ratio must be positive.");
  return {
    metersPerPoint: ((ratio * 0.0254) / 72) * userUnit,
    unit,
    label: `1:${ratio}`,
  };
}
export function csvRows(rows: unknown[][]): string {
  const quote = (s: unknown) => {
    let v = String(s);
    if (/^[=+\-@\t\r]/.test(v)) v = "'" + v;
    return '"' + v.replaceAll('"', '""') + '"';
  };
  return rows.map((r) => r.map(quote).join(",")).join("\r\n");
}
export function markupCSV(project: Project): string {
  const rows = [
    [
      "Page",
      "Type",
      "Label / comment",
      "Value",
      "Unit",
      "Author",
      "Status",
      "Layer",
      "Created",
      "Subject",
    ],
    ...includedMarkups(project).map((m) => {
      const v = measurement(m, project.scales[m.page]);
      return [
        pageNumber(project, m.page),
        m.kind,
        m.text,
        v?.value ?? "",
        v?.unit ?? "",
        m.author,
        m.status,
        m.layer,
        m.created,
        m.subject ?? "",
      ];
    }),
  ];
  return csvRows(rows);
}

export type QuantityTotal = {
  kind: Kind;
  layer: string;
  unit: string;
  value: number;
  markupIds: string[];
};
export function quantitySummary(project: Project, markups = project.markups) {
  const groups = new Map<string, QuantityTotal>();
  const unscaled: string[] = [];
  for (const markup of markups) {
    if (!includesPage(project, markup.page)) continue;
    if (!measurementKinds.has(markup.kind) || markup.kind === "angle") continue;
    const result = measurement(markup, project.scales[markup.page]);
    if (!result) {
      unscaled.push(markup.id);
      continue;
    }
    const key = JSON.stringify([markup.kind, markup.layer, result.unit]);
    const existing = groups.get(key);
    if (existing) {
      existing.value += result.value;
      existing.markupIds.push(markup.id);
    } else
      groups.set(key, {
        kind: markup.kind,
        layer: markup.layer,
        ...result,
        markupIds: [markup.id],
      });
  }
  return { totals: [...groups.values()], unscaled };
}
export function quantityCSV(project: Project, markups = project.markups) {
  const summary = quantitySummary(project, markups);
  return csvRows([
    [
      "Type",
      "Layer",
      "Total",
      "Unit",
      "Markup count",
      "Markup IDs",
      "Coverage",
    ],
    ...summary.totals.map((row) => [
      row.kind,
      row.layer,
      row.value,
      row.unit,
      row.markupIds.length,
      row.markupIds.join(";"),
      "Measured",
    ]),
    ...summary.unscaled.map((id) => {
      const m = markups.find((m) => m.id === id)!;
      return [m.kind, m.layer, "", "", 1, id, "Missing page scale"];
    }),
  ]);
}

export function appearanceStyle(m: Markup) {
  const filled = ["area", "perimeter", "volume"].includes(m.kind);
  return {
    stroke: m.color,
    width: m.width,
    opacity: m.opacity ?? 1,
    dash: m.dash ?? [],
    fill:
      m.fillColor ?? (m.kind === "highlight" || filled ? m.color : undefined),
    fillOpacity:
      m.fillOpacity ?? (m.kind === "highlight" ? 0.25 : filled ? 0.1 : 1),
  };
}
