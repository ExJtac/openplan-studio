import type { BoxedTextStyle, Markup } from "../model";

export type BoxedTextKind = "callout" | "text-box";

export function isBoxedTextKind(kind: string): kind is BoxedTextKind {
  return kind === "callout" || kind === "text-box";
}

export const boxedTextLabel = {
  callout: "Callout",
  "text-box": "Text box",
} as const;
export const boxedTextEditLabel = {
  callout: "Edit callout text",
  "text-box": "Edit text box",
} as const;

export function boxedTextMarkup(markup: Markup | undefined) {
  if (!markup || !isBoxedTextKind(markup.kind)) return undefined;
  const style = markup.kind === "callout" ? markup.callout : markup.textBox;
  return style ? { markup, kind: markup.kind, style } : undefined;
}

export type BoxedTextMarkup = NonNullable<ReturnType<typeof boxedTextMarkup>>;

export function boxedTextStyleUpdate(
  kind: BoxedTextKind,
  style: BoxedTextStyle,
) {
  return kind === "callout" ? { callout: style } : { textBox: style };
}
