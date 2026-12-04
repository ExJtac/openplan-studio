import { z } from "zod";
import { scaleRatios, measurementDisplaySchema, type Scale } from "./model";
const presetSchema = measurementDisplaySchema.extend({
  id: z.string().min(1),
  name: z.string().trim().min(1),
  horizontal: z.number().finite().positive(),
  vertical: z.number().finite().positive(),
  unit: z.enum(["ft", "in", "m", "mm"]),
});
export type ScalePreset = z.infer<typeof presetSchema>;
const librarySchema = z
  .object({ version: z.literal(1), presets: z.array(presetSchema) })
  .refine(
    (v) => new Set(v.presets.map((p) => p.id)).size === v.presets.length,
    "Preset IDs must be unique.",
  );
const key = "openplan.scale-presets.v1";
export const builtinScalePresets: ScalePreset[] = [
  ...[
    ["1/32", 384],
    ["1/16", 192],
    ["1/8", 96],
    ["3/16", 64],
    ["1/4", 48],
    ["3/8", 32],
    ["1/2", 24],
    ["3/4", 16],
    ["1", 12],
  ].map(([fraction, ratio]) => ({
    id: `arch-${ratio}`,
    name: `${fraction} in = 1 ft`,
    horizontal: Number(ratio),
    vertical: Number(ratio),
    unit: "ft" as const,
  })),
  ...[1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000].map((ratio) => ({
    id: `metric-${ratio}`,
    name: `1:${ratio} (metric)`,
    horizontal: ratio,
    vertical: ratio,
    unit: "m" as const,
  })),
  ...[10, 20, 30, 40, 50, 60, 100].map((feet) => ({
    id: `civil-${feet}`,
    name: `1 in = ${feet} ft`,
    horizontal: feet * 12,
    vertical: feet * 12,
    unit: "ft" as const,
  })),
];
export function readScalePresets(
  storage: Pick<Storage, "getItem">,
): ScalePreset[] {
  const raw = storage.getItem(key);
  return raw === null ? [] : librarySchema.parse(JSON.parse(raw)).presets;
}
export function writeScalePresets(
  storage: Pick<Storage, "setItem">,
  presets: ScalePreset[],
) {
  const value = librarySchema.parse({ version: 1, presets });
  storage.setItem(key, JSON.stringify(value));
}
export function presetFromScale(
  name: string,
  scale: Scale,
  userUnit: number,
  rotation: number,
): ScalePreset {
  return presetSchema.parse({
    id: crypto.randomUUID(),
    name,
    ...scaleRatios(scale, userUnit, rotation),
    unit: scale.unit,
    lengthFormat: scale.lengthFormat,
    decimalPlaces: scale.decimalPlaces,
    fractionDenominator: scale.fractionDenominator,
  });
}
