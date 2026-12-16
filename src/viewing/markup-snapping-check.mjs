import { expect } from "@playwright/test";
import { PDFDocument, PDFName, PDFNumber, degrees } from "pdf-lib";
import JSZip from "jszip";

const pdfPoint = ([x, y]) => ({ x: 20 + y / 2, y: 30 + x / 2 });
const scale = {
  metersPerPoint: 0.1,
  metersPerPointY: 0.05,
  unit: "m",
  label: "Separate axes",
};

export function snapMarkupsAfterReopen(markups) {
  const edit = markups.find((m) => m.id === "editable");
  return {
    editable: edit?.points,
    added: markups.slice(-4).map((m) => ({ kind: m.kind, points: m.points })),
    arcMidpoint: markups.find((m) => m.id === "arc")?.segmentArcs[0].midpoint,
  };
}
export const expectedSnapMarkups = {
  editable: [
    [180, 320],
    [255, 315],
  ].map(pdfPoint),
  added: [
    {
      kind: "length",
      points: [
        [92, 115],
        [124, 105],
      ].map(pdfPoint),
    },
    {
      kind: "length",
      points: [
        [92, 200],
        [130, 175],
      ].map(pdfPoint),
    },
    {
      kind: "polyline",
      points: [
        [100, 250],
        [147, 250],
      ].map(pdfPoint),
    },
    {
      kind: "length",
      points: [
        [150, 240],
        [230, 240],
      ].map(pdfPoint),
    },
  ],
  arcMidpoint: pdfPoint([300, 50]),
};

