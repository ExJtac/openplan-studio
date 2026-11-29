import type { Markup, Project } from "./model";

// Paths own membership: outermost group first. There are no orphan group records.
export function groupIssues(markups: Markup[]) {
  const definitions = new Map<
    string,
    { name: string; parent?: string; page: number }
  >();
  const issues = new Set<string>();
  for (const m of markups) {
    const seen = new Set<string>();
    for (const [i, group] of (m.groupPath ?? []).entries()) {
      const definition = {
        name: group.name,
        parent: m.groupPath?.[i - 1]?.id,
        page: m.page,
      };
      if (seen.has(group.id))
        issues.add("Group paths cannot contain cycles or repeated IDs.");
      seen.add(group.id);
      const previous = definitions.get(group.id);
      if (
        previous &&
        (previous.name !== definition.name ||
          previous.parent !== definition.parent ||
          previous.page !== definition.page)
      )
        issues.add("Each group must have one name, parent and source page.");
      definitions.set(group.id, definition);
    }
  }
  return [...issues];
}
export function normalizeGroups(markups: Markup[]): Markup[] {
  // Remove groups with fewer than two direct children after deletion or partial export.
  const children = new Map<string, Set<string>>();
  for (const m of markups)
    (m.groupPath ?? []).forEach((g, i, path) => {
      const values = children.get(g.id) ?? new Set<string>();
      values.add(path[i + 1] ? `group:${path[i + 1].id}` : `markup:${m.id}`);
      children.set(g.id, values);
    });
  return markups.map((m) => {
    if (!m.groupPath) return m;
    const path = m.groupPath.filter((g) => (children.get(g.id)?.size ?? 0) > 1);
    if (path.length === m.groupPath.length) return m;
    const { groupPath: _path, ...rest } = m;
    return path.length ? { ...rest, groupPath: path } : rest;
  });
}
export function remapGroups(markups: Markup[]) {
  const ids = new Map<string, string>();
  return normalizeGroups(markups).map((m) =>
    m.groupPath
      ? {
          ...m,
          groupPath: m.groupPath.map((g) => {
            if (!ids.has(g.id)) ids.set(g.id, crypto.randomUUID());
            return { ...g, id: ids.get(g.id)! };
          }),
        }
      : m,
  );
}
export function markupUnits(markups: Markup[], members = false) {
  const units = new Map<string, Markup[]>();
  for (const m of markups) {
    const key =
      !members && m.groupPath ? `group:${m.groupPath[0].id}` : `markup:${m.id}`;
    const unit = units.get(key) ?? [];
    unit.push(m);
    units.set(key, unit);
  }
  return [...units.values()];
}
export function selectableUnits(
  project: Project,
  page: number,
  members = false,
) {
  return markupUnits(
    project.markups.filter((m) => m.page === page),
    members,
  ).filter((unit) =>
    unit.every((m) => !project.hiddenLayers.includes(m.layer)),
  );
}
export function selectMarkup(
  project: Project,
  markup: Markup,
  current: string[],
  toggle: boolean,
  members = false,
) {
  const unit = selectableUnits(project, markup.page, members).find((unit) =>
    unit.some((m) => m.id === markup.id),
  );
  if (!unit)
    throw new Error(
      "Show all group layers or enable Select group members before selecting this markup.",
    );
  const ids = unit.map((m) => m.id);
  return toggle
    ? ids.every((id) => current.includes(id))
      ? current.filter((id) => !ids.includes(id))
      : [...new Set([...current, ...ids])]
    : ids;
}
function completeSelection(project: Project, ids: string[]) {
  const selected = project.markups.filter((m) => ids.includes(m.id));
  if (!selected.length || new Set(selected.map((m) => m.page)).size !== 1)
    throw new Error("Select markups on one sheet.");
  const roots = new Set(
    selected.flatMap((m) => (m.groupPath ? [m.groupPath[0].id] : [])),
  );
  if (
    project.markups.some(
      (m) => m.groupPath && roots.has(m.groupPath[0].id) && !ids.includes(m.id),
    )
  )
    throw new Error(
      "Select every member of the existing groups before grouping or ungrouping.",
    );
  return selected;
}
export function groupMarkups(
  project: Project,
  ids: string[],
  name: string,
): Project {
  const marks = completeSelection(project, ids);
  if (markupUnits(marks).length < 2)
    throw new Error("Select at least two markups or groups to create a group.");
  if (!name.trim()) throw new Error("Enter a group name.");
  const group = { id: crypto.randomUUID(), name: name.trim() };
  return {
    ...project,
    markups: project.markups.map((m) =>
      ids.includes(m.id)
        ? { ...m, groupPath: [group, ...(m.groupPath ?? [])] }
        : m,
    ),
  };
}
export function ungroupMarkups(project: Project, ids: string[]): Project {
  completeSelection(project, ids);
  return {
    ...project,
    markups: project.markups.map((m) => {
      if (!ids.includes(m.id) || !m.groupPath) return m;
      const { groupPath, ...rest } = m;
      return groupPath.length > 1
        ? { ...rest, groupPath: groupPath.slice(1) }
        : rest;
    }),
  };
}
export function renameGroup(
  project: Project,
  ids: string[],
  name: string,
): Project {
  const marks = completeSelection(project, ids);
  if (markupUnits(marks).length !== 1 || !marks[0].groupPath)
    throw new Error("Select one complete group to rename it.");
  if (!name.trim()) throw new Error("Enter a group name.");
  return {
    ...project,
    markups: project.markups.map((m) =>
      ids.includes(m.id) && m.groupPath
        ? {
            ...m,
            groupPath: m.groupPath.map((g, i) =>
              i === 0 ? { ...g, name: name.trim() } : g,
            ),
          }
        : m,
    ),
  };
}
