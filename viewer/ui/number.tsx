// The seam's number field (docs/skins.md): a number, typed or stepped with the arrow keys, its unit after it, on UI SDK's
// Number Input. Its props are this project's own, so another library can stand behind it and no page changes.
//
// What is typed is taken as typed: the library would round it to the step as the field is left or Enter pressed, and
// it counts its steps from `min`, so hours stepping by a quarter from a least of 0.01 would make a typed 2 into 2.01.
// The page checks the bounds (its server says why a number is not taken); the arrow keys step on whole steps from
// nought, within them.
//
// In an inline form (a call's length, an event's hours): Enter submits the form around it, with the number as typed
// (the library commits on Enter and leaves the key to the form), and Escape, for a page that asks, puts the number
// back as it started and tells the page, the key going no further.
//
// Parts: the group (`number`) holding the field (`number-input`) and its unit (`number-unit`). A field under a part
// name of the page's (`part="call-minutes"`) names its parts by it (`call-minutes`, `call-minutes-input`,
// `call-minutes-unit`) and takes none of number.css's look, so the page draws it its own way.

import { NumberInput, NumberInputControl, NumberInputGroup } from "@ui-sdk/react/number-input";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import "./number.css";

interface Props {
  /** What the number is ("Hours"): names the field. */
  label: string;
  /** The number it starts with; null for an empty field. The field holds what is typed after. */
  value: number | null;
  /** How far an arrow key steps (Page Up and Page Down ten of them). */
  step: number;
  /** The least and the most the arrow keys step to. */
  min?: number;
  max?: number;
  /** Words after the number ("h", "km"). */
  unit?: string;
  /** The number as it is typed; null while the box is empty. */
  onInput: (value: number | null) => void;
  /**
   * Escape: the field puts back the number it started with (`value` as it was first drawn, told by `onInput` as any
   * change is), then this (the inline form closes). The key goes no further. Without it, Escape is left alone.
   */
  onEscape?: () => void;
  /** Takes the focus as it is drawn. */
  focus?: boolean;
  /** The parts' name, in place of "number": the page then draws them its own way (see the file's top). */
  part?: string;
}

/** As many places as anyone types, and no grouping, so the number reads as it was written. */
const FORMAT: Intl.NumberFormatOptions = { useGrouping: false, maximumFractionDigits: 20 };

/** A number field, with its unit after it. */
export function NumberField({ label, value, step, min, max, unit, onInput, onEscape, focus = false, part = "number" }: Props): ReactNode {
  const input = useRef<HTMLInputElement>(null);
  /**
   * How many times Escape has put the number back. The field is drawn afresh each time, from `value`: the library's own
   * way to set a number snaps it to a step, which would put 1.333 hours back as 1.25.
   */
  const [putBack, setPutBack] = useState(0);
  /** The number it started with: `value` as it was drawn first, whatever the page passes since. */
  const [started] = useState(value);
  const unitId = useId();
  useEffect(() => {
    if (focus) input.current?.focus();
  }, []);
  // The field drawn afresh keeps the focus the old one had.
  useEffect(() => {
    if (putBack > 0) input.current?.focus();
  }, [putBack]);
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Escape" || !onEscape) return;
    event.preventDefault();
    event.stopPropagation();
    setPutBack((times) => times + 1);
    onInput(started);
    onEscape();
  };
  return (
    <NumberInput
      key={putBack}
      defaultValue={started}
      step={step}
      format={FORMAT}
      onValueChange={(next, details) => {
        // Kept as typed: not rounded to a step as it is committed (see the top).
        if (details.reason === "input-commit") return details.cancel();
        const stepped = details.reason !== "input-change";
        if (stepped && next !== null && ((min !== undefined && next < min) || (max !== undefined && next > max))) return details.cancel();
        onInput(next);
      }}
    >
      <NumberInputGroup data-part={part}>
        {/* The unit is said after the name ("Hours", "h"). */}
        <NumberInputControl ref={input} data-part={`${part}-input`} aria-label={label} aria-describedby={unit ? unitId : undefined} onKeyDown={onKeyDown} />
        {unit && (
          <span id={unitId} data-part={`${part}-unit`}>
            {unit}
          </span>
        )}
      </NumberInputGroup>
    </NumberInput>
  );
}