export async function verifyMarkupSnapping(page, capture) {
  const pdf = await PDFDocument.create();
  const sheet = pdf.addPage([360, 320]);
  sheet.setCropBox(20, 30, 250, 220);
  sheet.setRotation(degrees(90));
  sheet.drawLine({ start: pdfPoint([150, 240]), end: pdfPoint([310, 240]) });
  sheet.node.set(PDFName.of("UserUnit"), PDFNumber.of(2));
  pdf.addPage([360, 320]);
  const original = await pdf.save();
  const open = page.getByLabel("Open PDF or project");
  await open.setInputFiles({
    name: "Snap neighbor.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(original),
  });
  const neighbor = page.getByRole("tab", {
    name: "Snap neighbor.pdf",
    exact: true,
  });
  await expect(neighbor).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("drawing-surface")).toBeVisible();
  await expect(
    page.getByText("Document opened locally", { exact: true }),
  ).toBeVisible();
  const record = (id, text, paperPoints, extra = {}) => ({
    id,
    text,
    page: 0,
    kind: "line",
    points: paperPoints.map(pdfPoint),
    color: "#b92d2b",
    width: 2,
    author: "Reviewer",
    status: "Open",
    layer: "General",
    created: "",
    depthMeters: 0,
    ...extra,
  });
  const groupPath = [{ id: "paired", name: "Visible and hidden pair" }];
  const marks = [
    record("raw-target", "Raw control target", [
      [130, 105],
      [160, 105],
    ]),
    record(
      "visible",
      "Visible endpoint",
      [
        [130, 175],
        [160, 175],
      ],
      { groupPath },
    ),
    record(
      "hidden",
      "Hidden endpoint",
      [
        [124, 175],
        [124, 160],
      ],
      { layer: "Hidden", groupPath },
    ),
    record(
      "other-page",
      "Another sheet endpoint",
      [
        [124, 175],
        [124, 160],
      ],
      { page: 1 },
    ),
    record("off-crop", "Outside crop", [
      [-2, 65],
      [-2, 90],
    ]),
    record("shift-target", "Off angle endpoint", [
      [150, 253],
      [165, 253],
    ]),
    record(
      "editable",
      "Editable path",
      [
        [180, 320],
        [215, 320],
      ],
      { kind: "path" },
    ),
    record("move-target", "Edit endpoint", [
      [255, 315],
      [270, 315],
    ]),
    record("arc-move", "Arc handle target", [
      [380, 90],
      [400, 90],
    ]),
    record(
      "arc",
      "Curved target",
      [
        [270, 80],
        [330, 80],
      ],
      {
        kind: "polyline",
        showCaption: false,
        calibration: { kind: "page", scale },
        segmentArcs: {
          0: { midpoint: pdfPoint([300, 50]), halfSweep: Math.PI / 2 },
        },
      },
    ),
  ];
  const archive = new JSZip();
  archive.file("document.pdf", original);
  archive.file(
    "project.json",
    JSON.stringify({
      format: "openplan-studio",
      version: 18,
      name: "Snap fixture.pdf",
      scales: { 0: scale },
      rotations: {},
      hiddenLayers: ["Hidden"],
      markups: marks,
    }),
  );
  await open.setInputFiles({
    name: "snap-fixture.ops",
    mimeType: "application/zip",
    buffer: await archive.generateAsync({ type: "nodebuffer" }),
  });
  const tab = page.getByRole("tab", { name: /Snap fixture.pdf/ });
  await expect(tab).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByText("Document opened locally", { exact: true }),
  ).toBeVisible();
  const surface = page.getByTestId("drawing-surface");
  const row = page.locator("tbody tr");
  const button = (name) => page.getByRole("button", { name, exact: true });
  const zoom = page.locator(".view-controls");
  const checkbox = page.getByRole("checkbox", {
    name: "Snap to Markup",
    exact: true,
  });
  const guide = surface.getByTestId("markup-snap-guide");
  const presentAt = async (kind, x, y, scale = 1) => {
    await expect(guide).toHaveAttribute("data-target-kind", kind);
    const [left, top] = await guide.evaluate((node) => [
      Number(node.getAttribute("x")),
      Number(node.getAttribute("y")),
    ]);
    expect(left + 4 / scale).toBeCloseTo(x, 8);
    expect(top + 4 / scale).toBeCloseTo(y, 8);
  };
  const client = async (point, cssX = 0, cssY = 0) =>
    surface.evaluate(
      async (svg, { point, cssX, cssY }) => {
        const viewport = svg.closest(".viewport");
        const bounds = viewport.getBoundingClientRect();
        const left = bounds.left + viewport.clientLeft;
        const top = bounds.top + viewport.clientTop;
        const right = left + viewport.clientWidth;
        const bottom = top + viewport.clientHeight;
        const position = () => {
          const rect = svg.getBoundingClientRect();
          return [
            rect.x + (point[0] * rect.width) / 440 + cssX,
            rect.y + (point[1] * rect.height) / 500 + cssY,
          ];
        };
        const [x, y] = position();
        const dx = x - Math.max(left + 12, Math.min(right - 12, x));
        const dy = y - Math.max(top + 12, Math.min(bottom - 12, y));
        if (dx || dy) {
          viewport.scrollBy(dx, dy);
          await new Promise(requestAnimationFrame);
        }
        const where = position();
        const hit = document.elementFromPoint(...where);
        if (!hit || !svg.contains(hit))
          throw new Error(
            `Sheet point ${point} is outside the visible drawing at ${where}.`,
          );
        return where;
      },
      { point, cssX, cssY },
    );
  const move = async (point, cssX = 0, cssY = 0) => {
    await page.mouse.move(...(await client(point, cssX, cssY)));
  };
  const startDrag = async (point) => {
    await move(point);
    await page.mouse.down();
  };
  const clickAt = async (point) => page.mouse.click(...(await client(point)));
  const dragHandle = async (handle, to, cssX = 0, cssY = 0) => {
    await handle.scrollIntoViewIfNeeded();
    const box = await handle.boundingBox();
    if (!box) throw new Error("The edit handle is not visible.");
    await page.mouse.move(
      box.x + box.width / 2 + cssX,
      box.y + box.height / 2 + cssY,
    );
    await page.mouse.down();
    await move(to, cssX, cssY);
  };
  const dirty = tab.getByLabel("Unsaved changes");
  const initialRows = await row.count();
  await expect(checkbox).not.toBeChecked();
  await checkbox.check();
  await expect(dirty).toHaveCount(0);
  await button("Zoom in").click();
  await expect(zoom.getByText("100%", { exact: true })).toBeVisible();

  // Release real implicit pointer capture before up. A pending dragged tool
  // must not commit on the next move/up once capture was lost.
  await button("Length").click();
  await surface.evaluate((node) =>
    node.addEventListener(
      "pointerdown",
      (e) => {
        node.dataset.snapTestPointer = String(e.pointerId);
      },
      { once: true },
    ),
  );
  await startDrag([92, 200]);
  await move([124, 175]);
  await presentAt("endpoint", 130, 175);
  await surface.evaluate((node) => {
    const id = Number(node.dataset.snapTestPointer);
    delete node.dataset.snapTestPointer;
    if (!node.hasPointerCapture(id))
      throw new Error("The drag did not capture its pointer.");
    node.releasePointerCapture(id);
  });
  await move([125, 175]);
  await page.mouse.up();
  await expect(row).toHaveCount(initialRows);
  await expect(button("Undo")).toBeDisabled();

  // Switching tabs while holding a drag unmounts its surface. Enter on the
  // original tab must not resurrect the abandoned draft.
  await startDrag([92, 200]);
  await move([124, 175]);
  await presentAt("endpoint", 130, 175);
  await page.keyboard.press("Control+Shift+Tab");
  await expect(neighbor).toHaveAttribute("aria-selected", "true");
  await page.mouse.up();
  await page.keyboard.press("Control+Tab");
  await expect(tab).toHaveAttribute("aria-selected", "true");
  await expect(surface).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(row).toHaveCount(initialRows);
  await expect(button("Undo")).toBeDisabled();
  await expect(dirty).toHaveCount(0);

  await startDrag([92, 200]);
  await move([124, 175]);
  await presentAt("endpoint", 130, 175);
  await checkbox.press("Space");
  await expect(checkbox).not.toBeChecked();
  await page.mouse.up();
  await expect(row).toHaveCount(initialRows);
  await expect(button("Undo")).toBeDisabled();

  await startDrag([92, 115]);
  await move([124, 105]);
  await expect(guide).toHaveCount(0);
  await page.mouse.up();
  await expect(row).toHaveCount(initialRows + 1);
  await checkbox.check();
  await startDrag([92, 200]);
  await move([124, 175]);
  await presentAt("endpoint", 130, 175);
  if (capture) await capture();
  await page.mouse.up();
  await expect(guide).toHaveCount(0);
  await expect(row).toHaveCount(initialRows + 2);

  await button("Polylength").click();
  await move([4, 65]);
  await expect(guide).toHaveCount(0);
  for (const level of [1, 1.3]) {
    if (level !== 1) {
      for (let step = 0; step < 3; step++) await button("Zoom in").click();
      await expect(zoom.getByText("130%", { exact: true })).toBeVisible();
    }
    await move([300, 50], 7);
    await presentAt("midpoint", 300, 50, level);
    await move([300, 50], 9);
    await expect(guide).toHaveCount(0);
  }
  for (let step = 0; step < 3; step++) await button("Zoom out").click();
  await expect(zoom.getByText("100%", { exact: true })).toBeVisible();

  await clickAt([100, 250]);
  await move([147, 250]);
  await presentAt("endpoint", 150, 253);
  // No scroll is necessary to clear a cue when pan takes capture.
  await page.mouse.down({ button: "middle" });
  await expect(guide).toHaveCount(0);
  await page.mouse.up({ button: "middle" });
  await move([146, 250]);
  await presentAt("endpoint", 150, 253);
  await page.keyboard.down("Shift");
  await expect(guide).toHaveCount(0);
  await clickAt([147, 250]);
  await page.keyboard.up("Shift");
  await page.keyboard.press("Enter");
  await expect(row).toHaveCount(initialRows + 3);
  await expect(guide).toHaveCount(0);

  await button("Select").click();
  const editable = row.filter({ hasText: "Editable path" });
  await editable.click();
  const handle = surface.getByTestId("vertex-1");
  await dragHandle(handle, [186, 320]);
  await expect(guide).toHaveCount(0);
  await page.mouse.up();
  await expect(handle).toHaveAttribute("cx", "186");
  await button("Undo").click();
  await editable.click();
  await expect(handle).toHaveAttribute("cx", "215");

  // Send release at B without a preceding move to B. The shown preview at A
  // must not become the committed point.
  await dragHandle(handle, [205, 333]);
  const session = await page.context().newCDPSession(page);
  try {
    const [x, y] = await client([249, 315]);
    await session.send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      button: "left",
      buttons: 0,
      clickCount: 1,
      x,
      y,
    });
  } finally {
    await session.detach();
    await page.mouse.up();
  }
  await expect(handle).toHaveAttribute("cx", "255");
  await expect(handle).toHaveAttribute("cy", "315");
  await expect(guide).toHaveCount(0);

  const selectArc = async () => {
    await row.filter({ hasText: "Curved target" }).click();
    await page
      .getByRole("group", { name: "Polylength segments" })
      .getByRole("combobox", { name: "Segment" })
      .selectOption("0");
  };
  await selectArc();
  await button("Refit through point").click();
  await move([375, 90]);
  await presentAt("endpoint", 380, 90);
  await clickAt([375, 90]);
  await expect(surface.getByTestId("arc-through-point")).toHaveAttribute(
    "cx",
    "380",
  );
  await expect(surface.getByTestId("arc-through-point")).toHaveAttribute(
    "cy",
    "90",
  );
  await button("Cancel curve").click();

  const arcHandle = surface.getByTestId("arc-midpoint-handle");
  await dragHandle(arcHandle, [375, 90], 3, 0);
  await presentAt("endpoint", 380, 90);
  await page.mouse.up();
  await expect(arcHandle).toHaveAttribute("cx", "380");
  await expect(arcHandle).toHaveAttribute("cy", "90");
  await button("Undo").click();
  await selectArc();
  await expect(arcHandle).toHaveAttribute("cx", "300");
  await expect(arcHandle).toHaveAttribute("cy", "50");

  await button("Polylength").click();
  await clickAt([110, 280]);
  await move([134, 105]);
  await presentAt("endpoint", 130, 105);
  await page.keyboard.press("Escape");
  await expect(guide).toHaveCount(0);
  await expect(row).toHaveCount(initialRows + 3);
  await button("Length").click();
  const snapContent = page.getByRole("checkbox", {
    name: "Snap to Content",
    exact: true,
  });
  const pdfGuide = surface.getByTestId("content-snap-guide");
  await expect(snapContent).not.toBeChecked();
  await snapContent.check();
  await expect(page.getByLabel("PDF snap status")).toHaveText(
    "3 PDF snap points",
  );
  await move([150, 240], -5, 2);
  await expect(pdfGuide).toHaveAttribute("data-target-kind", "endpoint");
  await page.mouse.down();
  await move([230, 240], 4, -2);
  await expect(pdfGuide).toHaveAttribute("data-target-kind", "midpoint");
  await page.mouse.up();
  await expect(row).toHaveCount(initialRows + 4);
  await snapContent.uncheck();
  await expect(pdfGuide).toHaveCount(0);
  return original;
}
