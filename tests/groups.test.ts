import { test, expect } from "vitest";
import { PDFDocument, PDFDict, PDFName, PDFHexString } from "pdf-lib";
import {
  emptyProject,
  projectSchema,
  measurement,
  type Markup,
} from "../src/model";
import {
  groupMarkups,
  ungroupMarkups,
  renameGroup,
  normalizeGroups,
  markupUnits,
  selectableUnits,
  selectMarkup,
} from "../src/markup-groups";
import {
  copyMarkups,
  pasteMarkups,
  duplicateMarkups,
  alignMarkups,
  type Frame,
} from "../src/markup-editing";
import {
  setAnnotationMetadata,
  inspectAnnotations,
} from "../src/annotation-data";
import { saveProject, loadProject } from "../src/project";
import { combinePDFs } from "../src/pdf-combine";
const frame: Frame = {
  transform: [0, 2, 2, 0, 0, 0],
  width: 800,
  height: 1200,
};
function fixture() {
  const project = emptyProject("groups.pdf");
  project.scales[0] = {
    metersPerPoint: 0.03,
    metersPerPointY: 0.08,
    unit: "m",
    label: "Axes",
  };
  project.markups = [0, 1, 2, 3].map((i): Markup => ({
    id: `m${i}`,
    page: 0,
    kind: "length",
    points: [
      { x: 30 + i * 90, y: 40 + i * 30 },
      { x: 80 + i * 90, y: 70 + i * 30 },
    ],
    color: "#123456",
    width: 2,
    text: "",
    author: "Reviewer",
    status: "Open",
    layer: i === 1 ? "Second" : "Review",
    created: "",
    depthMeters: 1,
  }));
  return project;
}
function nested() {
  return groupMarkups(
    groupMarkups(fixture(), ["m0", "m1"], "Inner"),
    ["m0", "m1", "m2"],
    "Assembly",
  );
}
test("nested group ownership, selection, rename and ungroup preserve markup geometry and reject incomplete or inconsistent membership", () => {
  const project = nested();
  expect(project.markups.map((m) => m.groupPath?.map((g) => g.name))).toEqual([
    ["Assembly", "Inner"],
    ["Assembly", "Inner"],
    ["Assembly"],
    undefined,
  ]);
  expect(selectMarkup(project, project.markups[0], [], false)).toEqual([
    "m0",
    "m1",
    "m2",
  ]);
  expect(
    selectMarkup(project, project.markups[1], ["m0", "m1", "m2", "m3"], true),
  ).toEqual(["m3"]);
  expect(selectMarkup(project, project.markups[0], [], false, true)).toEqual([
    "m0",
  ]);
  expect(() => groupMarkups(project, ["m0", "m3"], "Partial")).toThrow(
    /every member/,
  );
  expect(() => ungroupMarkups(project, ["m1"])).toThrow(/every member/);
  expect(() => renameGroup(project, ["m1"], "Partial")).toThrow(/every member/);
  expect(() =>
    groupMarkups(project, ["m0", "m1", "m2"], "Only one unit"),
  ).toThrow(/at least two/);
  const renamed = renameGroup(project, ["m0", "m1", "m2"], "Renamed");
  expect(renamed.markups[0].groupPath?.map((g) => g.name)).toEqual([
    "Renamed",
    "Inner",
  ]);
  const ungrouped = ungroupMarkups(renamed, ["m0", "m1", "m2"]);
  expect(ungrouped.markups[0].groupPath?.map((g) => g.name)).toEqual(["Inner"]);
  expect(ungrouped.markups[2].groupPath).toBeUndefined();
  expect(ungrouped.markups.map((m) => m.points)).toEqual(
    fixture().markups.map((m) => m.points),
  );
  const hidden = { ...project, hiddenLayers: ["Second"] };
  expect(
    selectableUnits(hidden, 0)
      .flat()
      .map((m) => m.id),
  ).toEqual(["m3"]);
  expect(
    selectableUnits(hidden, 0, true)
      .flat()
      .map((m) => m.id),
  ).toEqual(["m0", "m2", "m3"]);
  expect(() => selectMarkup(hidden, project.markups[0], [], false)).toThrow(
    /layers/,
  );
  for (const invalid of [
    {
      ...project.markups[0],
      groupPath: [
        ...project.markups[0].groupPath!,
        project.markups[0].groupPath![0],
      ],
    },
    {
      ...project.markups[0],
      groupPath: [{ ...project.markups[0].groupPath![0], name: "Conflict" }],
    },
    { ...project.markups[0], page: 1 },
    { ...project.markups[0], groupPath: [project.markups[0].groupPath![1]] },
  ])
    expect(
      projectSchema.safeParse({
        ...project,
        markups: [invalid, ...project.markups.slice(1)],
      }).success,
    ).toBe(false);
  expect(projectSchema.safeParse({ ...project, version: 7 }).success).toBe(
    false,
  );
  expect(projectSchema.parse({ ...fixture(), version: 7 }).version).toBe(24);
  expect(
    projectSchema.parse({ ...project, markups: [project.markups[0]] })
      .markups[0].groupPath,
  ).toBeUndefined();
  const pruned = normalizeGroups(project.markups.filter((m) => m.id !== "m1"));
  expect(pruned[0].groupPath?.map((g) => g.name)).toEqual(["Assembly"]);
  expect(normalizeGroups([project.markups[0]])[0].groupPath).toBeUndefined();
});
test("copies receive independent nested group identities and alignment moves whole groups rigidly in displayed coordinates", () => {
  const project = nested(),
    marks = project.markups.slice(0, 3);
  const duplicate = duplicateMarkups(project, marks, frame);
  const pasted = pasteMarkups(
    copyMarkups(project, marks, frame),
    frame,
    2,
  ).markups;
  const groupIds = (marks: Markup[]) =>
    new Set(marks.flatMap((m) => m.groupPath?.map((g) => g.id) ?? []));
  expect(groupIds(duplicate).size).toBe(2);
  expect(groupIds(pasted).size).toBe(2);
  expect(
    new Set([...groupIds(marks), ...groupIds(duplicate), ...groupIds(pasted)])
      .size,
  ).toBe(6);
  expect(markupUnits([...project.markups, ...duplicate]).length).toBe(3);
  expect(pasted.map((m) => m.groupPath?.map((g) => g.name))).toEqual(
    marks.map((m) => m.groupPath?.map((g) => g.name)),
  );
  for (const copies of [duplicate, pasted])
    copies.forEach((m, i) =>
      expect(measurement(m)?.value).toBeCloseTo(
        measurement(marks[i], project.scales[0])!.value,
        10,
      ),
    );
  expect(
    pasteMarkups(copyMarkups(project, [marks[0]], frame), frame, 0).markups[0]
      .groupPath,
  ).toBeUndefined();
  const aligned = alignMarkups(project, project.markups, frame, "right");
  const deltas = aligned.markups.map((m, i) => ({
    x: m.points[0].x - project.markups[i].points[0].x,
    y: m.points[0].y - project.markups[i].points[0].y,
  }));
  expect(deltas[0]).toEqual(deltas[1]);
  expect(deltas[1]).toEqual(deltas[2]);
  expect(deltas[0].y).not.toBe(0);
  const memberAligned = alignMarkups(
    project,
    project.markups,
    frame,
    "right",
    true,
  );
  expect(
    memberAligned.markups[0].points[0].y - project.markups[0].points[0].y,
  ).not.toBe(deltas[0].y);
  const bad = JSON.parse(copyMarkups(project, marks, frame));
  bad.markups[0].groupPath[0].name = "Conflict";
  expect(() => pasteMarkups(JSON.stringify(bad), frame, 0)).toThrow(/invalid/);
  bad.version = 1;
  expect(() => pasteMarkups(JSON.stringify(bad), frame, 0)).toThrow(/invalid/);
});
async function annotated() {
  const project = nested(),
    pdf = await PDFDocument.create(),
    page = pdf.addPage([600, 400]);
  for (const m of project.markups) {
    const dict = pdf.context.obj({
      Type: "Annot",
      Subtype: "Line",
      Rect: [20, 30, 400, 300],
      L: m.points.flatMap((p) => [p.x, p.y]),
    });
    await setAnnotationMetadata(dict, pdf.context, m, project.scales[0]);
    page.node.addAnnot(pdf.context.register(dict));
  }
  return { pdf, project };
}
test("project and bound PDF group roundtrips preserve nested identities; repeated PDF insertion creates separate groups and retains source bytes", async () => {
  const { pdf, project } = await annotated(),
    bytes = await pdf.save(),
    original = bytes.slice();
  const loaded = await loadProject(
    (await saveProject(project, bytes)).buffer as ArrayBuffer,
  );
  expect(loaded.project).toEqual(project);
  expect(loaded.pdf).toEqual(original);
  const imported = await inspectAnnotations(bytes, "groups.pdf");
  expect(imported.project.markups.map((m) => m.groupPath)).toEqual(
    project.markups.map((m) => m.groupPath),
  );
  const combined = await combinePDFs(
    { project: imported.project, pdf: bytes, originals: {} },
    [
      { name: "again.pdf", bytes },
      { name: "again.pdf", bytes },
    ],
    0,
  );
  expect(combined.snapshot.project.markups).toHaveLength(12);
  expect(
    new Set(
      combined.snapshot.project.markups.flatMap(
        (m) => m.groupPath?.map((g) => g.id) ?? [],
      ),
    ).size,
  ).toBe(6);
  expect(projectSchema.safeParse(combined.snapshot.project).success).toBe(true);
  expect(bytes).toEqual(original);
});
test("stale, legacy and conflicting annotation group metadata cannot create inconsistent editable groups", async () => {
  const { pdf } = await annotated();
  const annotation = (i: number) =>
    pdf.context.lookup(pdf.getPage(0).node.Annots()!.get(i), PDFDict);
  const alter = (i: number, fn: (data: any) => void) => {
    const dict = annotation(i),
      data = JSON.parse(
        dict.lookup(PDFName.of("OpenPlan"), PDFHexString).decodeText(),
      );
    fn(data);
    dict.set(
      PDFName.of("OpenPlan"),
      PDFHexString.fromText(JSON.stringify(data)),
    );
  };
  alter(0, (data) => {
    data.markup.groupPath[0].name = "Conflict";
  });
  const conflicted = await inspectAnnotations(await pdf.save(), "conflict.pdf");
  expect(conflicted.project.markups.every((m) => !m.groupPath)).toBe(true);
  expect(conflicted.coverage.reasons.join(" ")).toMatch(
    /Inconsistent or ambiguous group/,
  );
  alter(0, (data) => {
    data.version = 2;
  });
  annotation(1).set(
    PDFName.of("Contents"),
    PDFHexString.fromText("External edit"),
  );
  const partial = await inspectAnnotations(await pdf.save(), "partial.pdf");
  expect(partial.coverage.preserved).toBe(2);
  expect(partial.project.markups.every((m) => !m.groupPath)).toBe(true);
});

