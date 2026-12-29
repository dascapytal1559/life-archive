// The seam's segmented control (docs/skins.md): one of a few, all showing, side by side (the chart's Count, the
// calendar's Day, Week, Month and Year), on UI SDK's SegmentedControl: a radio group with one Tab stop, on the chosen
// segment; the arrows (any of the four) move along the segments and choose as they go, wrapping at the ends; Space
// chooses the one focused; a press chooses. Built on the segmented control rather than the radio group: the segments are
// buttons in a row with no box to tick, which is what it draws. Its props are this project's own, so another library can
// stand behind it and no page changes.
//
// Parts: the group (`segmented`, or the name the page gives it) and each `segment`; the chosen one carries
// `data-checked` (and aria-checked="true"), the others `data-unchecked`; one that cannot be chosen now
// `data-disabled`; one at work on what choosing it asked for `data-at-work` (atWork.css). A group under a name of the
// page's takes none of this sheet's look (segmented.css), so the page draws it and its segments its own way. The library also puts a
// hidden radio input after each segment, for forms: it takes no room (absolutely placed inside the group, which this
// sheet makes their containing block whatever its name), but a page's `:last-child` or `+` among the segments meets it.

import { SegmentedControl, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import type { ReactNode } from "react";
import { feel, feelPress } from "./feel.ts";
import { touchOf, type Touch } from "./touch.ts";
import { atWorkOf } from "./atWork.ts";
import "./segmented.css";

export interface Segment {
  key: string;
  /** What it shows, which names it ("Calls", "Week") unless `name` does. */
  label: ReactNode;
  /** Its name, when what it shows has no words to name it by (a colour swatch: "Colour 15°"). */
  name?: string;
  /** Its tooltip ("The week (W)"). */
  title?: string;
  /** The key that chooses it from anywhere on the page, as `aria-keyshortcuts` says it ("W"). */
  shortcut?: string;
  /**
   * It cannot be chosen now (the photoreal city that failed to load): shown, said to be unavailable (aria-disabled,
   * `data-disabled`), skipped by the arrows and by Tab, and a press on it does nothing, as a disabled radio button is
   * (UI SDK's segmented control disables it natively). A page moves its choice off a segment before disabling it.
   */
  disabled?: boolean;
  /**
   * At work on what choosing it asked for, a slow wait (slow.ts): its words hidden in place, its width held, a ring
   * turning where they were (atWork.css), and aria-busy. The chosen one, as a rule: what it shows is still being read.
   */
  atWork?: boolean;
}

interface Props {
  /** Names the group ("Count"). */
  label: string;
  segments: readonly Segment[];
  /** The key of the segment chosen now. */
  chosen: string;
  /** A segment chosen, by a press, Space or an arrow: its key (never the one already chosen). */
  onChoose: (key: string) => void;
  /** The group's part name, in place of "segmented": the page then draws it and its segments its own way. */
  part?: string;
  /** `"rare"` for an option set and left (a chart's span), whose segments' touch areas are the small one (touch.ts's Touch); views he moves between say nothing. */
  touch?: Touch;
}

/** One of a few, all showing: a radio group with one Tab stop, the arrows moving and choosing at once. */
export function Segmented({ label, segments, chosen, onChoose, part = "segmented", touch }: Props): ReactNode {
  return (
    <SegmentedControl
      data-part={part}
      aria-label={label}
      value={chosen}
      onValueChange={(next) => {
        if (next === null || next === chosen) return;
        onChoose(next);
        feel("choose");
      }}
    >
      {segments.map((segment) => (
        <SegmentedControlItem
          key={segment.key}
          value={segment.key}
          data-part="segment"
          {...touchOf(touch)}
          aria-label={segment.name}
          title={segment.title}
          aria-keyshortcuts={segment.shortcut}
          disabled={segment.disabled}
          {...atWorkOf(segment.atWork)}
          onPointerDown={segment.disabled ? undefined : feelPress}
        >
          {segment.label}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  );
}
