export type SheetRange =
  { ok: true; sheets: number[] } | { ok: false; message: string };

/** Parses 1-based sheet numbers such as `1-3, 5` in working sheet order. */
export function parseSheetRange(text: string, count: number): SheetRange {
  const parts = text
    .split(/[,;]/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (!parts.length)
    return { ok: false, message: "Enter sheet numbers such as 1-3, 5." };
  const sheets = new Set<number>();
  for (const part of parts) {
    const match = /^(\d{1,9})(?:\s*[-–]\s*(\d{1,9}))?$/.exec(part);
    if (!match)
      return {
        ok: false,
        message: `“${part}” is not a sheet number or range. Use numbers such as 1-3, 5.`,
      };
    const first = Number(match[1]),
      last = Number(match[2] ?? match[1]);
    if (first < 1 || last < first)
      return {
        ok: false,
        message: `“${part}” must start at 1 or later and end at or after its start.`,
      };
    if (last > count)
      return {
        ok: false,
        message: `“${part}” is outside the ${count} included ${count === 1 ? "sheet" : "sheets"}.`,
      };
    for (let sheet = first; sheet <= last; sheet++) sheets.add(sheet);
  }
  return { ok: true, sheets: [...sheets].sort((a, b) => a - b) };
}

/** Writes sorted 1-based sheet numbers as the shortest equivalent range text. */
export function formatSheetRange(sheets: number[]) {
  const sorted = [...new Set(sheets)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    let end = i;
    while (sorted[end + 1] === sorted[end] + 1) end++;
    parts.push(end > i ? `${sorted[i]}-${sorted[end]}` : `${sorted[i]}`);
    i = end;
  }
  return parts.join(", ");
}
