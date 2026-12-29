// The seam's choice (docs/skins.md): one of a few, picked from a list that opens as the control is drawn, on UI SDK's
// Select. Picking one saves it; closing the list without a pick (Escape, a press outside, the focus leaving) cancels,
// as Escape on its button does once the list is closed.
// Its props are this project's own, so another library can stand behind it and no page changes. Its button stays while
// the page saves, saying what was picked; pressed again it opens the list again.

import { Select, SelectContent, SelectItem, SelectList, SelectTrigger } from "@ui-sdk/react/select";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { caret } from "./caret.tsx";
import "./choice.css";
import { touchOf, type Touch } from "./touch.ts";

export interface ChoiceOption {
  readonly value: string;
  readonly label: string;
}

interface Props {
  /** What is chosen: names the button and the list ("Answered"). */
  label: string;
  /** The value chosen now, one of the options'. */
  value: string;
  options: readonly ChoiceOption[];
  /** An option picked, by the keyboard or a press: that option's value (the one already chosen too). */
  onChoose: (value: string) => void;
  /** The list closed without a pick (Escape, a press outside, the focus leaving), or Escape on the button with the list closed. */
  onCancel: () => void;
  /** `"rare"` for a rare action, whose touch area is the small one (touch.ts's Touch); a common action says nothing. */
  touch?: Touch;
}

/** A choice: one of a few, picked from a list that opens as the control is drawn; picking saves, closing without picking cancels. */
export function Choice({ label, value, options, onChoose, onCancel, touch }: Props): ReactNode {
  // Opened once it is on the page, not drawn open: a list drawn already open takes no focus, and its arrows do nothing.
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(true), []);
  // The options are drawn while the list is on the page, opening, open or leaving, never while it is closed (UI SDK
  // keeps a closed list's content mounted, hidden, once its button has had the focus).
  const [drawn, setDrawn] = useState(false);
  if (open && !drawn) setDrawn(true);
  const [chosen, setChosen] = useState(value);
  /** A pick this time the list was open: the close that follows it is no cancel. */
  const picked = useRef(false);
  const pick = (next: string) => {
    picked.current = true;
    setChosen(next);
    onChoose(next);
  };

  return (
    <Select
      value={chosen}
      onValueChange={(next) => typeof next === "string" && pick(next)}
      open={open}
      onOpenChange={(next, details) => {
        setOpen(next);
        if (next) picked.current = false;
        // A press on the option already chosen changes nothing, so it is told here, as a pick of that one.
        else if (details.reason === "item-press") picked.current || pick(chosen);
        else picked.current || onCancel();
      }}
      onOpenChangeComplete={(next) => next || setDrawn(false)}
      modal={false}
    >
      <SelectTrigger
        data-part="choice-trigger"
        {...touchOf(touch)}
        aria-label={label}
        onKeyDown={(event) => {
          // Closed (its pick failed to save, say), its button cancels on Escape, as a native control does, and the key goes no further.
          if (open || event.key !== "Escape") return;
          event.stopPropagation();
          event.preventDefault();
          onCancel();
        }}
      >
        <span data-part="choice-value">{options.find((option) => option.value === chosen)?.label ?? chosen}</span>
        {caret("choice-caret")}
      </SelectTrigger>
      <SelectContent data-part="choice-list" side="bottom" align="start" sideOffset={4} collisionPadding={16}>
        <SelectList data-part="choice-options">
          {drawn &&
            options.map((option) => (
              <SelectItem key={option.value} value={option.value} label={option.label} data-part="choice-option">
                {option.label}
              </SelectItem>
            ))}
        </SelectList>
      </SelectContent>
    </Select>
  );
}
