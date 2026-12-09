/**
 * Whether the pointer-side measurement readout is shown. This is a workspace
 * preference: it is never part of a project, a document session or undo.
 */
export const readoutSettingKey = "openplan.cursor-readout.v1";

/** Only an explicit stored "off" hides the readout; anything else shows it. */
export function readReadoutSetting(storage: Pick<Storage, "getItem">): boolean {
  try {
    return storage.getItem(readoutSettingKey) !== "off";
  } catch {
    return true;
  }
}
/** Storage failures leave the in-memory choice usable for this session. */
export function writeReadoutSetting(
  storage: Pick<Storage, "setItem">,
  shown: boolean,
) {
  try {
    storage.setItem(readoutSettingKey, shown ? "on" : "off");
  } catch {
    // Private browsing or a full quota must not break drawing.
  }
}
