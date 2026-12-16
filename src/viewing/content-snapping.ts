import { AnnotationMode, OPS, type PDFDocumentProxy } from "pdfjs-dist";
import type { Point } from "../model";
import type { SnapTarget } from "./markup-snapping";

// Keep the index in PDF coordinates so a zoom, crop display or rotation
// doesn't trigger another traversal of the drawing commands.
type Box = readonly number[];
type Matrix = readonly number[];
type Visible = (point: Point) => boolean;
type State = {
  matrix: Matrix;
  visible: Visible;
  stroke: boolean;
  fill: boolean;
};
const identity = [1, 0, 0, 1, 0, 0];
function compose([a, b, c, d, e, f]: Matrix, [g, h, i, j, k, l]: Matrix) {
  return [
    a * g + c * h,
    b * g + d * h,
    a * i + c * j,
    b * i + d * j,
    a * k + c * l + e,
    b * k + d * l + f,
  ];
}
function clipped(state: State, [x0, y0, x1, y1]: Box): Visible {
  const {
    visible,
    matrix: [a, b, c, d, e, f],
  } = state;
  const det = a * d - b * c;
  if (!det) return () => false;
  return (p) => {
    const x = ((p.x - e) * d - (p.y - f) * c) / det,
      y = ((p.y - f) * a - (p.x - e) * b) / det;
    return x >= x0 && x <= x1 && y >= y0 && y <= y1 && visible(p);
  };
}
const cells = 96;
const limit = 180_000;
export class ContentIndex {
  private buckets = new Map<number, SnapTarget[]>();
  private col: (x: number) => number;
  private row: (y: number) => number;
  count = 0;
  constructor([x0, y0, x1, y1]: Box) {
    const cell = (p: number) =>
      Math.max(0, Math.min(cells - 1, Math.floor(p * cells)));
    this.col = (x) => cell((x - x0) / (x1 - x0));
    this.row = (y) => cell((y - y0) / (y1 - y0));
  }
  add(point: Point, kind: SnapTarget["kind"]) {
    if (this.count >= limit)
      throw new RangeError("Too many snap points on this sheet");
    const key = this.row(point.y) * cells + this.col(point.x);
    const bucket = this.buckets.get(key) ?? [];
    bucket.push({ point, kind, content: true });
    this.buckets.set(key, bucket);
    this.count++;
  }
  near(point: Point, radius: number) {
    const nearby: SnapTarget[] = [];
    const right = this.col(point.x + radius),
      top = this.row(point.y + radius);
    for (let y = this.row(point.y - radius); y <= top; y++)
      for (let x = this.col(point.x - radius); x <= right; x++) {
        const bucket = this.buckets.get(y * cells + x);
        if (bucket)
          for (const t of bucket)
            if (
              Math.abs(t.point.x - point.x) <= radius &&
              Math.abs(t.point.y - point.y) <= radius
            )
              nearby.push(t);
      }
    return nearby;
  }
}

// PDF.js 6 constructPath packs Move, Line, Cubic, Quadratic and Close
// into one DrawOPS array. Control handles are not points on the curve.
function path(
  data: ArrayLike<number>,
  state: State,
  index: ContentIndex,
  close: boolean,
) {
  const {
    matrix: [a, b, c, d, e, f],
    visible,
  } = state;
  let i = 0;
  const read = () => {
    const x = data[i++],
      y = data[i++];
    return { x: a * x + c * y + e, y: b * x + d * y + f };
  };
  const half = (p: Point, q: Point) => ({
    x: (p.x + q.x) / 2,
    y: (p.y + q.y) / 2,
  });
  let start: Point | undefined, last: Point | undefined;
  const segment = (end: Point, mid?: Point) => {
    if (!last) throw new Error("Missing path start");
    if (mid || end.x !== last.x || end.y !== last.y) {
      if (last === start && visible(last)) index.add(last, "endpoint");
      const middle = mid ?? half(last, end);
      if (visible(middle)) index.add(middle, "midpoint");
      if (end !== start && visible(end)) index.add(end, "endpoint");
    }
    last = end;
  };
  const finish = () => {
    if (start && last !== start) segment(start);
  };
  while (i < data.length) {
    const op = data[i++];
    if (op === 0) {
      if (close) finish();
      last = start = read();
    } else if (op === 1) segment(read());
    else if ((op === 2 || op === 3) && last) {
      const c1 = read(),
        c2 = op === 2 ? read() : null,
        end = read();
      const left = half(last, c1),
        right = half(c2 ?? c1, end);
      if (c2) {
        const center = half(c1, c2);
        segment(end, half(half(left, center), half(center, right)));
      } else segment(end, half(left, right));
    } else if (op === 4) finish();
    else throw new Error("Unsupported drawing path");
  }
  if (close) finish();
}

