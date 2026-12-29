// The seam's popover (docs/skins.md): a button opening a panel of anything (a form, a set of switches, a list of links)
// beside it, the page usable around it, on UI SDK's Popover (non-modal). Opened, the focus goes to the panel's first
// control, or to the one the page names (`firstFocus`); closed while the focus is inside (Escape, a press of the
// button, the page's own `close`), the focus goes back to the button. Escape closes the topmost layer alone (a
// popover, menu or list opened inside this one first) and is marked used (its default prevented), so pageKey gives it
// to no page-wide listener; a press beside the panel closes it and still reaches what it pressed; and the focus leaving
// it closes it: Tab from its last control goes on to what follows the button, Shift+Tab from its first goes back to
// the button and leaves it open.
//
// The open state is the popover's own, or the page's (`open` and `onOpenChange`). The button's look and the panel's are
// the page's: the button is drawn by the part the page names and its class, the panel's own look (`popover.css`) is
// written at no weight, so any rule of the page's for the panel's class wins it, whatever order the sheets load in.
// The panel is drawn in the browser's top layer, in place (no portal), so the skin's tokens and a panel's own re-set
// names reach it; the library places it against its button (or an element of the page's, `anchor`), on the side, at
// the edges, the gap and the shift the page says, and flips it when it does not fit.
//
// Inside a toolbar of the seam's its button is one of the toolbar's stops (the arrows pass along it), as a menu's is.
//
// Its props are this project's own (plain values and callbacks), so another library can stand behind it and no page
// changes.

