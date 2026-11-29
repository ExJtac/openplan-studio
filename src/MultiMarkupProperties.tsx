import type { Markup } from "./model";
export default function MultiMarkupProperties({
  marks,
  onEdit,
}: {
  marks: Markup[];
  onEdit: (update: Partial<Markup>) => void;
}) {
  const common = <K extends keyof Markup>(key: K) =>
    marks.every((m) => m[key] === marks[0][key]) ? marks[0][key] : undefined;
  return (
    <div className="properties">
      <p>Changes apply to all {marks.length} selected markups.</p>
      <label>
        Selection color{" "}
        <input
          type="color"
          value={common("color") ?? "#000000"}
          onChange={(e) => onEdit({ color: e.target.value })}
        />
      </label>
      {common("color") === undefined && <small>Mixed colors</small>}
      <label>
        Selection line weight{" "}
        <select
          value={common("width") ?? "mixed"}
          onChange={(e) => onEdit({ width: Number(e.target.value) })}
        >
          <option value="mixed" disabled>
            Mixed
          </option>
          {[...new Set([1, 2, 3, 4, 6, ...marks.map((m) => m.width)])]
            .sort((a, b) => a - b)
            .map((n) => (
              <option key={n} value={n}>
                {n} pt
              </option>
            ))}
        </select>
      </label>
      <label>
        Selection status{" "}
        <select
          value={common("status") ?? "mixed"}
          onChange={(e) =>
            onEdit({ status: e.target.value as Markup["status"] })
          }
        >
          <option value="mixed" disabled>
            Mixed
          </option>
          {["Open", "Accepted", "Rejected", "Resolved"].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      <label>
        Selection subject{" "}
        <input
          value={common("subject") ?? ""}
          placeholder="Mixed or empty"
          onChange={(e) => onEdit({ subject: e.target.value })}
        />
      </label>
      <label>
        Selection layer{" "}
        <input
          value={common("layer") ?? ""}
          placeholder="Mixed"
          onChange={(e) => onEdit({ layer: e.target.value })}
        />
      </label>
      <p>
        Each measurement retains its own calibration. Select one markup to edit
        its measurement scale.
      </p>
    </div>
  );
}
