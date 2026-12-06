import { PermissionFlag, type PDFDocumentProxy } from "pdfjs-dist";
import { afterEach, expect, test, vi } from "vitest";
import { emptyProject } from "../model";
import { captureSnapshot, snapshotRasterSize } from "./capture";

const region = { x: 40, y: 52, width: 144.5, height: 84.5 };
const options = { dpi: 150, includeMarkups: false } as const;
const project = emptyProject("detail.pdf");
afterEach(() => vi.unstubAllGlobals());

test("rounds each edge up without changing physical selection and rejects oversized rasters", () => {
  expect(snapshotRasterSize(region, 72)).toEqual({ width: 145, height: 85 });
  expect(snapshotRasterSize(region, 150)).toEqual({ width: 302, height: 177 });
  expect(snapshotRasterSize(region, 300)).toEqual({ width: 603, height: 353 });
  expect(() => snapshotRasterSize({ ...region, width: 8_193 }, 72)).toThrow(
    /8,192 pixels/,
  );
  expect(() =>
    snapshotRasterSize({ ...region, width: 4_001, height: 4_000 }, 72),
  ).toThrow(/16 megapixels/);
});

test("checks PDF copy permission and rejects an oversized selection before canvas allocation", async () => {
  const createElement = vi.fn();
  const getPage = vi.fn(async () => ({
    rotate: 0,
    getViewport: () => ({ width: 3_000, height: 3_000 }),
  }));
  vi.stubGlobal("document", { createElement });
  const doc = {
    getPage,
    getPermissions: vi.fn(async () => new Set([PermissionFlag.PRINT])),
  };
  await expect(
    captureSnapshot(
      doc as unknown as PDFDocumentProxy,
      project,
      0,
      region,
      options,
      new AbortController().signal,
    ),
  ).rejects.toThrow(/does not allow copying/);
  expect(getPage).not.toHaveBeenCalled();
  doc.getPermissions.mockResolvedValue(new Set([PermissionFlag.COPY]));
  await expect(
    captureSnapshot(
      doc as unknown as PDFDocumentProxy,
      project,
      0,
      { ...region, width: 2_999, height: 2_999, x: 0, y: 0 },
      options,
      new AbortController().signal,
    ),
  ).rejects.toThrow(/16 megapixels/);
  expect(createElement).not.toHaveBeenCalled();
});

test("uses one selected canvas, accepts a normalized fractional edge, and cancels only its owned task", async () => {
  const controller = new AbortController();
  let rejectTask!: (error: Error) => void;
  const promise = new Promise<void>((_, reject) => {
    rejectTask = reject;
  });
  const task = {
    promise,
    cancel: vi.fn(() => rejectTask(new Error("PDF.js task cancelled"))),
  };
  let started!: () => void;
  const rendering = new Promise<void>((resolve) => {
    started = resolve;
  });
  const viewport = { width: 408.68, height: 120, convertToPdfPoint: vi.fn() };
  const getViewport = vi.fn(() => viewport);
  const render = vi.fn((_request: unknown) => {
    started();
    return task;
  });
  const doc = {
    getPermissions: vi.fn(async () => new Set([PermissionFlag.COPY])),
    getPage: vi.fn(async () => ({ rotate: 90, getViewport, render })),
    destroy: vi.fn(),
  };
  const canvas = { width: 0, height: 0, getContext: () => ({}) };
  const createElement = vi.fn((_tag: string) => canvas);
  vi.stubGlobal("document", { createElement });
  const x = 2.7153284671532845;
  const edge = { x, y: 20, width: viewport.width - x, height: 53 };
  expect(x + edge.width).toBeGreaterThan(viewport.width);
  const pending = captureSnapshot(
    doc as unknown as PDFDocumentProxy,
    { ...project, rotations: { 0: 180 } },
    0,
    edge,
    { ...options, dpi: 72 },
    controller.signal,
  );
  await rendering;
  expect(createElement.mock.calls).toEqual([["canvas"]]);
  expect(getViewport).toHaveBeenCalledWith({ scale: 1, rotation: 270 });
  expect([canvas.width, canvas.height]).toEqual([406, 53]);
  expect(render.mock.calls[0][0]).toMatchObject({
    canvas,
    viewport,
    transform: [406 / edge.width, 0, 0, 1, -edge.x * (406 / edge.width), -20],
  });
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(task.cancel).toHaveBeenCalledOnce();
  expect(doc.destroy).not.toHaveBeenCalled();
  expect([canvas.width, canvas.height]).toEqual([0, 0]);
});

test("rejects an oversized encoded PNG before reading it and releases the canvas", async () => {
  const encoded = { size: 8 * 1024 * 1024 + 1, arrayBuffer: vi.fn() };
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({}),
    toBlob: (callback: (value: typeof encoded) => void) => callback(encoded),
  };
  const view = { width: 300, height: 200 };
  const doc = {
    getPermissions: vi.fn(async () => null),
    getPage: vi.fn(async () => ({
      rotate: 0,
      getViewport: () => view,
      render: () => ({ promise: Promise.resolve(), cancel: vi.fn() }),
    })),
  };
  vi.stubGlobal("document", { createElement: () => canvas });
  await expect(
    captureSnapshot(
      doc as unknown as PDFDocumentProxy,
      project,
      0,
      region,
      options,
      new AbortController().signal,
    ),
  ).rejects.toThrow(/PNG exceeds 8 MiB/);
  expect(encoded.arrayBuffer).not.toHaveBeenCalled();
  expect([canvas.width, canvas.height]).toEqual([0, 0]);
});
