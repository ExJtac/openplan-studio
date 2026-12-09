import { describe, expect, it } from "vitest";
import {
  readReadoutSetting,
  readoutSettingKey,
  writeReadoutSetting,
} from "./readout-setting";

const memory = (initial: Record<string, string> = {}) => {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
};

describe("pointer readout setting", () => {
  it("shows the readout unless it was explicitly turned off", () => {
    expect(readReadoutSetting(memory())).toBe(true);
    expect(readReadoutSetting(memory({ [readoutSettingKey]: "on" }))).toBe(
      true,
    );
    expect(readReadoutSetting(memory({ [readoutSettingKey]: "{bad" }))).toBe(
      true,
    );
    expect(readReadoutSetting(memory({ [readoutSettingKey]: "off" }))).toBe(
      false,
    );
  });
  it("round-trips the choice and survives failing storage", () => {
    const storage = memory();
    writeReadoutSetting(storage, false);
    expect(readReadoutSetting(storage)).toBe(false);
    writeReadoutSetting(storage, true);
    expect(readReadoutSetting(storage)).toBe(true);
    const broken = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("full");
      },
    };
    expect(() => writeReadoutSetting(broken, false)).not.toThrow();
    expect(readReadoutSetting(broken)).toBe(true);
  });
});