// Accept only a single axis-aligned clipping rectangle in local coordinates.
// Skip unknown clip shapes rather than attracting a cursor to hidden content.
function rectangle(data: ArrayLike<number>): Box | null {
  if (data.length !== 13 && data.length !== 15 && data.length !== 12)
    return null;
  if (data[0] !== 0 || data[3] !== 1 || data[6] !== 1 || data[9] !== 1)
    return null;
  const x = data[1],
    y = data[2],
    u = data[7],
    v = data[8];
  if (data.length === 13 && data[12] !== 4) return null;
  if (
    data.length === 15 &&
    (data[12] !== 1 || data[13] !== x || data[14] !== y)
  )
    return null;
  if (!(
    (data[4] === u && data[5] === y && data[10] === x && data[11] === v) ||
    (data[4] === x && data[5] === v && data[10] === u && data[11] === y)
  ))
    return null;
  return [Math.min(x, u), Math.min(y, v), Math.max(x, u), Math.max(y, v)];
}

type Commands = { fnArray: number[]; argsArray: unknown[][] };
export async function indexContent(
  { fnArray, argsArray }: Commands,
  box: Box,
  layerVisible: (group: unknown) => boolean,
  signal: AbortSignal,
) {
  const index = new ContentIndex(box);
  let state: State = {
    matrix: identity,
    visible: () => true,
    stroke: true,
    fill: true,
  };
  state.visible = clipped(state, box);
  const stack: State[] = [];
  const layers = [true];
  let clip = false,
    work = 0;
  for (let i = 0; i < fnArray.length; i++) {
    if (++work >= 4096) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      signal.throwIfAborted();
      work = 0;
    }
    const fn = fnArray[i],
      args = argsArray[i] ?? [];
    if (
      fn === OPS.save ||
      fn === OPS.paintFormXObjectBegin ||
      fn === OPS.beginGroup
    ) {
      if (stack.length >= 128)
        throw new Error("Too many nested graphics states");
      stack.push(state);
      state = { ...state };
      if (fn === OPS.paintFormXObjectBegin) {
        if (args[0]) state.matrix = compose(state.matrix, args[0] as Matrix);
        if (args[1]) state.visible = clipped(state, args[1] as Box);
      } else if (
        fn === OPS.beginGroup &&
        (args[0] as { smask?: unknown })?.smask
      )
        state.visible = () => false;
    } else if (
      fn === OPS.restore ||
      fn === OPS.paintFormXObjectEnd ||
      fn === OPS.endGroup
    ) {
      state = stack.pop() ?? state;
    } else if (
      fn === OPS.beginMarkedContentProps ||
      fn === OPS.beginMarkedContent
    ) {
      layers.push(
        !!layers.at(-1) &&
          (args[0] !== "OC" || (!!args[1] && layerVisible(args[1]))),
      );
    } else if (fn === OPS.endMarkedContent) {
      if (layers.length > 1) layers.pop();
    } else if (fn === OPS.transform)
      state.matrix = compose(state.matrix, args as number[]);
    else if (fn === OPS.setGState) {
      for (const [key, value] of args[0] as [string, number][]) {
        if (key === "CA") state.stroke = value > 0;
        if (key === "ca") state.fill = value > 0;
      }
    } else if (fn === OPS.clip || fn === OPS.eoClip) clip = true;
    else if (fn === OPS.constructPath) {
      const paint = args[0] as number,
        data = (args[1] as ArrayLike<number>[])?.[0];
      const fill = paint >= OPS.fill && paint <= OPS.closeEOFillStroke;
      const stroke =
        paint === OPS.stroke ||
        paint === OPS.closeStroke ||
        (paint >= OPS.fillStroke && paint <= OPS.closeEOFillStroke);
      if (
        data &&
        layers.at(-1) &&
        ((fill && state.fill) || (stroke && state.stroke))
      ) {
        work += data.length;
        path(data, state, index, fill || paint === OPS.closeStroke);
      }
      if (clip) {
        const rect = data && rectangle(data);
        state.visible = rect ? clipped(state, rect) : () => false;
        clip = false;
      }
    }
  }
  return index;
}

export async function readContent(
  doc: PDFDocumentProxy,
  page: number,
  signal: AbortSignal,
) {
  const sheet = await doc.getPage(page + 1);
  signal.throwIfAborted();
  const [ops, layers] = await Promise.all([
    sheet.getOperatorList({ annotationMode: AnnotationMode.DISABLE }),
    doc.getOptionalContentConfig({ intent: "display" }),
  ]);
  signal.throwIfAborted();
  return indexContent(ops, sheet.view, (g) => layers.isVisible(g), signal);
}
