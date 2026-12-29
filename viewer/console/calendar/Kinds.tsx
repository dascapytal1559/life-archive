// The calendar's kind chips (CalendarView.tsx draws the row of them, the seam's toolbar): each a toggle button of the
// toolbar's, named by the words it shows, its kind and its count ("Messages 12": WCAG 2.5.3, label in name, which axe's
// label-content-name-mismatch holds; a press never changes it, only whether it is pressed), pressed while its kind is
// shown, its tooltip (which a screen reader says as its description) what a press does and its count with the line
// under it; its count after its name; and a kind with a menu of ticks (its declaration's `options`: the Calls chip's
// which calls) split into its toggle and that menu. On a phone's week the panel a kind brings beside the day is a chip
// among them too (PanelChip: friend map's People), drawn as theirs are, opening the panel under the row.
// While the calendar reads another view (`disabled`), each chip keeps the count it had, so it keeps its width, and its
// toggle does nothing until the new count comes (drawn faint with the view once the wait is slow: calendar.css's
// `cal--slow`); its tooltip leaves the count out, being no longer true. A first read has no
// count to keep, and shows none (no "…"): the chip grows once, as its number comes.

import { useRef, type ReactNode, type RefObject } from "react";
import { Menu } from "../../ui/menu.tsx";
import { Popover } from "../../ui/popover.tsx";
import { ToolbarButton } from "../../ui/toolbar.tsx";
import { Icon, type IconDrawing, type IconName } from "../icons.tsx";
import type { Count } from "./calendar.ts";
import type { CalendarKind, KindOptions } from "./kind.ts"

/** "Calls: 1, 47 min in all": a toggle's count with the line under it, as its title says it. */
function countLine(count: Count): string {
  const note = count.note.trim();
  return `${count.label}: ${count.value}${note ? `, ${note[0].toLowerCase()}${note.slice(1)}` : ""}`;
}

/** A toggle's title, and its description to a screen reader: what a press does, and its count with the line under it (none while another view is read). */
export const kindTitle = (kind: CalendarKind, on: boolean, count: Count | null) => `${on ? "Hide" : "Show"} ${kind.label.toLowerCase()}${count ? ` · ${countLine(count)}` : ""}`;

/** A chip's name: the words its face shows, its name and its count ("Calls 3"; a phone shows the count alone, which it holds). */
export const chipName = (name: string, count: Count | null) => (count === null ? name : `${name} ${count.value}`);

/**
 * A toggle's count, after its name. Its words begin with a space, so its name and its count stay two words as text
 * (axe's label-in-name check reads them so): an inline block, it starts a line of its own, where a space is never drawn.
 */
export function KindCount({ count }: { count: Count | null }) {
  if (count === null) return null;
  return (
    <span className="cal-kind__count">
      {" "}
      {count.value}
    </span>
  );
}

/**
 * What a chip shows: its kind's icon, then its name (hidden on a phone; its label still names it) and its count as one
 * line of text, so the two share a baseline and the chip centres the line. In a box of no box of its own
 * (calendar.css), which carries its kind's colour.
 */
function Face({ kind, icon, name, count }: { kind: string; icon: IconName | IconDrawing; name: string; count: Count | null }) {
  return (
    <span className={`cal-kind__face cal-card--${kind}`}>
      <Icon name={icon} />
      <span className="cal-kind__words">
        <span className="cal-kind__name">{name}</span>
        <KindCount count={count} />
      </span>
    </span>
  );
}

/** A kind's own chip's face. */
const KindFace = ({ kind, count }: { kind: CalendarKind; count: Count | null }) => <Face kind={kind.kind} icon={kind.icon} name={kind.label} count={count} />;

/** A kind's chip: a toggle button among the toolbar's stops, pressed while its kind is shown; a stop still, doing nothing, while `disabled`. */
export function KindChip({ kind, on, count, disabled = false, onToggle }: { kind: CalendarKind; on: boolean; count: Count | null; disabled?: boolean; onToggle: () => void }) {
  return (
    <ToolbarButton part="cal-kind" touch="rare" label={chipName(kind.label, count)} pressed={on} disabled={disabled} title={kindTitle(kind, on, disabled ? null : count)} onPress={onToggle}>
      <KindFace kind={kind} count={count} />
    </ToolbarButton>
  );
}

