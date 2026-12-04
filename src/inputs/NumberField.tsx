import { useRef, useState, type InputHTMLAttributes } from "react";

type Props = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  | "type"
  | "value"
  | "defaultValue"
  | "onChange"
  | "onFocus"
  | "onBlur"
  | "onKeyDown"
  | "min"
  | "max"
> & {
  value: number;
  onValue: (value: number) => void;
  min?: number;
  max?: number;
  commitOnBlur?: boolean;
};
/** Keep the user's text/selection stable while rendering or calibration updates
 * change the displayed value. Empty and intermediate input is not a new value. */
export default function NumberField({
  value,
  onValue,
  min = -Infinity,
  max = Infinity,
  commitOnBlur = false,
  ...props
}: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  const changed = useRef(false);
  return (
    <input
      {...props}
      type="number"
      value={draft ?? value}
      min={Number.isFinite(min) ? min : undefined}
      max={Number.isFinite(max) ? max : undefined}
      onFocus={(event) => {
        changed.current = false;
        setDraft(event.currentTarget.value);
      }}
      onChange={(event) => {
        const text = event.currentTarget.value,
          next = event.currentTarget.valueAsNumber;
        changed.current = true;
        setDraft(text);
        if (
          !commitOnBlur &&
          text.trim() &&
          Number.isFinite(next) &&
          next >= min &&
          next <= max
        )
          onValue(next);
      }}
      onBlur={(event) => {
        const text = event.currentTarget.value,
          next = event.currentTarget.valueAsNumber;
        if (changed.current && text.trim() && Number.isFinite(next))
          onValue(Math.max(min, Math.min(max, next)));
        changed.current = false;
        setDraft(null);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }}
    />
  );
}
