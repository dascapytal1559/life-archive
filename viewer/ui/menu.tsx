// The seam's menu (docs/skins.md): a button opening a menu of choices, on UI SDK's Menu. A group is either a set of
// radio items, one of them chosen, a choice closing the menu (the look: Automatic, Light, Dark), or a set of tick items,
// each on or off apart from the others, the menu staying open while they are ticked (which calls: Unknown calls,
// Missed calls). Inside a toolbar of the seam's its button is one of the toolbar's stops (the arrows pass along it, ↓
// and ↑ open the menu). It opens against its button, or against an element of the page's (`anchor`), at a gap and a shift
// along it the page may set. Its props are this project's own (plain choices and a callback per group), so another library
// can stand behind it and no page changes.

import {
  Menu as UiMenu,
  MenuCheckboxItem,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItemIcon,
  MenuItemIndicator,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "@ui-sdk/react/menu";
import { ToolbarButton } from "@ui-sdk/react/toolbar";
import { Fragment, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { feel, feelPress } from "./feel.ts";
import { useInToolbar } from "./toolbar.tsx";
import { touchOf, type Touch } from "./touch.ts";
import { atWorkOf } from "./atWork.ts";
import "./menu.css";

export interface MenuChoice {
  readonly key: string;
  readonly label: string;
  /** Drawn before the label. */
  readonly icon?: ReactNode;
}

/** A group of radio items: one chosen. */
export interface MenuGroup {
  /** The group's heading, and its name for a screen reader ("Look"). */
  readonly label: string;
  /** The key chosen now. */
  readonly chosen: string;
  readonly choices: readonly MenuChoice[];
  /**
   * A choice made: it applies at once, and the menu closes, the focus back on its button. The press is answered
   * (feel.ts) once this has run, so a choice of sound is heard at the level just chosen (and not at all, chosen off).
   */
  readonly onChoose: (key: string) => void;
}

/** A group of tick items: each on or off, apart from the others. */
export interface MenuTicks {
  /** The group's heading, and its name for a screen reader; left out, the items stand alone, under no heading. */
  readonly label?: string;
  readonly ticks: readonly MenuChoice[];
  /** The keys ticked now. */
  readonly ticked: readonly string[];
  /** An item ticked (true) or unticked (false): it applies at once, and the menu stays open, the focus on the item. */
  readonly onTick: (key: string, ticked: boolean) => void;
}

interface Props {
  /** Names the button and the menu ("Settings"); the button's tooltip too. */
  label: string;
  /** What is drawn in the button (an icon). */
  button: ReactNode;
  /** The button's part name, in place of "menu-button" (the page lays it out for its place by it). */
  part?: string;
  /** Which side of the button it opens on ("bottom" unless said), and which edges line up ("start" unless said). */
  side?: "top" | "bottom";
  align?: "start" | "end";
  /**
   * An element of the page's that the menu opens against in place of its button (a split chip's whole pill, of which
   * the button is a part): its side and edges are that element's. It must be on the page whenever the menu can open.
   */
  anchor?: RefObject<HTMLElement | null>;
  /** The gap between the menu and its button (or `anchor`), in pixels: 6 unless said. */
  gap?: number;
  /** How far the menu is moved along that side from the edges `align` lines up, in pixels (inward, in reading order): 0 unless said. */
  shift?: number;
  groups: readonly (MenuGroup | MenuTicks)[];
  /** Drawn at a chosen radio item's end, and in a ticked item's box (a check). */
  check?: ReactNode;
  /** `"rare"` for a menu of options set and left, whose button's touch area is the small one (touch.ts's Touch); a common one says nothing. */
  touch?: Touch;
  /**
   * Its button at work on what an item ticked or chosen asked for, a slow wait (slow.ts): its icon hidden in place, a
   * ring turning where it was (atWork.css), and aria-busy. The menu still opens, and its items still act.
   */
  atWork?: boolean;
}

/** Where a menu stands while the page's element it opens against is not drawn: nowhere in particular, not an error. */
const NOWHERE = { getBoundingClientRect: () => ({ x: 0, y: 0, width: 0, height: 0 }) };

const isTicks =(group: MenuGroup | MenuTicks): group is MenuTicks => "ticks" in group;

/** An item's own parts: its icon and its label. */
const face = (choice: MenuChoice) => (
  <>
    {choice.icon !== undefined && <MenuItemIcon data-part="menu-icon">{choice.icon}</MenuItemIcon>}
    <span data-part="menu-label">{choice.label}</span>
  </>
);

/**
 * A button opening a menu of choices. Opened, the focus is on the chosen item of its first radio group, else on its
 * first item; Escape closes it alone, the focus back on its button.
 */
export function Menu({ label, button, part = "menu-button", side = "bottom", align = "start", anchor, gap = 6, shift = 0, groups, check, touch, atWork }: Props): ReactNode {
  const [open, setOpen] = useState(false);
  // The page's element, read as the library places the menu (on every check), so it may be drawn after the menu.
  const against = useMemo(() => anchor && { getBoundingClientRect: () => (anchor.current ?? NOWHERE).getBoundingClientRect() }, [anchor]);
  /** Whether the focus has come into the menu since it opened. */
  const arrived = useRef(false);
  const toolbar = useInToolbar();
  // In a toolbar, the toolbar's Home and End reach a menu's button as they do its other stops (unlike a pick list's).
  const trigger = { "data-part": part, ...touchOf(touch), ...atWorkOf(atWork), "aria-label": label, title: label, onPointerDown: feelPress };
  return (
    // A press beside the menu closes it and still reaches what it pressed, as a press beside a pick list does.
    <UiMenu
      open={open}
      onOpenChange={(next) => {
        if (next) arrived.current = false;
        setOpen(next);
      }}
      modal={false}
    >
      {toolbar ? (
        <ToolbarButton {...trigger} render={<MenuTrigger />}>
          {button}
        </ToolbarButton>
      ) : (
        <MenuTrigger {...trigger}>{button}</MenuTrigger>
      )}
      {/* Named by its button (the library points aria-labelledby at it). */}
      <MenuContent
        data-part="menu"
        onFocus={(event) => {
          // The library puts the focus on the first item (or, opened by a press, on the menu itself); the chosen radio
          // item takes it, else the first item.
          if (arrived.current) return;
          arrived.current = true;
          const menu = event.currentTarget;
          const to =
            menu.querySelector<HTMLElement>('[data-part="menu-item"][role="menuitemradio"][aria-checked="true"]') ??
            (event.target === menu ? menu.querySelector<HTMLElement>('[data-part="menu-item"]') : null);
          if (to && to !== event.target) to.focus();
        }}
        side={side}
        align={align}
        anchor={against}
        sideOffset={gap}
        alignOffset={shift}
        collisionPadding={8}
        onKeyDown={(event) => {
          // Escape closes this menu alone: what holds it (the phone's list of pages, the calendar) does not hear it.
          if (event.key === "Escape") event.stopPropagation();
        }}
      >
        {groups.map((group, index) => (isTicks(group) ? <Ticks key={`ticks:${group.label ?? `#${index}`}`} group={group} check={check} /> : <Radios key={`radios:${group.label}`} group={group} check={check} />))}
      </MenuContent>
    </UiMenu>
  );
}

function Radios({ group, check }: { group: MenuGroup; check?: ReactNode }) {
  return (
    <MenuRadioGroup
      value={group.chosen}
      onValueChange={(key) => {
        group.onChoose(key);
        feel("choose");
      }}
    >
      <MenuGroupLabel data-part="menu-head">{group.label}</MenuGroupLabel>
      {group.choices.map((choice) => (
        <MenuRadioItem key={choice.key} value={choice.key} label={choice.label} closeOnSelect data-part="menu-item" onPointerDown={feelPress}>
          {face(choice)}
          {check !== undefined && <MenuItemIndicator data-part="menu-check">{check}</MenuItemIndicator>}
        </MenuRadioItem>
      ))}
    </MenuRadioGroup>
  );
}

function Ticks({ group, check }: { group: MenuTicks; check?: ReactNode }) {
  const items = group.ticks.map((tick) => {
    const ticked = group.ticked.includes(tick.key);
    return (
      <MenuCheckboxItem
        key={tick.key}
        value={tick.key}
        label={tick.label}
        checked={ticked}
        onCheckedChange={(on) => {
          group.onTick(tick.key, on);
          feel("choose");
        }}
        closeOnSelect={false}
        data-part="menu-item"
        onPointerDown={feelPress}
      >
        {/* The box, ticked or not, before the item's own parts; the check in it while ticked. */}
        <MenuItemIndicator data-part="menu-tick" keepMounted>
          {ticked && check}
        </MenuItemIndicator>
        {face(tick)}
      </MenuCheckboxItem>
    );
  });
  if (group.label === undefined) return <Fragment>{items}</Fragment>;
  return (
    <MenuGroup>
      <MenuGroupLabel data-part="menu-head">{group.label}</MenuGroupLabel>
      {items}
    </MenuGroup>
  );
}
