import { useState } from "react";
import {
  builtinScalePresets,
  readScalePresets,
  writeScalePresets,
  presetFromScale,
  type ScalePreset,
} from "./scale-presets";
import type { Scale } from "./model";
export default function ScalePresets({
  current,
  userUnit,
  rotation,
  onSelect,
}: {
  current: () => Scale;
  userUnit: number;
  rotation: number;
  onSelect: (preset: ScalePreset) => void;
}) {
  const [library, setLibrary] = useState<{
    presets: ScalePreset[];
    error: string;
  }>(() => {
    try {
      return { presets: readScalePresets(localStorage), error: "" };
    } catch {
      return {
        presets: [],
        error:
          "Saved presets could not be read. They have not been changed. Reset the local preset library to save new presets.",
      };
    }
  });
  const [name, setName] = useState(""),
    [selected, setSelected] = useState(""),
    [error, setError] = useState("");
  const store = (presets: ScalePreset[]) => {
    writeScalePresets(localStorage, presets);
    setLibrary({ presets, error: "" });
  };
  const perform = (action: () => void) => {
    try {
      setError("");
      action();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <details className="scale-presets">
      <summary>Scale presets</summary>
      <label>
        Choose a preset
        <select
          aria-label="Scale preset"
          value={selected}
          onChange={(e) => {
            setSelected(e.target.value);
            const p = [...builtinScalePresets, ...library.presets].find(
              (p) => p.id === e.target.value,
            );
            if (p) onSelect(p);
          }}
        >
          <option value="">Choose a scale…</option>
          <optgroup label="Standard scales">
            {builtinScalePresets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </optgroup>
          <optgroup label="Saved locally">
            {library.presets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </optgroup>
        </select>
      </label>
      <label>
        Preset name
        <input
          aria-label="Preset name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="My drawing scale"
        />
      </label>
      <button
        type="button"
        disabled={!!library.error || !name.trim()}
        onClick={() =>
          perform(() => {
            const preset = presetFromScale(name, current(), userUnit, rotation);
            store([...library.presets, preset]);
            setSelected(preset.id);
            setName("");
          })
        }
      >
        Save current scale as preset
      </button>
      {library.presets.some((p) => p.id === selected) && (
        <button
          type="button"
          onClick={() =>
            perform(() => {
              store(library.presets.filter((p) => p.id !== selected));
              setSelected("");
            })
          }
        >
          Delete selected preset
        </button>
      )}
      <p>
        Saved presets stay on this device and can be reused in other projects.
        Saving a preset does not apply a scale to the drawing.
      </p>
      {library.error && (
        <>
          <p role="alert">{library.error}</p>
          <button type="button" onClick={() => perform(() => store([]))}>
            Reset local preset library
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