test("duplicated PDF pages remap group identities, while ambiguous copies on one page remain individual editable marks", async () => {
  const { pdf } = await annotated();
  const bytes = await pdf.save(),
    target = await PDFDocument.create();
  const [first] = await target.copyPages(pdf, [0]);
  target.addPage(first);
  const [second] = await target.copyPages(pdf, [0]);
  target.addPage(second);
  const imported = await inspectAnnotations(
    await target.save(),
    "two-pages.pdf",
  );
  expect(imported.project.markups).toHaveLength(8);
  expect(imported.project.markups[0].groupPath?.[0].id).not.toBe(
    imported.project.markups[4].groupPath?.[0].id,
  );
  expect(projectSchema.safeParse(imported.project).success).toBe(true);
  const duplicate = await PDFDocument.load(bytes),
    page = duplicate.getPage(0);
  const annotation = duplicate.context.lookup(
    page.node.Annots()!.get(0),
    PDFDict,
  );
  page.node.addAnnot(
    duplicate.context.register(annotation.clone(duplicate.context)),
  );
  const ambiguous = await inspectAnnotations(
    await duplicate.save(),
    "ambiguous.pdf",
  );
  expect(ambiguous.project.markups).toHaveLength(5);
  expect(ambiguous.project.markups.every((m) => !m.groupPath)).toBe(true);
  expect(ambiguous.coverage.reasons.join(" ")).toMatch(/ambiguous group/);
});