import { Popover as UiPopover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { ToolbarButton } from "@ui-sdk/react/toolbar";
import { useId, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { feelPress } from "./feel.ts";
import "./popover.css";
import { useInToolbar } from "./toolbar.tsx";
import { touchOf, type Touch } from "./touch.ts";

interface Props {
  /** Names the panel for a screen reader ("Hide by tag", "Views"). */
  label: string;
  /** What is drawn in the button: its words (its name then), an icon, a title and its caret. */
  button: ReactNode;
  /** The button's name for a screen reader where its face has no words (an icon: "Hide"). */
  buttonLabel?: string;
  /** The button's tooltip ("Hide by tag (3 on)"). */
  title?: string;
  /** The button's part name, in place of "popover-button" (the page lays it out, and draws it, by it). */
  part?: string;
  /** A class of the page's on the button. */
  className?: string;
  /** A class of the page's on the panel: its look, over the seam's own (see the file's top). */
  panelClassName?: string;
  /**
   * The button set inside an element of the page's (a heading: `(button) => <h1>{button}</h1>`), the panel drawn after
   * that element and not inside it, so the heading's name is the button's alone.
   */
  around?: (button: ReactNode) => ReactNode;
  /** Which side of the button it opens on ("bottom" unless said), and which edges line up ("start" unless said: the button's left edge and the panel's). */
  side?: "top" | "bottom";
  align?: "start" | "center" | "end";
  /**
   * An element of the page's that the panel opens against in place of its button (the button's wrapper, wider than the
   * button): its side and edges are that element's. It must be on the page whenever the panel can open.
   */
  anchor?: RefObject<HTMLElement | null>;
  /** The gap between the panel and its button (or `anchor`), in pixels: 6 unless said. */
  gap?: number;
  /** How far the panel is moved along that side from the edges `align` lines up, in pixels (inward, in reading order): 0 unless said. */
  shift?: number;
  /** Whether it is open, when the page holds that; left out, the popover holds it. */
  open?: boolean;
  /** Asked to open (true) or to close (false): by its button, Escape, a press beside it, the focus leaving, or `close`. */
  onOpenChange?: (open: boolean) => void;
  /**
   * Where the focus goes as it opens: a selector of an element in the panel (`'[aria-current="page"]'`) or a function
   * that finds one, the panel's first control when it finds none. Left out, the first control. (Opened by a touch, the
   * panel itself takes it, so no on-screen keyboard comes up.)
   */
  firstFocus?: string | (() => HTMLElement | null | undefined);
  /** The button is shown but cannot open it now. */
  disabled?: boolean;
  /** `"rare"` for a panel of options set and left, whose button's touch area is the small one (touch.ts's Touch); a common one says nothing. */
  touch?: Touch;
  /** What the panel holds; or a function given `close`, for a control inside that closes it as it acts (a link followed, a choice made). */
  children: ReactNode | ((close: () => void) => ReactNode);
}

/** Each panel's button, by the panel's element, for openerOf. */
const BUTTONS = new WeakMap<Element, RefObject<HTMLButtonElement | null>>();

/**
 * What stands for `element` once the popover it is in has closed: that popover's button. A page that remembers what
 * opened something (a side panel opened from a form in a menu that closes as it opens it) remembers this, so the focus
 * can go back to a control still on the page. `element` itself when it is in no popover of the seam's.
 */
export function openerOf(element: HTMLElement | null): HTMLElement | null {
  const panel = element?.closest('[data-part="popover"]');
  return (panel && BUTTONS.get(panel)?.current) ?? element;
}

/** Where a panel stands while the page's element it opens against is not drawn: nowhere in particular, not an error. */
const NOWHERE = { getBoundingClientRect: () => ({ x: 0, y: 0, width: 0, height: 0 }) };

/** A button opening a panel of anything beside it, the page usable around it. See the file's top. */
export function Popover({
  label,
  button,
  buttonLabel,
  title,
  part = "popover-button",
  className,
  panelClassName,
  around,
  side = "bottom",
  align = "start",
  anchor,
  gap = 6,
  shift = 0,
  open: held,
  onOpenChange,
  firstFocus,
  disabled = false,
  touch,
  children,
}: Props): ReactNode {
  const [own, setOwn] = useState(false);
  const open = held ?? own;
  const change = (next: boolean) => {
    if (held === undefined) setOwn(next);
    onOpenChange?.(next);
  };
  // The page's element, read as the library places the panel (on every check), so it may be drawn after the popover.
  const against = useMemo(() => anchor && { getBoundingClientRect: () => (anchor.current ?? NOWHERE).getBoundingClientRect() }, [anchor]);
  const name = useId();
  const panel = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const toolbar = useInToolbar();
  const props = { ref: buttonRef, "data-part": part, ...touchOf(touch), className, "aria-label": buttonLabel, title, disabled, focusableWhenDisabled: true, onPointerDown: disabled ? undefined : feelPress };
  const trigger = toolbar ? (
    <ToolbarButton {...props} render={<PopoverTrigger />}>
      {button}
    </ToolbarButton>
  ) : (
    <PopoverTrigger {...props}>{button}</PopoverTrigger>
  );
  return (
    <UiPopover open={open} onOpenChange={(next) => change(next)} modal={false}>
      {around ? around(trigger) : trigger}
      <PopoverContent
        ref={(element: HTMLDivElement | null) => {
          panel.current = element;
          if (element) BUTTONS.set(element, buttonRef);
        }}
        data-part="popover"
        className={panelClassName}
        // Named by its own label: the library would name it by its button, whose name is not the panel's ("Hide").
        aria-labelledby={name}
        side={side}
        align={align}
        anchor={against}
        sideOffset={gap}
        alignOffset={shift}
        collisionPadding={8}
        initialFocus={firstFocus === undefined ? "auto" : () => found(panel.current, firstFocus)}
      >
        <span id={name} hidden>
          {label}
        </span>
        {typeof children === "function" ? children(() => change(false)) : children}
      </PopoverContent>
    </UiPopover>
  );
}

/** The panel's controls the focus can go to, in their order. */
const CONTROLS = 'a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

/** The element `firstFocus` names, once the panel is drawn; the panel's first control when it names none there, else the panel itself. */
function found(panel: HTMLElement | null, firstFocus: string | (() => HTMLElement | null | undefined)): HTMLElement | null {
  const named = typeof firstFocus === "function" ? firstFocus() : panel?.querySelector<HTMLElement>(firstFocus);
  return named ?? panel?.querySelector<HTMLElement>(CONTROLS) ?? panel;
}