/**
 * A kind's toggle with a menu of ticks (`options`), split: its name toggles the kind as every chip's does, and its
 * caret alone opens a menu of tick items, each off at first and each apart from the others (the Calls chip's Unknown
 * calls and Missed calls); the chip itself never shows which are on, only the menu does (the captain: "when we change
 * inner filters it It's invisible to the outer filter chip"). The toggle and the caret are each a stop of the toolbar;
 * the menu stays open while its items are ticked, and Escape closes it alone, the focus back on the caret. While another
 * view is read (`disabled`) the toggle does nothing, as every chip's; the caret still opens its menu, a tick asking for
 * another read as an arrow does, and is at work (`atWork`) while the read its tick asked for is slow.
 */
export function OptionsKind({ kind, options, on, ticked, count, disabled = false, atWork = false, onToggle, onTick }: {
  kind: CalendarKind;
  options: KindOptions;
  on: boolean;
  /** The ticks on. */
  ticked: ReadonlySet<string>;
  count: Count | null;
  disabled?: boolean;
  atWork?: boolean;
  onToggle: () => void;
  onTick: (key: string, ticked: boolean) => void;
}) {
  // The menu opens under the whole chip, not the caret alone, where it always has: inside the chip's 1 px border, its
  // left edge 1 px in from the chip's and its top 3 px under the chip (4 px under the inside of its border).
  const chip = useRef<HTMLSpanElement>(null);
  return (
    <span ref={chip} className={`cal-kind--split${on ? " is-on" : ""}`}>
      <ToolbarButton part="cal-kind-main" touch="rare" label={chipName(kind.label, count)} pressed={on} disabled={disabled} title={kindTitle(kind, on, disabled ? null : count)} onPress={onToggle}>
        <KindFace kind={kind} count={count} />
      </ToolbarButton>
      <Menu
        label={options.label}
        part="cal-kind-caret"
        touch="rare"
        anchor={chip}
        gap={3}
        shift={1}
        button={<Icon name="chevron" />}
        check={<Icon name="check" />}
        atWork={atWork}
        groups={[{ ticks: options.ticks, ticked: options.ticks.filter(({ key }) => ticked.has(key)).map(({ key }) => key), onTick }]}
      />
    </span>
  );
}

/**
 * The panel a kind brings beside the day, as a chip among the kinds' on a phone's week (the captain: "condense them to
 * like a people icon and show them up the top in the icon summaries, similar to like messages and other icons"): its
 * icon and its count on the day picked, in its kind's colour, drawn as a chip that is on (it hides nothing, so it is
 * never off). A stop of the toolbar like the others; a press opens the panel under the chips (the seam's popover,
 * against `anchor`, as wide as it is but for the gutters: `cal-panel-pop`, phoneWeek.css), in the panel's own box
 * (`cal-dayv__side--<kind>`, whose look the kind's sheet gives). The page holds whether it is open, so a summary's
 * "open the day" can open it. While another view is read (`disabled`) it keeps its count, as every chip does, and does
 * not open.
 */
export function PanelChip({ kind, label, name, icon, count, disabled = false, anchor, open, onOpenChange, children }: {
  /** The kind that brings the panel. */
  kind: string;
  /** The panel's name ("Everyone on the day"). */
  label: string;
  /** The chip's ("People"). */
  name: string;
  icon: IconName | IconDrawing;
  count: Count | null;
  disabled?: boolean;
  anchor: RefObject<HTMLElement | null>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  return (
    <Popover
      label={label}
      part="cal-kind"
      className="cal-kind--panel"
      panelClassName={`cal-panel-pop cal-dayv__side--${kind}`}
      buttonLabel={chipName(name, count)}
      title={count && !disabled ? `${label} · ${countLine(count)}` : label}
      button={<Face kind={kind} icon={icon} name={name} count={count} />}
      touch="rare"
      disabled={disabled}
      anchor={anchor}
      align="center"
      open={open}
      onOpenChange={onOpenChange}
    >
      {children}
    </Popover>
  );
}
